import { assertEquals } from "./assert.ts";
import { Lines, parse } from "../src/wire.ts";

// Every line the guide lists under "rox to the renderer", as written there.
const GUIDE = {
  hello: '{"hello":1,"width":1280,"height":720,"handle":0}',
  helloCover: '{"hello":1,"width":1280,"height":720,"handle":0,"cover":{"fd":4,"width":256,"height":256}}',
  helloSpectrum:
    '{"hello":1,"width":1280,"height":720,"handle":0,"spectrum":{"fd":4,"bytes":4096,"log_bins":128,"linear_bins":512,"rate":62.5}}',
  helloTexture:
    '{"hello":1,"width":1920,"height":1080,"handle":0,"texture":{"fd":4,"width":1920,"height":1080,"allocation_size":8847360,"memory_type":0,"handle_type":"opaque-fd","format":37,"view_formats":[43,37],"flags":8,"usage":31,"tiling":0,"layout":1,"device_uuid":"00000000100000000000000000000000","driver_uuid":"414d442d4d4553412d44525600000000"}}',
  pool:
    '{"pool":[{"id":1,"name":"Kick","kind":"band","low":30,"high":120},{"id":2,"name":"onset 30-120 Hz","kind":"onset","low":30,"high":120},{"id":3,"name":"level","kind":"level"},{"id":4,"name":"total of 1","kind":"aggregate"}]}',
  signals: '{"signals":[0.3958,0.0,1.0],"time":4.224,"playing":true}',
  pointer: '{"pointer":{"kind":"move","x":0.27,"y":0.36}}',
  palette:
    '{"palette":{"background":"#121212","surface":"#181818","text":"#c0c0c0","muted":"#808080","accent":"#ffb300","highlight":"#facc15","dark":true,"stage":"#121212"}}',
  cover: '{"cover":2}',
  coverNull: '{"cover":null}',
  pause: '{"pause":true}',
  helloFrames: '{"hello":1,"width":1008,"height":560,"handle":0,"frames":{"width":1920,"height":1080}}',
  helloSettings:
    '{"hello":1,"width":1008,"height":560,"handle":0,"frames":{"width":1920,"height":1080},"settings":{"look":"rainbow","rate":60.0}}',
  size: '{"size":{"width":1600,"height":896}}',
  settings: '{"settings":{"look":"ember","rate":60.0}}',
};

Deno.test("hello, with and without a cover or a spectrum, and with a texture this host ignores", () => {
  const plain = {
    type: "hello" as const,
    width: 1280,
    height: 720,
    handle: 0,
    frames: null,
    settings: null,
    cover: null,
    spectrum: null,
    maxFps: null,
  };
  assertEquals(parse(GUIDE.hello), plain);
  assertEquals(parse(GUIDE.helloCover), {
    ...plain,
    cover: { fd: 4, handle: null, width: 256, height: 256 },
  });
  assertEquals(parse(GUIDE.helloSpectrum), { ...plain, spectrum: { fd: 4, handle: null, bytes: 4096 } });
  assertEquals(parse(GUIDE.helloTexture), { ...plain, width: 1920, height: 1080 });
});

// Copied from rox's examples/renderers/hello, which rox holds its own code to.
Deno.test("hello reads as each system writes it, and as a rox from later might", async () => {
  for (const system of ["linux", "macos", "windows", "later"]) {
    const text = await Deno.readTextFile(new URL(`hello/${system}.jsonl`, import.meta.url));

    for (const line of text.trim().split("\n")) {
      const hello = parse(line);
      if (hello.type !== "hello") throw new Error(`${system}: ${line}`);
      assertEquals(hello.width > 0 && hello.height > 0, true, line);

      if (hello.cover === null) continue;
      const { fd, handle } = hello.cover;
      assertEquals(system === "windows" ? fd : handle, null, line);
      assertEquals(hello.maxFps, 30, line);
    }
  }
});

Deno.test("the limit moves in a line of its own, and null lifts it", () => {
  assertEquals(parse('{"max_fps":15}'), { type: "maxFps", fps: 15 });
  for (const line of ['{"max_fps":null}', '{"max_fps":0}', '{"max_fps":"a"}']) {
    assertEquals(parse(line), { type: "maxFps", fps: null }, line);
  }
});

Deno.test("hello from a rox that resizes names the mapping under frames, and the settings", () => {
  const resizing = parse(GUIDE.helloFrames);
  if (resizing.type !== "hello") throw new Error(resizing.type);
  assertEquals([resizing.width, resizing.height, resizing.frames, resizing.settings], [
    1008,
    560,
    { width: 1920, height: 1080 },
    null,
  ]);

  const set = parse(GUIDE.helloSettings);
  if (set.type !== "hello") throw new Error(set.type);
  assertEquals(set.settings, { look: "rainbow", rate: 60 });
});

Deno.test("the size line and the settings line", () => {
  assertEquals(parse(GUIDE.size), { type: "size", width: 1600, height: 896 });
  assertEquals(parse(GUIDE.settings), { type: "settings", values: { look: "ember", rate: 60 } });

  for (const line of ['{"size":{"width":16.5,"height":9}}', '{"size":{"width":16}}', '{"size":null}']) {
    assertEquals(parse(line), { type: "unknown" }, line);
  }
  assertEquals(parse('{"settings":[1,2]}'), { type: "unknown" });
});

Deno.test("the pool keeps names, kinds and bands, and an aggregate has no band", () => {
  assertEquals(parse(GUIDE.pool), {
    type: "pool",
    entries: [
      { name: "Kick", kind: "band", low: 30, high: 120 },
      { name: "onset 30-120 Hz", kind: "onset", low: 30, high: 120 },
      { name: "level", kind: "level", low: null, high: null },
      { name: "total of 1", kind: "aggregate", low: null, high: null },
    ],
  });
  assertEquals(parse('{"pool":[]}'), { type: "pool", entries: [] });
});

Deno.test("signals, the pointer, the palette, the cover and pause", () => {
  assertEquals(parse(GUIDE.signals), { type: "signals", values: [0.3958, 0, 1], time: 4.224, playing: true });
  assertEquals(parse('{"signals":[],"time":0,"playing":false}'), {
    type: "signals",
    values: [],
    time: 0,
    playing: false,
  });

  assertEquals(parse('{"signals":[0.5],"time":1}'), {
    type: "signals",
    values: [0.5],
    time: 1,
    playing: null,
  });
  assertEquals(parse(GUIDE.pointer), {
    type: "pointer",
    kind: "move",
    x: 0.27,
    y: 0.36,
    button: null,
    dx: 0,
    dy: 0,
  });
  assertEquals(parse('{"pointer":{"kind":"down","x":0.5,"y":0.5,"button":"left"}}'), {
    type: "pointer",
    kind: "down",
    x: 0.5,
    y: 0.5,
    button: "left",
    dx: 0,
    dy: 0,
  });
  assertEquals(parse('{"pointer":{"kind":"scroll","x":0.25,"y":1.0,"dx":0.0,"dy":-1.0}}'), {
    type: "pointer",
    kind: "scroll",
    x: 0.25,
    y: 1,
    button: null,
    dx: 0,
    dy: -1,
  });
  assertEquals(parse('{"pointer":{"kind":"leave"}}'), {
    type: "pointer",
    kind: "leave",
    x: null,
    y: null,
    button: null,
    dx: 0,
    dy: 0,
  });
  assertEquals(parse(GUIDE.palette), {
    type: "palette",
    palette: {
      background: "#121212",
      surface: "#181818",
      text: "#c0c0c0",
      muted: "#808080",
      accent: "#ffb300",
      highlight: "#facc15",
      dark: true,
      stage: "#121212",
      artPrimary: null,
      artSecondary: null,
    },
  });
  assertEquals(parse(GUIDE.cover), { type: "cover", seq: 2 });
  assertEquals(parse(GUIDE.coverNull), { type: "cover", seq: null });
  assertEquals(parse(GUIDE.pause), { type: "pause", paused: true });
  assertEquals(parse('{"pause":false}'), { type: "pause", paused: false });
});

Deno.test("art colours come under their own names", () => {
  const line = parse(
    '{"palette":{"accent":"#ff0000","art_primary":"#3050d0","art_secondary":"#d03050","dark":false}}',
  );
  if (line.type !== "palette") throw new Error(line.type);
  assertEquals([line.palette.artPrimary, line.palette.artSecondary, line.palette.dark], [
    "#3050d0",
    "#d03050",
    false,
  ]);
});

Deno.test("anything else is unknown and skipped", () => {
  for (const line of ['{"tempo":128}', "not json", "[1,2]", "42", "", '{"cover":"big"}', '{"pause":"yes"}']) {
    assertEquals(parse(line), { type: "unknown" }, line);
  }
});

Deno.test("lines come whole however the chunks fall, multi-byte text included", () => {
  const text =
    `${GUIDE.hello}\n{"pool":[{"name":"Bässe ♪","kind":"band","low":30,"high":120}]}\n${GUIDE.pause}\n`;
  const bytes = new TextEncoder().encode(text);

  for (const size of [1, 2, 3, 7, 64, bytes.length]) {
    const lines = new Lines();
    const got: string[] = [];
    for (let at = 0; at < bytes.length; at += size) got.push(...lines.push(bytes.slice(at, at + size)));
    assertEquals(got, text.split("\n").slice(0, 3), `chunks of ${size}`);
  }
});

Deno.test("a pool line far past a pipe's atomic size arrives whole", () => {
  const entries = Array.from({ length: 4000 }, (_, i) => `{"id":${i},"name":"band ${i + 20}-${i + 40} Hz"}`);
  const line = `{"pool":[${entries.join(",")}]}\n`;
  const bytes = new TextEncoder().encode(line);
  const lines = new Lines();
  const got: string[] = [];

  for (let at = 0; at < bytes.length; at += 4096) got.push(...lines.push(bytes.subarray(at, at + 4096)));
  const message = parse(got[0]);
  assertEquals(message.type === "pool" ? message.entries.length : 0, 4000);
});
