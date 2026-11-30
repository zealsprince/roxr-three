import { assert, assertEquals } from "./assert.ts";
import { badPreviews, checkPicture, packagedName, sniff } from "../tools/previews.ts";
import { rendererJson } from "../tools/manifest.ts";

/** A PNG header that claims `width` by `height`: enough for the header check. */
function png(width: number, height: number): Uint8Array {
  const out = new Uint8Array(33);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  out.set(new TextEncoder().encode("IHDR"), 12);
  const view = new DataView(out.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return out;
}

function webp(kind: "VP8 " | "VP8L" | "VP8X", width: number, height: number): Uint8Array {
  const out = new Uint8Array(40);
  const text = new TextEncoder();
  out.set(text.encode("RIFF"), 0);
  out.set(text.encode("WEBP"), 8);
  out.set(text.encode(kind), 12);
  const view = new DataView(out.buffer);
  if (kind === "VP8 ") {
    view.setUint16(26, width, true);
    view.setUint16(28, height, true);
  } else if (kind === "VP8L") {
    out[20] = 0x2f;
    view.setUint32(21, (width - 1) | ((height - 1) << 14), true);
  } else {
    for (const [at, v] of [[24, width - 1], [27, height - 1]]) {
      out[at] = v & 0xff;
      out[at + 1] = (v >> 8) & 0xff;
      out[at + 2] = (v >> 16) & 0xff;
    }
  }
  return out;
}

function jpeg(width: number, height: number): Uint8Array {
  // SOI, an APP0 of 16 bytes, then a baseline SOF0.
  const out = new Uint8Array(2 + 18 + 19);
  out.set([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
  out.set([0xff, 0xc0, 0, 17, 8], 20);
  const view = new DataView(out.buffer);
  view.setUint16(25, height);
  view.setUint16(27, width);
  return out;
}

Deno.test("each format's size reads off its header", () => {
  assertEquals(sniff(png(1280, 720)), { format: "png", width: 1280, height: 720 });
  assertEquals(sniff(jpeg(640, 400)), { format: "jpeg", width: 640, height: 400 });
  for (const kind of ["VP8 ", "VP8L", "VP8X"] as const) {
    assertEquals(sniff(webp(kind, 1280, 720)), { format: "webp", width: 1280, height: 720 }, kind);
  }
});

Deno.test("a picture past rox's caps, or under another format's name, is refused", () => {
  assert(String(checkPicture("previews/a.png", png(3841, 100))).includes("past the 3840"), "too wide");
  assert(String(checkPicture("previews/a.png", png(3840, 2161))).includes("past"), "too many pixels");
  assert(
    typeof checkPicture("previews/a.png", png(2160, 3840)) === "object",
    "a tall 4K is fine, as rox's own check has it",
  );
  assert(String(checkPicture("previews/a.webp", png(10, 10))).includes("another format"), "renamed");
  assert(
    String(checkPicture("previews/a.png", new TextEncoder().encode("not a picture"))).includes("isn't a PNG"),
  );

  const big = new Uint8Array((2 << 20) + 1);
  big.set(png(10, 10));
  assert(String(checkPicture("previews/a.png", big)).includes("over the 2.1 MB"), "over 2 MiB");
});

Deno.test("the declaration is held to rox's rules", () => {
  const ok = { file: "previews/a.webp", caption: "A", theme: "dark" };
  assertEquals(badPreviews([ok]), null);
  assertEquals(badPreviews(undefined), null);

  const seven = Array.from({ length: 7 }, (_, i) => ({ file: `p/${i}.png` }));
  assert(String(badPreviews(seven)).includes("at most 6"), "count");
  assert(String(badPreviews([{ file: "a.gif" }])).includes(".png, .jpg or .webp"), "format");
  assert(
    String(badPreviews([{ file: "x/a.png" }, { file: "y/A.png" }])).includes("twice"),
    "two of one name",
  );
  assert(String(badPreviews([{ file: "a.png", caption: "x".repeat(121) }])).includes("120"), "caption");
  assert(String(badPreviews([{ file: "a.png", theme: "dusk" }])).includes("light and dark"), "theme");
  assert(String(badPreviews([{ file: "a‮.png" }])).includes("plain name"), "a direction mark");
});

Deno.test("renderer.json lists them under meta, by the name the package carries", () => {
  assertEquals(packagedName("../previews/day.webp"), "previews/day.webp");
  const json = rendererJson({
    id: "rox-three-test",
    version: "0.1.0",
    author: "zealsprince",
    manifest: {
      label: "Test",
      description: "A test.",
      previews: [
        { file: "previews/dark.webp", caption: "Dark", theme: "dark", shot: { at: 4 } },
        { file: "../light.png", theme: "light" },
      ],
    },
  });
  assertEquals((json.meta as Record<string, unknown>).previews, [
    { file: "previews/dark.webp", caption: "Dark", theme: "dark" },
    { file: "previews/light.png", theme: "light" },
  ]);

  const none = rendererJson({
    id: "t",
    version: "0.1.0",
    author: "z",
    manifest: { label: "T", description: "." },
  });
  assert(!("previews" in (none.meta as Record<string, unknown>)), "no key without previews");
});
