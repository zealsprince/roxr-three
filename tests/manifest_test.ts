import { assert, assertEquals } from "./assert.ts";
import { ENV, MANIFEST, rendererJson, RUN_ARGS } from "../tools/manifest.ts";

const info = (manifest: Record<string, unknown>) => ({
  id: "zealsprince-three-test",
  version: "0.1.0",
  author: "zealsprince",
  manifest: { label: "Test", description: "A test.", ...manifest },
});

type Renderer = Record<string, unknown> & { signals: { kind: string; low?: number; high?: number }[] };
const renderer = (json: Record<string, unknown>) => (json.capabilities as { renderer: Renderer }).renderer;

Deno.test("a manifest asking for the spectrum gets `spectrum: true`, and one that doesn't gets no key", () => {
  assertEquals(renderer(rendererJson(info({ spectrum: true }))).spectrum, true);
  assert(!("spectrum" in renderer(rendererJson(info({})))), "no key without the ask");
  assert(!("spectrum" in renderer(rendererJson(info({ spectrum: false })))), "no key for false");
});

Deno.test("the cover and rests are written the same way, and the palette always", () => {
  const all = renderer(rendererJson(info({ cover: true, rests: true })));
  assertEquals([all.cover, all.rests, all.palette, all.label], [true, true, true, "Test"]);

  const none = renderer(rendererJson(info({})));
  assertEquals(["cover" in none, "rests" in none, "gpu" in none], [false, false, false]);
});

Deno.test("the signals: three bands, a level, and a beat on the low band", () => {
  const signals = renderer(rendererJson(info({}))).signals;
  assertEquals(signals.map((s) => s.kind), ["band", "band", "band", "level", "beat"]);
  assertEquals([signals[4].low, signals[4].high], [30, 120]);
  assert(!("low" in signals[3]), "a level has no band");
});

Deno.test("the top level holds only the keys rox's manifest knows", () => {
  const json = rendererJson(info({}));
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
  assertEquals(json.entry, { script: { path: "rox-three.js", interpreter: "deno", args: RUN_ARGS } });
  assertEquals(MANIFEST, "renderer.json", "the name rox requires of a renderer's manifest");
});

Deno.test("a visual resizes unless its manifest says it can't", () => {
  assertEquals(renderer(rendererJson(info({}))).resizes, true);
  assertEquals(renderer(rendererJson(info({ resizes: true }))).resizes, true);
  assert(!("resizes" in renderer(rendererJson(info({ resizes: false })))), "no key when it opts out");
});

Deno.test("settings go into renderer.json with rox's fields, apply written out", () => {
  const json = renderer(rendererJson(info({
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
  assert(!("settings" in renderer(rendererJson(info({})))), "no key without settings");
});

Deno.test("a declaration rox would refuse stops the package", () => {
  let why = "";
  try {
    rendererJson(info({ settings: [{ key: "Look", type: "bool", title: "Look" }] }));
  } catch (error) {
    why = String(error);
  }
  assert(why.includes("lowercase"), why);
});

Deno.test("the package declares the runtime it needs, and a licence only when given one", () => {
  const plain = rendererJson(info({}));
  assertEquals(plain.programs, ["deno"]);
  assert(!("license" in (plain.meta as Record<string, unknown>)), "no licence unless one is given");

  const licensed = rendererJson({ ...info({}), license: "MIT OR Apache-2.0" });
  assertEquals((licensed.meta as Record<string, unknown>).license, "MIT OR Apache-2.0");
});

Deno.test("deno runs the bundle offline, from the package's folder, with no network", () => {
  assertEquals(RUN_ARGS[0], "run");
  for (const flag of ["--cached-only", "--no-remote", "--no-prompt", "--deny-net", "--allow-read=."]) {
    assertEquals(RUN_ARGS.includes(flag), true, flag);
  }
  assertEquals(RUN_ARGS.some((arg) => arg.startsWith("--allow-net") || arg === "--allow-all"), false);
  assertEquals(RUN_ARGS.find((arg) => arg.startsWith("--allow-env=")), `--allow-env=${ENV.join(",")}`);

  // rox refuses more than 32 arguments, or one past 256 characters.
  assertEquals(RUN_ARGS.length <= 32, true);
  assertEquals(RUN_ARGS.every((arg) => arg.length <= 256), true);
});
