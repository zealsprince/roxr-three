import { assert, assertEquals } from "./assert.ts";
import { Beat, REFRACTORY } from "../src/beat.ts";

const DT = 1 / 60;

/** rox's smoothing at Response 30: rising at about 21.5 a second and falling at 5.7. */
function smoothed(raw: number[]): number[] {
  let value = 0;
  return raw.map((r) => {
    value += (r - value) * Math.min((r > value ? 21.5 : 5.7) * DT, 1);
    return value;
  });
}

function beats(low: number[], level: number, place: number): number[] {
  const beat = new Beat();
  return low.flatMap((l, i) => beat.step({ low: l, level, place, onset: false }, DT) >= 0.15 ? [i] : []);
}

/** A loud kick ringing through most of the beat: up to near 1, down only to `floor`. */
function ringingKicks(bpm: number, floor: number, seconds: number): number[] {
  const period = 60 / bpm;
  return smoothed(Array.from({ length: Math.round(seconds / DT) }, (_, i) => {
    const since = (i * DT) % period;
    return floor + (0.98 - floor) * Math.exp(-since / (period * 0.6));
  }));
}

Deno.test("a ringing kick train fires on each kick, close to it", () => {
  const fired = beats(ringingKicks(140, 0.85, 10), 0.8, 0.8).filter((f) => f >= 120);
  const kicks = Math.floor((8 * 140) / 60);
  assert(fired.length + 1 >= kicks && fired.length <= kicks + 1, `${fired.length} beats for ${kicks} kicks`);

  const period = 60 / 140 / DT;
  for (const frame of fired) {
    const into = frame % period;
    assert(into < 5 || into > period - 1, `a beat ${into} frames into the kick`);
  }
});

Deno.test("it never fires faster than eight a second", () => {
  const fired = beats(ringingKicks(720, 0.6, 5), 0.8, 0.8);
  for (let i = 1; i < fired.length; i++) assert((fired[i] - fired[i - 1]) * DT >= REFRACTORY - 1e-3);
  assert(fired.length <= 41, `${fired.length} beats in five seconds`);
});

Deno.test("a sustained tone fires at most once, and silence never", () => {
  const tone = smoothed(Array.from({ length: 600 }, (_, i) => i < 60 ? 0 : 0.8 + 0.01 * Math.sin(i * 0.7)));
  assert(beats(tone, 0.8, 0.8).length <= 1);
  assertEquals(beats(new Array(600).fill(0), 0.9, 0.9), []);
});

Deno.test("a single hit fires once, on time", () => {
  const low = smoothed(Array.from({ length: 300 }, (_, i) => {
    const since = (i - 120) * DT;
    return since < 0 ? 0.1 : 0.1 + 0.85 * Math.exp(-since / 0.3);
  }));
  const fired = beats(low, 0.8, 0.8);
  assertEquals(fired.length, 1);
  assert(fired[0] >= 120 && fired[0] < 126, `${fired}`);
});

Deno.test("quiet music stays calm, and so does a band low in its range", () => {
  const quiet = ringingKicks(140, 0.2, 10).map((v) => v * 0.4);
  assertEquals(beats(quiet, 0.25, 0.8), []);
  assertEquals(beats(ringingKicks(140, 0.85, 10), 0.8, 0.2), []);
});

Deno.test("an onset from rox takes the beat, so one kick isn't two", () => {
  const beat = new Beat();
  let own = 0;
  ringingKicks(120, 0.85, 4).forEach((low, i) => {
    own += beat.step({ low, level: 0.8, place: 0.8, onset: i % 30 === 1 }, DT) >= 0.15 ? 1 : 0;
  });
  assertEquals(own, 0);
});
