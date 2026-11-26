import { assert, assertEquals, assertNear } from "./assert.ts";
import { FFT_SIZE, Spectrum } from "../src/fft.ts";
import { approach, gate, Hub, rate, reading } from "../src/hub.ts";

const SR = 48000;
const DT = 1 / 60;

function sine(freq: number, amplitude: number, seconds = 0.1): Float32Array {
  return Float32Array.from(
    { length: Math.round(seconds * SR) },
    (_, i) => amplitude * Math.sin((2 * Math.PI * freq * i) / SR),
  );
}

Deno.test("a full-scale sine reads 0 dB in its bin", () => {
  const bin = 40;
  const spectrum = new Spectrum();
  const db = spectrum.analyse(sine((bin * SR) / FFT_SIZE, 1), FFT_SIZE);
  assertNear(db[bin], 0, 0.01);
  assertNear(spectrum.analyse(sine((bin * SR) / FFT_SIZE, 0.1), FFT_SIZE)[bin], -20, 0.01);
});

Deno.test("readings map -66 to -12 dB onto 0 to 1", () => {
  assertEquals([reading(-90), reading(-66), reading(-39), reading(-12), reading(0)], [0, 0, 0.5, 1, 1]);
});

Deno.test("Response 50 on a band's rise is about 12 a second, as the guide says", () => {
  assertNear(rate([50, 3], 50), 12.25, 0.01);
  assertNear(rate([50, 3], 0), 50, 1e-9);
  assertNear(rate([50, 3], 100), 3, 1e-9);
  assertEquals(approach(0, 1, 100, 0.1), 1);
});

Deno.test("the gate is a smoothstep from the threshold, and 0 passes the value", () => {
  assertEquals(gate(0.42, 0), 0.42);
  assertEquals(gate(0.3, 0.5), 0);
  assertEquals(gate(0.75, 0.5), 0.5);
  assertEquals(gate(1, 0.5), 1);
});

/** Steps a hub on the same audio frame after frame, returning each step's values. */
function run(hub: Hub, audio: (frame: number) => Float32Array, frames: number): number[][] {
  const spectrum = new Spectrum();
  return Array.from({ length: frames }, (_, i) => {
    const samples = audio(i);
    return hub.step(spectrum.analyse(samples, samples.length), SR / FFT_SIZE, DT);
  });
}

Deno.test("a band rises toward a steady tone's reading and falls slower", () => {
  const hub = new Hub([{ kind: "band", low: 30, high: 120, name: "Bass", response: 30 }]);
  const tone = sine(70, 10 ** (-24 / 20));
  const silence = new Float32Array(tone.length);

  const up = run(hub, () => tone, 30).map((v) => v[0]);
  assertNear(up[29], reading(-24), 0.03);
  assert(up[0] > 0.2 && up[0] < up[29], `the first step ${up[0]}`);

  const down = run(hub, () => silence, 6).map((v) => v[0]);
  assert(down[5] > 0.25, `a tenth of a second after it stops ${down[5]}`);
});

Deno.test("an onset jumps to 1 on a hit and falls to a tenth in about an eighth of a second at Response 0", () => {
  const hub = new Hub([{ kind: "onset", low: 30, high: 120, name: "Kick", response: 0 }]);
  const hit = sine(70, 0.5);
  const silence = new Float32Array(hit.length);
  const values = run(hub, (i) => (i >= 10 && i < 13 ? hit : silence), 30).map((v) => v[0]);

  assertEquals(values[9], 0);
  assertEquals(values[10], 1);
  const tenth = values.findIndex((v, i) => i > 10 && v <= 0.1);
  assert(tenth - 10 >= 6 && tenth - 10 <= 9, `fell to a tenth after ${tenth - 10} frames`);
});

Deno.test("a sustained tone fires an onset once, and a trigger re-arms only under three quarters", () => {
  const onset = new Hub([{ kind: "onset", low: 30, high: 120, name: "Kick" }]);
  const tone = sine(70, 0.5);
  const fires = run(onset, () => tone, 120).filter((v) => v[0] === 1).length;
  assertEquals(fires, 1);

  const trigger = new Hub([{ kind: "trigger", low: 30, high: 120, name: "Snap", threshold: 50 }]);
  const loud = sine(70, 0.5);
  const middling = sine(70, 10 ** (-38 / 20));
  const pattern = (i: number) => (i % 20 < 5 ? loud : middling);
  const triggered = run(trigger, pattern, 60).filter((v) => v[0] === 1).length;
  assertEquals(triggered, 1, "the reading between hits stays over three quarters of the threshold");
});

Deno.test("a total grows by its input and wraps at 1", () => {
  const hub = new Hub([
    { kind: "level", name: "Level", response: 0 },
    { kind: "aggregate", name: "Run", of: 0, rate: 8 },
  ]);
  const tone = sine(440, 0.5);
  const totals = run(hub, () => tone, 60).map((v) => v[1]);
  assert(totals.some((v, i) => i > 0 && v < totals[i - 1]), "it wrapped");
  assert(totals.every((v) => v >= 0 && v < 1));
});

Deno.test("a beat fires on a ringing kick under a loud master, where an onset stays quiet", () => {
  const hub = new Hub([
    { kind: "onset", low: 30, high: 120, name: "Onset" },
    { kind: "beat", low: 30, high: 120, name: "Beat" },
  ]);

  // Kicks at 120 a minute that ring through most of the beat, above -12 dB
  // at their top and never far below it.
  const frames = 60 * 6;
  const period = 30;
  const kick = (i: number) => {
    const since = (i % period) * DT;
    return sine(60, 10 ** ((-16 + 10 * Math.exp(-since / 0.12)) / 20));
  };
  const values = run(hub, kick, frames).slice(60);

  const fired = (at: number) =>
    values.filter((v, i) => v[at] === 1 && (i === 0 || values[i - 1][at] < 1)).length;
  const kicks = (frames - 60) / period;
  assert(fired(1) >= kicks - 1, `the beat fired ${fired(1)} times for ${kicks} kicks`);
  assert(fired(0) < kicks / 2, `the onset fired ${fired(0)} times`);
});

Deno.test("a beat never fires on a held tone after its start, nor faster than eight a second", () => {
  const hub = new Hub([{ kind: "beat", low: 30, high: 120, name: "Beat" }]);
  const tone = sine(70, 0.5);
  const fires = run(hub, () => tone, 180).filter((v) => v[0] === 1).length;
  assert(fires <= 1, `${fires} beats on a held tone`);
});
