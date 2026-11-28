/// <reference lib="dom" />
// The browser preview, for writing a visual: the same visual module, drawn
// by three on a real canvas and fed a fake rox from an audio file you pick.
// `deno task dev` serves it and swaps the visual in again whenever you save.

import * as THREE from "three/webgpu";

import { FFT_SIZE } from "../src/fft.ts";
import { Hub } from "../src/hub.ts";
import { LINEAR_BINS, LOG_BINS } from "../src/layout.ts";
import { RoxState } from "../src/rox.ts";
import type { Setting, SettingValue } from "../src/settings.ts";
import { rowsFromDb } from "../src/spectrum.ts";
import { Stage } from "../src/stage.ts";
import type { Manifest, Visual, VisualScene } from "../src/visual.ts";
import { PALETTES } from "./palettes.ts";

/**
 * An AnalyserNode applies a Blackman window and divides by the FFT's size,
 * which puts a full-scale sine at about -13.6 dB. rox measures against a
 * full-scale sine, so this brings the two together.
 */
const ANALYSER_TO_FULL_SCALE = -20 * Math.log10(0.42 / 2);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");
const visualSelect = $<HTMLSelectElement>("visual");
const paletteSelect = $<HTMLSelectElement>("palette");
const audio = $<HTMLAudioElement>("audio");
const status = $<HTMLSpanElement>("status");
const settingsBar = $<HTMLDivElement>("settings");

const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
await renderer.init();
renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio, 2));

const size = () =>
  [canvas.clientWidth, canvas.clientHeight].map((v) => Math.round(v * renderer.getPixelRatio()));
const [width, height] = size();
const state = new RoxState(THREE, width, height);
const hub = new Hub();
state.take({ type: "pool", entries: hub.pool });

let stage: Stage | null = null;
let version = 0;

/** Frees what an old scene holds on the GPU before the new one replaces it. */
function dispose(scene: THREE.Scene): void {
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const material of [mesh.material].flat()) material?.dispose();
  });
}

async function load(name: string): Promise<void> {
  try {
    const module: { default: Visual; manifest?: Manifest } = await import(
      `/visual/${name}.js?v=${++version}`
    );

    // rox lends the spectrum only to a visual that asks. Once lent it stays
    // for the page's life, which a visual that doesn't ask simply ignores.
    if (module.manifest?.spectrum) state.lendSpectrum();

    // A value the user set that the new declaration still takes is kept, as
    // rox keeps a target's stored values across a changed manifest.
    const declared = module.manifest?.settings ?? [];
    state.declare(declared);
    state.changedSettings();
    controls(declared);

    const scene = await module.default(THREE, state.rox) as VisualScene;
    if (stage !== null) dispose(stage.visual.scene);

    stage = new Stage(THREE, renderer, scene);
    stage.resize(state.rox.width, state.rox.height);
    status.textContent = `${name} loaded`;
  } catch (error) {
    // A broken save leaves the last working visual running.
    status.textContent = `${name}: ${error}`;
    console.error(error);
  }
}

function resize(): void {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const [w, h] = size();
  state.resize(w, h);
  stage?.resize(w, h);
  stage?.visual.resize?.(state.rox);
}
globalThis.addEventListener("resize", resize);
resize();

// ── The pointer, sent as rox sends it over a render target ──

const BUTTON_NAMES = ["left", "middle", "right", "back", "forward"];
const on = (event: MouseEvent) => {
  const box = canvas.getBoundingClientRect();
  return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
};
const point = (kind: string, event: MouseEvent, button: string | null = null, dy = 0) =>
  state.take({ type: "pointer", kind, ...on(event), button, dx: 0, dy });

canvas.addEventListener("pointermove", (event) => point("move", event));
canvas.addEventListener("pointerdown", (event) => point("down", event, BUTTON_NAMES[event.button] ?? null));
canvas.addEventListener("pointerup", (event) => point("up", event, BUTTON_NAMES[event.button] ?? null));
canvas.addEventListener(
  "pointerleave",
  () => state.take({ type: "pointer", kind: "leave", x: null, y: null, button: null, dx: 0, dy: 0 }),
);
canvas.addEventListener("contextmenu", (event) => event.preventDefault());
canvas.addEventListener("wheel", (event) => {
  // rox counts lines, 20 pixels a line, with the wheel turned up above 0;
  // the browser's deltaY runs the other way.
  event.preventDefault();
  const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY : event.deltaY / 20;
  point("scroll", event, null, -lines);
}, { passive: false });

// ── The visual's settings, a control for each the manifest declares ──

/** Sets one setting the way a settings line does: the whole set, one of them changed. */
function set(key: string, value: SettingValue): void {
  state.takeSettings({ ...state.rox.settings, [key]: value });
}

function controls(declared: readonly Setting[]): void {
  settingsBar.replaceChildren();

  for (const setting of declared) {
    const label = document.createElement("label");
    label.append(setting.title, " ");
    const now = state.rox.settings[setting.key];

    if (setting.type === "enum") {
      const select = document.createElement("select");
      for (const choice of setting.choices) select.add(new Option(choice.label, choice.value));
      select.value = String(now);
      select.addEventListener("change", () => set(setting.key, select.value));
      label.append(select);
    } else if (setting.type === "bool") {
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = now === true;
      box.addEventListener("change", () => set(setting.key, box.checked));
      label.append(box);
    } else {
      // A range with no step of its own moves in hundredths of it.
      const range = document.createElement("input");
      range.type = "range";
      range.min = String(setting.min);
      range.max = String(setting.max);
      range.step = String(setting.step ?? (setting.max - setting.min) / 100);
      range.value = String(now);
      const shown = document.createElement("output");
      shown.value = String(now);
      range.addEventListener("input", () => {
        set(setting.key, Number(range.value));
        shown.value = String(state.rox.settings[setting.key]);
      });
      label.append(range, shown);
    }

    settingsBar.append(label);
  }
}

// ── The music ──

let analyser: AnalyserNode | null = null;
// An AnalyserNode hands back FFT_SIZE / 2 bins. rox's FFT has one more, at
// the top, which nothing here reads past the linear row's 11 kHz.
const spectrum = new Float32Array(FFT_SIZE / 2);
const log = new Float32Array(LOG_BINS);
const linear = new Float32Array(LINEAR_BINS);

audio.addEventListener("play", () => {
  if (analyser !== null) return;

  // An AudioContext can only start from a user's gesture, and play is one.
  const context = new AudioContext();
  analyser = context.createAnalyser();
  analyser.fftSize = FFT_SIZE;
  analyser.smoothingTimeConstant = 0;
  context.createMediaElementSource(audio).connect(analyser);
  analyser.connect(context.destination);
});

$<HTMLInputElement>("audio-file").addEventListener("change", (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file !== undefined) audio.src = URL.createObjectURL(file);
});

// ── The theme and the cover ──

for (const name of Object.keys(PALETTES)) paletteSelect.add(new Option(name, name));
paletteSelect.addEventListener("change", () => {
  state.take({ type: "palette", palette: PALETTES[paletteSelect.value] });
});
state.take({ type: "palette", palette: PALETTES[paletteSelect.value] });

$<HTMLInputElement>("cover-file").addEventListener("change", async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file === undefined) return;

  // Fitted into 256 by 256 and centred on transparency, as rox does.
  const image = await createImageBitmap(file);
  const square = new OffscreenCanvas(256, 256);
  const context = square.getContext("2d")!;
  const scale = 256 / Math.max(image.width, image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  context.drawImage(image, (256 - w) / 2, (256 - h) / 2, w, h);
  state.cover(new Uint8Array(context.getImageData(0, 0, 256, 256).data.buffer));
});

// ── The visual, and swapping it on save ──

const names: string[] = await (await fetch("/visuals.json")).json();
for (const name of names) visualSelect.add(new Option(name, name));
visualSelect.addEventListener("change", () => load(visualSelect.value));
await load(visualSelect.value);

new EventSource("/events").addEventListener("message", () => load(visualSelect.value));

let last = performance.now();
renderer.setAnimationLoop((now: number) => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  // rox sends signals only while music plays.
  if (analyser !== null && !audio.paused) {
    analyser.getFloatFrequencyData(spectrum);
    for (let k = 0; k < spectrum.length; k++) spectrum[k] += ANALYSER_TO_FULL_SCALE;

    const binHz = analyser.context.sampleRate / FFT_SIZE;
    const values = hub.step(spectrum, binHz, dt);
    state.take({ type: "signals", values, time: audio.currentTime, playing: true });

    if (state.rox.spectrum !== null) {
      rowsFromDb(spectrum, binHz, log, linear);
      state.spectrum(log, linear, true);
    }
  } else if (state.rox.spectrum !== null) {
    // rox writes zeros once playback stops and leaves the block alone.
    state.spectrum(log.fill(0), linear.fill(0), false);
  }

  const changed = state.changedSettings();
  if (changed.length > 0) stage?.visual.settings?.(state.rox, changed);

  state.step(dt);
  stage?.update(state.rox, dt);
  stage?.render();
});
