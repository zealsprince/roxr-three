import { assert, assertEquals } from "./assert.ts";
import { pluginJson } from "../tools/manifest.ts";

const info = (manifest: Record<string, unknown>) => ({
  id: "rox-three-test",
  version: "0.1.0",
  author: "zealsprince",
  manifest: { label: "Test", description: "A test.", ...manifest },
});

type Renderer = Record<string, unknown> & { signals: { kind: string; low?: number; high?: number }[] };
const renderer = (json: Record<string, unknown>) => (json.capabilities as { renderer: Renderer }).renderer;

Deno.test("a manifest asking for the spectrum gets `spectrum: true`, and one that doesn't gets no key", () => {
  assertEquals(renderer(pluginJson(info({ spectrum: true }))).spectrum, true);
  assert(!("spectrum" in renderer(pluginJson(info({})))), "no key without the ask");
  assert(!("spectrum" in renderer(pluginJson(info({ spectrum: false })))), "no key for false");
});

Deno.test("the cover and rests are written the same way, and the palette always", () => {
  const all = renderer(pluginJson(info({ cover: true, rests: true })));
  assertEquals([all.cover, all.rests, all.palette, all.label], [true, true, true, "Test"]);

  const none = renderer(pluginJson(info({})));
  assertEquals(["cover" in none, "rests" in none, "gpu" in none], [false, false, false]);
});

Deno.test("the signals: three bands, a level, and a beat on the low band", () => {
  const signals = renderer(pluginJson(info({}))).signals;
  assertEquals(signals.map((s) => s.kind), ["band", "band", "band", "level", "beat"]);
  assertEquals([signals[4].low, signals[4].high], [30, 120]);
  assert(!("low" in signals[3]), "a level has no band");
});

Deno.test("the top level holds only the keys rox's manifest knows", () => {
  const json = pluginJson(info({}));
  assertEquals(Object.keys(json).sort(), [
    "api",
    "capabilities",
    "entry",
    "id",
    "meta",
    "name",
    "programs",
    "version",
  ]);
  assertEquals(json.entry, { script: { path: "rox-three.js", interpreter: "rox-three" } });
});

Deno.test("a visual resizes unless its manifest says it can't", () => {
  assertEquals(renderer(pluginJson(info({}))).resizes, true);
  assertEquals(renderer(pluginJson(info({ resizes: true }))).resizes, true);
  assert(!("resizes" in renderer(pluginJson(info({ resizes: false })))), "no key when it opts out");
});

Deno.test("settings go into plugin.json with rox's fields, apply written out", () => {
  const json = renderer(pluginJson(info({
    settings: [
      { key: "look", type: "enum", title: "Look", choices: [{ value: "a", label: "A", note: "x" }] },
      {
        key: "speed",
        type: "number",
        title: "Speed",
        min: 0,
        max: 2,
        step: 0.5,
        default: 1,
        apply: "restart",
      },
    ],
  })));
  assertEquals(json.settings, [
    { key: "look", type: "enum", title: "Look", choices: [{ value: "a", label: "A" }], apply: "line" },
    { key: "speed", type: "number", title: "Speed", min: 0, max: 2, step: 0.5, default: 1, apply: "restart" },
  ]);
  assert(!("settings" in renderer(pluginJson(info({})))), "no key without settings");
});

Deno.test("a declaration rox would refuse stops the package", () => {
  let why = "";
  try {
    pluginJson(info({ settings: [{ key: "Look", type: "bool", title: "Look" }] }));
  } catch (error) {
    why = String(error);
  }
  assert(why.includes("lowercase"), why);
});

Deno.test("the package declares the runtime it needs, and a licence only when given one", () => {
  const plain = pluginJson(info({}));
  assertEquals(plain.programs, ["deno"]);
  assert(!("license" in (plain.meta as Record<string, unknown>)), "no licence unless one is given");

  const licensed = pluginJson({ ...info({}), license: "MIT OR Apache-2.0" });
  assertEquals((licensed.meta as Record<string, unknown>).license, "MIT OR Apache-2.0");
});
