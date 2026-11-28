import * as THREE from "three/webgpu";

import { assert, assertEquals, assertNear } from "./assert.ts";
import { PALETTE_EASE, RoxState } from "../src/rox.ts";
import { parse } from "../src/wire.ts";

const DT = 1 / 60;

function state(...lines: string[]): RoxState {
  const rox = new RoxState(THREE, 1280, 720);
  for (const line of lines) rox.take(parse(line));
  return rox;
}

const POOL =
  '{"pool":[{"id":1,"name":"Bass","kind":"band","low":30,"high":120},{"id":2,"name":"Mids","kind":"band","low":250,"high":2000},{"id":3,"name":"Highs","kind":"band","low":2000,"high":8000},{"id":4,"name":"Level","kind":"level"},{"id":5,"name":"Kick","kind":"onset","low":30,"high":120}]}';
const signals = (values: number[], time: number) => `{"signals":[${values.join(",")}],"time":${time}}`;

Deno.test("with nothing playing everything is at rest", () => {
  const rox = state(POOL).step(DT);
  assertEquals([rox.bass, rox.mid, rox.high, rox.level, rox.beat, rox.time], [0, 0, 0, 0, 0, 0]);
  assertEquals([rox.playing, rox.hit, rox.cover, rox.pointer.over], [false, false, null, false]);
  assertEquals(rox.palette.dark, true);
});

Deno.test("an empty pool draws at rest and reads 0 for any name", () => {
  const s = state('{"pool":[]}', '{"signals":[],"time":0}');
  const rox = s.step(DT);
  assertEquals([rox.bass, rox.level, rox.beat, rox.signal("Kick"), rox.signal(3)], [0, 0, 0, 0, 0]);
});

Deno.test("signals read raw by name and by index, and bands come out in order", () => {
  const s = state(POOL, signals([0.2, 0.5, 0.9, 0.95, 0], 1));
  for (let i = 0; i < 20; i++) s.step(DT);
  const rox = s.rox;
  assertEquals([rox.signal("Mids"), rox.signal(2), rox.signals[0].name, rox.signals[4].kind], [
    0.5,
    0.9,
    "Bass",
    "onset",
  ]);
  assert(rox.high > rox.mid && rox.mid > rox.bass, `${rox.bass} ${rox.mid} ${rox.high}`);
});

Deno.test("a pulse is kept until a frame reads it, then the next line replaces it", () => {
  const s = state(POOL, signals([0, 0, 0, 0, 0.8], 1), signals([0, 0, 0, 0, 0.1], 1.016));
  const first = s.step(DT);
  assertEquals([first.beat, first.hit, first.signals[4].peak], [0.8, true, 0.8]);

  s.take(parse(signals([0, 0, 0, 0, 0.05], 1.033)));
  const second = s.step(DT);
  assertEquals([second.beat, second.hit, second.signals[4].peak], [0.05, false, 0.05]);

  // A frame with no line holds the newest value and fires nothing.
  const third = s.step(DT);
  assertEquals([third.beat, third.hit], [0.05, false]);
});

Deno.test("a frame between two lines doesn't make a decaying pulse look like a hit", () => {
  const s = state(POOL, signals([0, 0, 0, 0, 1], 1));
  s.step(DT);
  s.step(DT);
  s.take(parse(signals([0, 0, 0, 0, 0.6], 1.03)));
  assertEquals(s.step(DT).hit, false);
});

Deno.test("silence settles once the lines stop", () => {
  const s = state(POOL, signals([0.8, 0.8, 0.8, 0.9, 0.5], 5));
  for (let i = 0; i < 30; i++) s.step(DT);
  let rox = s.step(DT);
  for (let i = 0; i < 150; i++) rox = s.step(DT);
  assert(rox.bass < 0.02 && rox.level < 0.02 && rox.beat < 0.02, `${rox.bass} ${rox.level} ${rox.beat}`);
  assertEquals(rox.playing, false);
});

Deno.test("playing follows the position moving", () => {
  const s = state(POOL, signals([0, 0, 0, 0, 0], 1), signals([0, 0, 0, 0, 0], 1.016));
  assertEquals(s.step(DT).playing, true);
  for (let i = 0; i < 30; i++) s.step(DT);
  assertEquals(s.rox.playing, false);
});

Deno.test("the phase is seconds played, or an unwrapped total when the pool has one", () => {
  const s = state('{"pool":[{"name":"level","kind":"level"}]}');
  for (const time of [10, 10.1, 40, 40.1]) s.take(parse(signals([0.5], time)));
  assertNear(s.step(DT).phase, 0.2, 1e-6);

  const t = state('{"pool":[{"name":"Run","kind":"aggregate"}]}');
  const phases = [0.9, 0.97, 0.03, 0.1].map((v) => {
    t.take(parse(signals([v], 1)));
    return t.step(DT).phase;
  });
  phases.forEach((phase, i) => assertNear(phase, [0.9, 0.97, 1.03, 1.1][i], 1e-6));
});

Deno.test("the pointer comes and goes, pressed or not", () => {
  const s = state(
    '{"pointer":{"kind":"move","x":0.25,"y":0.5}}',
    '{"pointer":{"kind":"down","x":0.3,"y":0.5,"button":"left"}}',
  );
  const p = s.step(DT).pointer;
  assertEquals([p.over, p.x, p.y, p.down, p.pressed(), p.buttons.middle], [
    true,
    0.3,
    0.5,
    true,
    true,
    false,
  ]);

  s.take(parse('{"pointer":{"kind":"up","x":0.3,"y":0.6,"button":"left"}}'));
  assertEquals([s.step(DT).pointer.down, p.released(), p.y], [false, true, 0.6]);

  s.take(parse('{"pointer":{"kind":"leave"}}'));
  assertEquals([s.step(DT).pointer.over, p.x, p.y], [false, 0.3, 0.6]);
});

const LINE = (extra: string) =>
  `{"palette":{"background":"#000000","surface":"#000000","text":"#ffffff","muted":"#808080","accent":"#0000ff","highlight":"#00ff00"${extra}}}`;

Deno.test("a palette eases in over rox's third of a second, the cover's colours with it", () => {
  const s = state();
  const accent = s.rox.palette.accent.clone();
  s.take(parse(LINE(',"dark":false,"art_primary":"#ff0000"')));

  const halfway = s.step(PALETTE_EASE / 2).palette;
  assert(!halfway.accent.equals(accent) && halfway.accent.b < 1, "half eased");
  assert(
    halfway.artPrimary !== null && halfway.artPrimary.getHexString() !== "ff0000",
    "the art eases in too",
  );
  assertNear(halfway.darkness, 0.5, 0.01);
  assertEquals([halfway.dark, halfway.stage], [false, null]);

  const done = s.step(PALETTE_EASE).palette;
  assertEquals([done.accent.getHexString(), done.artPrimary?.getHexString(), done.darkness], [
    "0000ff",
    "ff0000",
    0,
  ]);
});

Deno.test("the ground is the stage when rox names one, else the background, and eases between", () => {
  const s = state(LINE(',"dark":true,"stage":"#102030"'));
  for (let i = 0; i < 30; i++) s.step(DT);
  const palette = s.rox.palette;
  assertEquals([palette.stage?.getHexString(), palette.ground.getHexString()], ["102030", "102030"]);

  // Surface Opacity under 100%: rox leaves the stage out, and the ground
  // goes back to the background over the ease rather than at once.
  s.take(parse(LINE(',"dark":true')));
  s.step(DT);
  assertEquals(palette.stage, null);
  assert(palette.ground.getHexString() !== "000000", "still on its way");
  for (let i = 0; i < 30; i++) s.step(DT);
  assertEquals(palette.ground.getHexString(), "000000");
});

Deno.test("a change mid-ease starts from where the colours are", () => {
  const s = state(LINE(',"dark":false'));
  s.step(PALETTE_EASE / 2);
  const between = s.rox.palette.background.clone();
  s.take(parse(LINE(',"dark":true').replace('"background":"#000000"', '"background":"#ffffff"')));
  s.step(1e-4);
  assert(
    s.rox.palette.background.equals(between) || s.rox.palette.background.r - between.r < 0.01,
    "no jump",
  );
});

Deno.test("a cover is kept upright for three's UVs, and null takes it away", () => {
  const s = state();
  const pixels = new Uint8Array(256 * 256 * 4);
  pixels.fill(200, 0, 256 * 4);

  s.cover(pixels);
  const texture = s.rox.cover!;
  const data = texture.image.data as Uint8Array;
  assertEquals([data[255 * 256 * 4], data[0], texture.version > 0], [200, 0, true]);

  s.cover(null);
  assertEquals(s.rox.cover, null);
});

Deno.test("with no spectrum lent, rox.spectrum is null and the bands come from the pool", () => {
  const s = state(POOL, signals([0.9, 0, 0, 0.9, 0], 1));
  for (let i = 0; i < 20; i++) s.step(DT);
  assertEquals(s.rox.spectrum, null);
  assert(s.rox.bass > 0.5, `bass ${s.rox.bass}`);
});

Deno.test("with the spectrum lent, the bands follow it and leave the pool's bands alone", () => {
  const s = state(POOL);
  s.lendSpectrum();
  assert(s.rox.spectrum !== null, "lent");
  assertEquals(s.step(DT).spectrum!.log[20], 0);

  // Loud low bins only, while the pool says the highs are loud: the bass
  // follows the spectrum and the highs stay down.
  const log = new Float32Array(128);
  for (let i = 7; i < 33; i++) log[i] = 0.9;
  for (let i = 0; i < 40; i++) {
    s.take(parse(signals([0, 0, 1, 1, 0], 1 + i * DT)));
    s.spectrum(log, new Float32Array(512), true);
    s.step(DT);
  }
  assert(s.rox.bass > 0.5 && s.rox.high < 0.1, `bass ${s.rox.bass}, high ${s.rox.high}`);
  assert(s.rox.spectrum!.log[20] > 0.85, "the smoothed row has caught up");
});

Deno.test("a kick in the spectrum fires the host's own beat", () => {
  const s = state(POOL);
  const log = new Float32Array(128);
  let hits = 0;

  // Two seconds of kicks at 120 a minute over a steady bed.
  for (let i = 0; i < 120 * 2; i++) {
    const since = (i % 30) * DT;
    for (let b = 0; b < 128; b++) log[b] = 0.45 + (b < 40 ? 0.5 * Math.exp(-since / 0.08) : 0);
    s.spectrum(log, new Float32Array(512), true);
    s.take(parse(signals([0, 0, 0, 0, 0], 1 + i * DT)));
    if (s.step(DT).hit) hits++;
  }
  assert(hits >= 6 && hits <= 9, `${hits} hits for 8 kicks`);
});

Deno.test("playing comes from the wire's key, and is inferred for a rox without it", () => {
  const said = state(POOL, '{"signals":[0,0,0,0,0],"time":5,"playing":false}');
  assertEquals(said.step(DT).playing, false);
  said.take(parse('{"signals":[0,0,0,0,0],"time":5,"playing":true}'));
  assertEquals(said.step(DT).playing, true, "a held position still plays when rox says so");

  // The last line said playing, then nothing came for longer than rox ever waits.
  for (let i = 0; i < 150; i++) said.step(DT);
  assertEquals(said.rox.playing, false);

  const inferred = state(POOL, signals([0, 0, 0, 0, 0], 1), signals([0, 0, 0, 0, 0], 1.016));
  assertEquals(inferred.step(DT).playing, true);
});

Deno.test("a beat signal is a pulse, like an onset", () => {
  const s = state(
    '{"pool":[{"name":"beat 30-120 Hz","kind":"beat","low":30,"high":120}]}',
    signals([1], 1),
  );
  const rox = s.step(DT);
  assertEquals([rox.beat, rox.hit], [1, true]);
});

Deno.test("the stage colour comes and goes with the palette line", () => {
  const s = state(
    '{"palette":{"background":"#000000","surface":"#000000","text":"#ffffff","muted":"#808080","accent":"#0000ff","highlight":"#00ff00","dark":true,"stage":"#102030"}}',
  );
  for (let i = 0; i < 30; i++) s.step(DT);
  assertEquals(s.rox.palette.stage?.getHexString(), "102030");
  s.take(
    parse(
      '{"palette":{"background":"#000000","surface":"#000000","text":"#ffffff","muted":"#808080","accent":"#0000ff","highlight":"#00ff00","dark":true}}',
    ),
  );
  assertEquals(s.step(DT).palette.stage, null);
});

const SETTINGS = [
  {
    key: "look",
    type: "enum",
    title: "Look",
    choices: [{ value: "day", label: "Day" }, { value: "night", label: "Night" }],
  },
  { key: "count", type: "number", title: "Count", min: 1, max: 10, step: 1, default: 5 },
] as const;

Deno.test("rox.settings holds every declared key from the start, at its default", () => {
  const s = new RoxState(THREE, 640, 360);
  s.declare(SETTINGS);
  assertEquals(s.rox.settings, { look: "day", count: 5 });
  assertEquals(s.changedSettings(), [], "a declaration isn't a change");
});

Deno.test("a settings line changes the values in place and names the keys that moved", () => {
  const s = new RoxState(THREE, 640, 360);
  s.declare(SETTINGS);
  const held = s.rox.settings;

  s.take(parse('{"settings":{"look":"night","count":5.0}}'));
  assert(s.rox.settings === held, "the same object the visual holds");
  assertEquals(held, { look: "night", count: 5 });
  assertEquals(s.changedSettings(), ["look"]);
  assertEquals(s.changedSettings(), [], "asked once");

  // Held to the declaration: an unknown key goes, a value it doesn't take is the default.
  s.take(parse('{"settings":{"look":"dusk","count":7,"extra":1}}'));
  assertEquals(held, { look: "day", count: 7 });
  assertEquals(s.changedSettings().sort(), ["count", "look"]);
});

Deno.test("a rox that sends no settings leaves the defaults", () => {
  const s = new RoxState(THREE, 640, 360);
  s.declare(SETTINGS);
  s.takeSettings(null);
  assertEquals([s.rox.settings, s.changedSettings()], [{ look: "day", count: 5 }, []]);
});

Deno.test("the picture's size is live", () => {
  const s = new RoxState(THREE, 1920, 1080);
  s.resize(1008, 560);
  assertEquals([s.rox.width, s.rox.height], [1008, 560]);
});
