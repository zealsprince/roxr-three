import { inflateRawSync } from "node:zlib";

import { assert, assertEquals } from "./assert.ts";
import { badName, crc32, entriesOf, pack } from "../tools/pack.ts";
import { command } from "../tools/spawn.ts";

const SCRATCH = ".cache/pack-test";
const RENDERER = JSON.stringify({ capabilities: { renderer: { label: "Test" } } });
const PLUGIN = JSON.stringify({ capabilities: { source: {} } });

async function scratch(name: string, files: Record<string, string>, modes: Record<string, number> = {}) {
  const dir = `${SCRATCH}/${name}`;
  await Deno.remove(dir, { recursive: true }).catch(() => {});
  await Deno.mkdir(`${dir}/src`, { recursive: true });

  for (const [path, text] of Object.entries(files)) {
    const full = `${dir}/src/${path}`;
    await Deno.mkdir(full.replace(/\/[^/]*$/, ""), { recursive: true });
    await Deno.writeTextFile(full, text);
    if (modes[path] !== undefined) await Deno.chmod(full, modes[path]);
  }
  return dir;
}

const refusal = (work: Promise<unknown>) => work.then(() => "", (e) => String(e));

interface Read {
  name: string;
  data: Uint8Array;
  mode: number;
  time: number;
  date: number;
  method: number;
  madeBy: number;
}

function read(bytes: Uint8Array): Read[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assertEquals(view.getUint32(end, true), 0x06054b50);

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out: Read[] = [];

  for (let i = 0; i < count; i++) {
    assertEquals(view.getUint32(at, true), 0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));

    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = new Uint8Array(inflateRawSync(bytes.subarray(start, start + packed)));
    assertEquals(crc32(data), crc, name);

    out.push({
      name,
      data,
      mode: view.getUint32(at + 38, true) >>> 16,
      time: view.getUint16(at + 12, true),
      date: view.getUint16(at + 14, true),
      method,
      madeBy: view.getUint16(at + 4, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  return out;
}

Deno.test("the CRC is the zip one", () => {
  assertEquals(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

Deno.test("a folder packs sorted, deflated, stamped 1980 and with each file's mode", async () => {
  const dir = await scratch("roundtrip", {
    "renderer.json": RENDERER,
    "bin/run": "#!/bin/sh\n",
    "previews/a.png": "png",
    "B.txt": "upper",
    "empty": "",
  }, { "bin/run": 0o755, "renderer.json": 0o644 });

  await pack(`${dir}/src`, `${dir}/out.roxr`);
  const entries = read(await Deno.readFile(`${dir}/out.roxr`));

  assertEquals(entries.map((e) => e.name), ["B.txt", "bin/run", "empty", "previews/a.png", "renderer.json"]);
  assertEquals(new TextDecoder().decode(entries[1].data), "#!/bin/sh\n");
  assertEquals(entries[2].data.length, 0);
  assertEquals(entries[1].mode, 0o100755);
  assertEquals(entries[4].mode, 0o100644);
  assert(entries.every((e) => e.method === 8 && e.time === 0 && e.date === 0x21), "deflated, 1980-01-01");
  assert(entries.every((e) => e.madeBy >> 8 === 3), "made on Unix, so the mode is read");
});

Deno.test("packing twice gives the same bytes, whatever the files' times", async () => {
  const dir = await scratch("stable", { "workspace.json": "{}", "assets/a.png": "alpha" });

  await pack(`${dir}/src`, `${dir}/first.roxw`);
  await Deno.utime(`${dir}/src/assets/a.png`, 1, 1);
  await pack(`${dir}/src`, `${dir}/second.roxw`);

  assertEquals(await Deno.readFile(`${dir}/first.roxw`), await Deno.readFile(`${dir}/second.roxw`));
});

Deno.test("what the OS writes stays out, as rox leaves it out of a package", async () => {
  const dir = await scratch("skipped", { "renderer.json": "{}", ".DS_Store": "x", "sub/Thumbs.db": "x" });

  assertEquals((await entriesOf(`${dir}/src`)).map((e) => e.name), ["renderer.json"]);
});

Deno.test("a link or two names that differ only by case are refused", async () => {
  const linked = await scratch("link", { "renderer.json": "{}" });

  const ln = await command("ln", { args: ["-s", "renderer.json", `${linked}/src/link`] }).output();
  assert(ln.success, "ln made the link");
  const why = await refusal(entriesOf(`${linked}/src`));
  assert(why.includes("symlink"), why);

  const cased = await scratch("case", { "a.txt": "one", "A.TXT": "two" });

  // A default macOS volume and Windows fold the two onto one file, so there the case can't be made.
  const made = [...Deno.readDirSync(`${cased}/src`)].length;
  if (made < 2) return;

  const caseWhy = await refusal(entriesOf(`${cased}/src`));
  assert(caseWhy.includes("only by case"), caseWhy);
});

Deno.test("a name rox refuses is refused for the reason rox gives", () => {
  const refused: [string, string][] = [
    ["../evil.txt", ".."],
    ["/etc/evil", "absolute"],
    ["C:evil.txt", "colon"],
    ["assets\\a.png", "backslash"],
    ["assets//a.png", "empty component"],
    ["a/./b", "."],
    ["CON", "Windows reserves"],
    ["assets/nul.png", "Windows reserves"],
    ["Com1.txt", "Windows reserves"],
    ["dot.", "Windows reserves"],
    ["space ", "Windows reserves"],
    ["zero\u200B.png", "direction"],
    ["a\u0007.txt", "direction"],
    ["nul\u0000.txt", "direction"],
    ["gnp\u202E.exe", "direction"],
  ];
  for (const [name, reason] of refused) {
    const why = badName(name);
    assert(why !== null && why.includes(reason), `${JSON.stringify(name)}: ${why}`);
  }

  for (const name of ["console.txt", "com0.txt", "lpt10", "nullable.json", "previews/day.webp", "été.png"]) {
    assertEquals(badName(name), null, name);
  }
});

Deno.test("a renderer packs only as a .roxr holding renderer.json, with rox's line otherwise", async () => {
  const renderer = "This is a renderer. A renderer ships as a .roxr file with a renderer.json manifest.";
  const plugin = "This is a plugin. A plugin ships as a .roxp file with a plugin.json manifest.";

  const old = await scratch("old-name", { "plugin.json": RENDERER });
  assertEquals(await refusal(pack(`${old}/src`, `${old}/out.roxr`)), `Error: ${renderer}`);
  assertEquals(await refusal(pack(`${old}/src`, `${old}/out.roxp`)), `Error: ${renderer}`);

  const right = await scratch("right", { "renderer.json": RENDERER });
  assertEquals(await refusal(pack(`${right}/src`, `${right}/out.roxp`)), `Error: ${renderer}`);
  assertEquals(await refusal(pack(`${right}/src`, `${right}/OUT.ROXR`)), "");

  const source = await scratch("source", { "renderer.json": PLUGIN });
  assertEquals(await refusal(pack(`${source}/src`, `${source}/out.roxr`)), `Error: ${plugin}`);

  const none = await scratch("none", { "workspace.json": "{}" });
  assert((await refusal(pack(`${none}/src`, `${none}/out.roxr`))).includes("holds no renderer.json"), "none");
  assertEquals(await refusal(pack(`${none}/src`, `${none}/out.roxw`)), "", "a workspace names no manifest");
});

Deno.test("the package can't be written inside the folder it packs", async () => {
  const dir = await scratch("inside", { "renderer.json": RENDERER });

  const why = await refusal(pack(`${dir}/src`, `${dir}/src/out.roxr`));
  assert(why.includes("can't go inside src/"), why);
});
