import { assert, assertEquals } from "./assert.ts";
import { bandOrder, BASS_EASE, Eased, kindOf, Range } from "../src/signals.ts";
import type { PoolEntry } from "../src/wire.ts";

const entry = (name: string, kind: string | null = null, low: number | null = null): PoolEntry => ({
  name,
  kind,
  low,
  high: null,
});
const DT = 1 / 60;

Deno.test("bands sort by their low frequency, whatever they're named", () => {
  const kinds = [
    entry("Air", "band", 4000),
    entry("Bass", "band", 30),
    entry("Hits", "onset", 30),
    entry("Loud", "level"),
    entry("Body", "band", 250),
    entry("Odd", "spectral flux"),
  ].map(kindOf);

  assertEquals(bandOrder(kinds), [1, 4, 0]);
  assertEquals(kinds[5], { is: "named" });
  assertEquals(kinds[2], { is: "pulse" });
});

Deno.test("names rox words itself stand in for a missing kind", () => {
  const kinds = [
    entry("band 2000-8000 Hz"),
    entry("level"),
    entry("band 30-120 Hz"),
    entry("total of 1"),
    entry("trigger 30-120 Hz"),
  ]
    .map(kindOf);

  assertEquals(bandOrder(kinds), [2, 0]);
  assertEquals(kinds.map((k) => k.is), ["band", "level", "band", "total", "pulse"]);
});

Deno.test("a band kind without frequencies reads them from its name", () => {
  assertEquals(kindOf(entry("band 2000-8000 Hz", "band")), { is: "band", low: 2000 });
});

Deno.test("with no bands, the first three plain values stand in", () => {
  const kinds = [entry("Bass"), entry("onset 30-120 Hz"), entry("Air"), entry("Mood"), entry("Fourth")].map(
    kindOf,
  );
  assertEquals(bandOrder(kinds), [0, 2, 3]);
});

Deno.test("a step rises fast and falls slowly", () => {
  const eased = new Eased();
  const feed = (value: number, frames: number) => {
    for (let i = 0; i < frames; i++) eased.toward(value, BASS_EASE, DT);
    return eased.value;
  };

  const first = feed(1, 1);
  assert(first > 0.2 && first < 0.5, `after one frame ${first}`);
  assert(feed(1, 5) > 0.9, "nearly there a tenth of a second in");
  assert(feed(0, 6) > 0.6, "still high a tenth of a second after the drop");
  assert(feed(0, 120) < 0.01, "gone two seconds after");
  assertEquals(new Eased().toward(Number.NaN, BASS_EASE, DT), 0);
});

Deno.test("a loud track still swings, and a quiet passage after it reads quiet", () => {
  const range = new Range();
  const eased = new Eased();
  const feed = (value: number) => eased.toward(range.adapt(value, DT), BASS_EASE, DT);

  // Twenty seconds of a master holding the bass between 0.75 and 1.
  let seen = [1, 0];
  for (let frame = 0; frame < 60 * 20; frame++) {
    const low = feed(1 - 0.25 * ((frame % 30) / 30));
    if (frame > 60 * 15) seen = [Math.min(seen[0], low), Math.max(seen[1], low)];
  }
  assert(seen[1] > 0.85, `the beats peak at ${seen[1]}`);
  assert(seen[1] - seen[0] > 0.3, `the beats swing only ${seen}`);

  let low = 1;
  for (let i = 0; i < 60; i++) low = feed(0.3);
  assert(low < 0.25, `a second into the quiet ${low}`);
});
