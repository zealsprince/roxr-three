import { assert, assertEquals } from "./assert.ts";
import {
  announce,
  badCoverHeader,
  badFrameHeader,
  badSize,
  blockBytes,
  COVER_BYTES,
  COVER_PIXELS,
  FrameWriter,
  readCover,
  slotBytes,
} from "../src/layout.ts";

/** A block with the header rox writes. */
function block(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(blockBytes(width, height));
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RXF1"));
  view.setUint32(4, 1, true);
  view.setUint32(8, width, true);
  view.setUint32(12, height, true);
  view.setUint32(16, width * 4, true);
  view.setUint32(20, 2, true);
  view.setBigUint64(24, BigInt(slotBytes(width, height)), true);
  return bytes;
}

Deno.test("the sizes match the guide's worked example at 1280 by 720", () => {
  assertEquals(slotBytes(1280, 720), 3_690_496);
  assertEquals(blockBytes(1280, 720), 7_385_088);
  assertEquals(COVER_BYTES, 266_240);
});

Deno.test("a header rox wrote passes and a wrong one says why", () => {
  assertEquals(badFrameHeader(block(1280, 720), 1280, 720), null);
  assertEquals(badFrameHeader(block(1280, 720), 1920, 1080), "the frame mapping is too short");

  const wrong = block(64, 32);
  new DataView(wrong.buffer).setUint32(20, 3, true);
  assertEquals(badFrameHeader(wrong, 64, 32), "the frame mapping's slots is 3, not 2");
});

Deno.test("sizes outside 16x16 to 3840x2160 are refused", () => {
  assertEquals(badSize(16, 16), null);
  assertEquals(badSize(3840, 2160), null);
  assertEquals(badSize(37, 1000), null);
  assert(badSize(15, 100) !== null);
  assert(badSize(3841, 100) !== null);
  assert(badSize(100, 2161) !== null);
});

Deno.test("a frame goes odd, pixels, stamp, even, into slot n % 2", () => {
  const width = 70;
  const height = 3;
  const bytes = block(width, height);
  const view = new DataView(bytes.buffer);
  const writer = new FrameWriter(bytes, width, height);
  const slot1 = 4096 + slotBytes(width, height);

  for (const n of [0, 1, 2, 7]) {
    const base = 4096 + (n % 2) * slotBytes(width, height);
    let seenDuring = -1n;

    const slot = writer.write(n, (pixels) => {
      seenDuring = view.getBigUint64(base, true);
      assertEquals(pixels.length, width * 4 * height);
      assertEquals(pixels.byteOffset, base + 64);
      pixels.fill(n + 1);
    }, () => 123_456_789n);

    assertEquals(slot, n % 2);
    assertEquals(seenDuring, BigInt(2 * n + 1));
    assertEquals(view.getBigUint64(base, true), BigInt(2 * n + 2));
    assertEquals(view.getBigUint64(base + 8, true), 123_456_789n);
    assertEquals(view.getUint32(base + 16, true), width);
    assertEquals(view.getUint32(base + 20, true), height);
    assertEquals(bytes[base + 64], n + 1);
    assertEquals(bytes[base + 64 + width * 4 * height - 1], n + 1);
  }

  assertEquals(writer.slotOffset(1), slot1);
  // The header is left as rox wrote it.
  assertEquals(badFrameHeader(bytes, width, height), null);
});

Deno.test("a frame smaller than the mapping says its size and packs its rows at its own width", () => {
  // The mapping at 64 by 8, a frame drawn at 20 by 3 after a size line.
  const bytes = block(64, 8);
  const view = new DataView(bytes.buffer);
  const writer = new FrameWriter(bytes, 64, 8);
  const base = 4096 + slotBytes(64, 8);

  // Whatever an earlier, larger frame left past the new one stays as it was.
  bytes.fill(0xee, base + 64, base + 64 + 64 * 4 * 8);

  const slot = writer.write(
    1,
    (pixels) => {
      assertEquals(pixels.length, 20 * 4 * 3);
      assertEquals(pixels.byteOffset, base + 64);
      for (let y = 0; y < 3; y++) pixels.fill(y + 1, y * 80, (y + 1) * 80);
    },
    () => 1n,
    20,
    3,
  );

  assertEquals(slot, 1);
  assertEquals([view.getUint32(base + 16, true), view.getUint32(base + 20, true)], [20, 3]);

  // Row 1 starts 80 bytes in, right after row 0: packed at 20 wide, not 64.
  assertEquals([bytes[base + 64 + 79], bytes[base + 64 + 80], bytes[base + 64 + 239]], [1, 2, 3]);
  assertEquals(bytes[base + 64 + 240], 0xee);
});

Deno.test("a frame past the mapping is refused before anything is written", () => {
  const bytes = block(32, 16);
  const writer = new FrameWriter(bytes, 32, 16);
  let threw = false;

  try {
    writer.write(0, () => {}, () => 1n, 33, 16);
  } catch {
    threw = true;
  }
  assert(threw, "a frame wider than the mapping throws");
  assertEquals(new DataView(bytes.buffer).getBigUint64(4096, true), 0n);
});

Deno.test("an announce is f, the frame, the slot and a newline, inside 64 bytes", () => {
  assertEquals(announce(0, 0), "f 0 0\n");
  assertEquals(announce(12345, 1), "f 12345 1\n");
  assert(announce(Number.MAX_SAFE_INTEGER, 1).length <= 64);
});

function coverBlock(seq: bigint, fill: number): Uint8Array {
  const bytes = new Uint8Array(COVER_BYTES);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RXC1"));
  view.setUint32(4, 1, true);
  view.setUint32(8, 256, true);
  view.setUint32(12, 256, true);
  view.setBigUint64(16, seq, true);
  bytes.fill(fill, 64, 64 + COVER_PIXELS);
  return bytes;
}

Deno.test("the cover reads whole, torn while odd, empty at 0", () => {
  const into = new Uint8Array(COVER_PIXELS);

  assertEquals(badCoverHeader(coverBlock(2n, 9)), null);
  assertEquals(readCover(coverBlock(2n, 9), into), { is: "whole", seq: 2 });
  assertEquals(into[0], 9);
  assertEquals(into[COVER_PIXELS - 1], 9);

  assertEquals(readCover(coverBlock(3n, 9), into), { is: "torn" });
  assertEquals(readCover(coverBlock(0n, 9), into), { is: "empty" });

  const bad = coverBlock(2n, 0);
  new DataView(bad.buffer).setUint32(8, 512, true);
  assertEquals(badCoverHeader(bad), "the cover mapping isn't 256 by 256");
});
