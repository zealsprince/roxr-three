import * as THREE from "three/webgpu";

import { assert, assertEquals, assertNear } from "./assert.ts";
import { FFT_SIZE, Spectrum } from "../src/fft.ts";
import {
  LINEAR_BINS,
  LOG_BINS,
  logBin,
  readSpectrum,
  SPECTRUM_BYTES,
  type SpectrumLayout,
  spectrumLayout,
} from "../src/layout.ts";
import { rowsFromDb, SpectrumState, TEXTURE_WIDTH } from "../src/spectrum.ts";

/** A block with the header the guide's table gives, rows filled with `log` and `linear`. */
function block(seq: bigint, log = 0, linear = 0, playing = true): Uint8Array {
  const bytes = new Uint8Array(SPECTRUM_BYTES);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RXS1"));
  view.setUint32(4, 1, true);
  view.setBigUint64(8, seq, true);
  view.setUint32(24, playing ? 1 : 0, true);
  view.setUint32(28, playing ? 48000 : 0, true);
  view.setFloat32(32, 62.5, true);
  view.setUint32(36, 128, true);
  view.setFloat32(40, 20, true);
  view.setFloat32(44, 20000, true);
  view.setUint32(48, 512, true);
  view.setFloat32(52, 21.533203, true);
  view.setFloat32(56, -66, true);
  view.setFloat32(60, -12, true);
  view.setUint32(64, 128, true);
  view.setUint32(68, 640, true);
  view.setUint32(72, 2688, true);
  view.setUint32(76, 2816, true);
  for (let i = 0; i < 128; i++) view.setFloat32(128 + i * 4, log, true);
  for (let i = 0; i < 512; i++) view.setFloat32(640 + i * 4, linear, true);
  return bytes;
}

const rows = () => ({ log: new Float32Array(LOG_BINS), linear: new Float32Array(LINEAR_BINS) });

Deno.test("a block rox wrote reads whole, with its playing bit", () => {
  const layout = spectrumLayout(block(4n)) as SpectrumLayout;
  assertEquals(layout, { logAt: 128, linearAt: 640 });

  const { log, linear } = rows();
  assertEquals(readSpectrum(block(4n, 0.25, 0.75), layout, log, linear), {
    is: "whole",
    seq: 4,
    playing: true,
  });
  assertEquals([log[0], log[127], linear[0], linear[511]], [0.25, 0.25, 0.75, 0.75]);
  assertEquals(readSpectrum(block(6n, 0, 0, false), layout, log, linear), {
    is: "whole",
    seq: 6,
    playing: false,
  });
});

Deno.test("an odd counter is rox mid-write, and stays torn after the retries", () => {
  const layout = spectrumLayout(block(3n)) as SpectrumLayout;
  const { log, linear } = rows();
  assertEquals(readSpectrum(block(3n), layout, log, linear), { is: "torn" });
});

Deno.test("the rows' offsets come from the header, so a later layout's moves are followed", () => {
  const moved = block(2n);
  const view = new DataView(moved.buffer);
  view.setUint32(64, 1024, true);
  for (let i = 0; i < 128; i++) view.setFloat32(1024 + i * 4, 0.5, true);

  const layout = spectrumLayout(moved) as SpectrumLayout;
  const { log, linear } = rows();
  readSpectrum(moved, layout, log, linear);
  assertEquals([layout.logAt, log[0]], [1024, 0.5]);
});

Deno.test("a block that isn't rox's says why", () => {
  assertEquals(spectrumLayout(new Uint8Array(100)), "the spectrum mapping is too short");

  const wrongMagic = block(2n);
  wrongMagic[3] = 0x32;
  assertEquals(spectrumLayout(wrongMagic), "the spectrum mapping's magic isn't RXS1");

  const outside = block(2n);
  new DataView(outside.buffer).setUint32(68, 4000, true);
  assertEquals(spectrumLayout(outside), "the spectrum mapping's rows fall outside it");

  // A later version keeps every offset, so it still reads.
  const later = block(2n);
  new DataView(later.buffer).setUint32(4, 2, true);
  assertEquals(typeof spectrumLayout(later), "object");
});

Deno.test("frequencies land in the bins the guide's table gives", () => {
  assertEquals([logBin(20), logBin(48.7), logBin(100), logBin(1000.6), logBin(19467.5)], [
    0,
    16,
    29,
    72,
    127,
  ]);
});

Deno.test("the smoothed rows rise at the pool's rate and fall slower, and the texture follows", () => {
  const state = new SpectrumState(THREE);
  const { log, linear } = rows();
  log.fill(1);
  linear.fill(1);

  state.take(log, linear, true);
  state.step(1 / 60);
  assertNear(state.out.log[10], 21.5 / 60, 1e-6);

  for (let i = 0; i < 60; i++) state.step(1 / 60);
  assert(state.out.log[10] > 0.99, `${state.out.log[10]}`);

  state.take(log.fill(0), linear.fill(0), false);
  for (let i = 0; i < 6; i++) state.step(1 / 60);
  assert(state.out.log[10] > 0.5, "a tenth of a second after the music stops it's still falling");
});

Deno.test("the texture is 512 by 2: the log row stretched along v = 0.25, the linear row at v = 0.75", () => {
  const state = new SpectrumState(THREE);
  const { log, linear } = rows();
  log[64] = 1;
  linear[300] = 1;

  // Long enough for the smoothing to settle on the raw rows.
  state.take(log, linear, true);
  for (let i = 0; i < 120; i++) state.step(1 / 60);

  const texture = state.out.texture;
  const data = texture.image.data as Uint8Array;
  assertEquals([texture.image.width, texture.image.height], [TEXTURE_WIDTH, 2]);

  // Bin 64's centre is texel 64 * 4 + 1.5, so the two texels either side of it read it most.
  assert(data[257] > 200 && data[258] > 200, `${data[256]} ${data[257]} ${data[258]} ${data[259]}`);
  assertEquals([data[100], data[TEXTURE_WIDTH + 300], data[TEXTURE_WIDTH + 299]], [0, 255, 0]);
});

Deno.test("the fake rox's rows: a sine at its own level in its own bin, in both rows", () => {
  const rate = 44100;
  const tone = (hz: number, db: number) =>
    Float32Array.from(
      { length: FFT_SIZE },
      (_, i) => 10 ** (db / 20) * Math.sin((2 * Math.PI * hz * i) / rate),
    );
  const { log, linear } = rows();
  const fft = new Spectrum();

  // 990.5 Hz is linear bin 46, and at 44.1 kHz an FFT bin centre, so it
  // reads its level there without the window's scalloping.
  rowsFromDb(fft.analyse(tone(990.5273, -39), FFT_SIZE), rate / FFT_SIZE, log, linear);
  assertNear(linear[46], 0.5, 0.01);
  assertNear(log[logBin(990.5)], 0.5, 0.03);
  assert(linear[40] < 0.2 && log[30] < 0.1, `${linear[40]} ${log[30]}`);

  // A low tone peaks in its own bin and lights its neighbours, as the guide says.
  rowsFromDb(fft.analyse(tone(100, -20), FFT_SIZE), rate / FFT_SIZE, log, linear);
  const top = log.indexOf(Math.max(...log));
  assert(Math.abs(top - 29) <= 1, `peaked in bin ${top}`);
});
