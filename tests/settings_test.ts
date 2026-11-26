import { assert, assertEquals } from "./assert.ts";
import { accept, badSettings, defaultOf, type Setting, valuesFor } from "../src/settings.ts";

// Plasma's declaration, as rox's guide gives it.
const PLASMA: Setting[] = [
  {
    key: "look",
    type: "enum",
    title: "Look",
    choices: [
      { value: "rainbow", label: "Rainbow" },
      { value: "ember", label: "Ember" },
      { value: "ice", label: "Ice" },
    ],
    default: "rainbow",
    apply: "line",
  },
  {
    key: "rate",
    type: "number",
    title: "Frames a Second",
    min: 10,
    max: 60,
    step: 10,
    default: 60,
    apply: "restart",
  },
  { key: "rings", type: "bool", title: "Rings" },
];

Deno.test("rox's own example declaration passes", () => {
  assertEquals(badSettings(PLASMA), null);
  assertEquals(badSettings(undefined), null);
  assertEquals(badSettings([]), null);
});

Deno.test("a value is held to its setting: a choice, a boolean, a number in range on its step", () => {
  const [look, rate, rings] = PLASMA;
  assertEquals([accept(look, "ice"), accept(look, "lava"), accept(look, 1)], ["ice", undefined, undefined]);
  assertEquals([accept(rings, true), accept(rings, "true")], [true, undefined]);
  assertEquals([accept(rate, 34), accept(rate, 36), accept(rate, 9), accept(rate, 61)], [
    30,
    40,
    undefined,
    undefined,
  ]);
  assertEquals([defaultOf(look), defaultOf(rate), defaultOf(rings)], ["rainbow", 60, false]);
});

Deno.test("every declared key is there, stored where it's taken, default where it isn't", () => {
  assertEquals(valuesFor(PLASMA, null), { look: "rainbow", rate: 60, rings: false });
  assertEquals(valuesFor(PLASMA, { look: "ember", rate: 999, rings: true, gone: 1 }), {
    look: "ember",
    rate: 60,
    rings: true,
  });
});

Deno.test("each of rox's rules refuses a declaration, saying which setting and why", () => {
  const bool = (over: Record<string, unknown>) => [{ key: "a", type: "bool", title: "A", ...over }];
  const choices = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `V ${i}` }));
  const cases: [unknown, string][] = [
    [Array.from({ length: 33 }, (_, i) => ({ key: `k${i}`, type: "bool", title: "K" })), "at most 32"],
    [bool({ key: "Look" }), "lowercase"],
    [bool({ key: "9a" }), "lowercase"],
    [bool({ key: "a".repeat(33) }), "32 bytes"],
    [[...bool({}), ...bool({ title: "B" })], "same key"],
    [bool({ title: "  " }), "empty"],
    [bool({ title: "x".repeat(49) }), "over 48"],
    [bool({ title: "A‮B" }), "direction"],
    [bool({ title: "A\u0007" }), "control"],
    [bool({ apply: "now" }), "line or restart"],
    [bool({ min: 0 }), "bool with"],
    [bool({ default: "yes" }), "default"],
    [[{ key: "a", type: "colour", title: "A" }], "enum, bool and number"],
    [[{ key: "a", type: "enum", title: "A", choices: [] }], "1 to 32"],
    [[{ key: "a", type: "enum", title: "A", choices: choices(33) }], "1 to 32"],
    [[{ key: "a", type: "enum", title: "A", choices: [{ value: "", label: "E" }] }], "choice value"],
    [[{ key: "a", type: "enum", title: "A", choices: [{ value: "é".repeat(33), label: "E" }] }], "64 bytes"],
    [[{
      key: "a",
      type: "enum",
      title: "A",
      choices: [{ value: "x", label: "X" }, { value: "x", label: "Y" }],
    }], "twice"],
    [[{ key: "a", type: "enum", title: "A", choices: [{ value: "x", label: "" }] }], "choice label"],
    [[{ key: "a", type: "enum", title: "A", choices: choices(2), step: 1 }], "enum with"],
    [[{ key: "a", type: "enum", title: "A", choices: choices(2), default: "v9" }], "default"],
    [[{ key: "a", type: "number", title: "A", min: 0 }], "without a min and a max"],
    [[{ key: "a", type: "number", title: "A", min: 2, max: 1 }], "min below max"],
    [[{ key: "a", type: "number", title: "A", min: 0, max: 1, step: 0 }], "step"],
    [[{ key: "a", type: "number", title: "A", min: 0, max: 1, default: 2 }], "default"],
    [[{ key: "a", type: "number", title: "A", min: 0, max: 1, choices: [] }], "number with choices"],
  ];

  for (const [settings, says] of cases) {
    const why = badSettings(settings);
    assert(why !== null && why.includes(says), `${JSON.stringify(settings).slice(0, 80)}: ${why}`);
  }

  // The reason names the setting by its key.
  assert(badSettings(bool({ title: "" }))!.startsWith(`setting "a"`), "named");
});

Deno.test("at the limits rox allows, a declaration passes", () => {
  // 32 settings, a 32-byte key, 48-character text, 32 choices of 64-byte values.
  const choices = Array.from(
    { length: 32 },
    (_, i) => ({ value: `${i}`.padStart(64, "v"), label: "L".repeat(48) }),
  );
  const settings = [
    { key: "a".repeat(32), type: "enum", title: "T".repeat(48), choices },
    ...Array.from({ length: 31 }, (_, i) => ({ key: `n${i}`, type: "number", title: "N", min: -1, max: 1 })),
  ];
  assertEquals(badSettings(settings), null);
});
