import * as THREE from "three/webgpu";

import { assert, assertEquals, assertNear } from "./assert.ts";
import { Orbit } from "../src/orbit.ts";
import { CLICK_SLOP, PointerState } from "../src/pointer.ts";
import { gestures } from "../preview/gestures.ts";

const WIDE = 16 / 9;

function pointer(...lines: [string, number | null, number | null, string | null, number?][]): PointerState {
  const p = new PointerState(THREE);
  for (const [kind, x, y, button, dy] of lines) p.take(kind, x, y, button, 0, dy ?? 0);
  p.step(WIDE);
  return p;
}

Deno.test("a press and its release inside one frame are both seen, and make a click", () => {
  const p = pointer(["move", 0.5, 0.5, null], ["down", 0.5, 0.5, "left"], ["up", 0.5, 0.5, "left"]);
  assertEquals([p.pressed(), p.released(), p.clicked(), p.down, p.over], [true, true, true, false, true]);
  assertEquals(p.events.map((e) => e.kind), ["move", "down", "up"]);
});

Deno.test("a held button that moves past the slop is a drag, and its release no click", () => {
  const p = new PointerState(THREE);
  p.take("down", 0.5, 0.5, "middle");
  p.step(WIDE);
  assertEquals([p.buttons.middle, p.dragging("middle"), p.down], [true, false, false]);

  p.take("move", 0.5 + CLICK_SLOP / 2, 0.5, null);
  p.step(WIDE);
  assert(!p.dragging("middle"), "inside the slop it's still a click");

  p.take("move", 0.6, 0.55, null);
  p.step(WIDE);
  assert(p.dragging("middle"), "past it, a drag");
  assertNear(p.moved.x, 0.6 - 0.5 - CLICK_SLOP / 2, 1e-9);
  assertNear(p.moved.y, 0.05, 1e-9);

  p.take("up", 0.6, 0.55, "middle");
  p.step(WIDE);
  assertEquals([p.released("middle"), p.clicked("middle"), p.dragging("middle")], [true, false, false]);
});

Deno.test("the slop is a distance on the picture, so a wide picture's x counts for more", () => {
  const p = new PointerState(THREE);
  p.take("down", 0.5, 0.5, "left");
  p.take("move", 0.5 + CLICK_SLOP * 0.7, 0.5, null);
  p.step(2.0);
  assert(p.dragging(), "0.7 of the slop across, at 2:1, is past it");
});

Deno.test("a leave lets go of every button, and none of them was a click", () => {
  const p = new PointerState(THREE);
  p.take("down", 0.4, 0.4, "left");
  p.take("down", 0.4, 0.4, "middle");
  p.step(WIDE);
  p.take("leave", null, null, null);
  p.step(WIDE);
  assertEquals([p.over, p.down, p.buttons.middle], [false, false, false]);
  assertEquals([p.released(), p.released("middle"), p.clicked(), p.clicked("middle")], [
    true,
    true,
    false,
    false,
  ]);
  assertEquals([p.x, p.y], [0.4, 0.4]);
});

Deno.test("an up with no down before it is a press that started elsewhere", () => {
  const p = pointer(["up", 0.5, 0.5, "left"]);
  assertEquals([p.released(), p.clicked()], [false, false]);
});

Deno.test("scroll sums the lines since the last frame, and the next frame starts again", () => {
  const p = pointer(["scroll", 0.5, 0.5, null, 1], ["scroll", 0.5, 0.5, null, 2]);
  assertEquals(p.scroll.y, 3);
  p.step(WIDE);
  assertEquals([p.scroll.y, p.events.length, p.pressed()], [0, 0, false]);
});

Deno.test("the point maps to normalised device coordinates, y up", () => {
  const p = pointer(["move", 0.75, 0.25, null]);
  const ndc = p.ndc();
  assertEquals([ndc.x, ndc.y], [0.5, 0.5]);
  assertEquals(pointer(["move", 0, 1, null]).ndc().toArray(), [-1, -1]);
});

Deno.test("the raycaster goes from the camera through the point", () => {
  const camera = new THREE.PerspectiveCamera(40, WIDE, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateProjectionMatrix();

  const middle = pointer(["move", 0.5, 0.5, null]).raycaster(camera).ray;
  assertNear(middle.direction.z, -1, 1e-6);

  // Right of middle aims right, below it aims down.
  const off = pointer(["move", 0.9, 0.8, null]).raycaster(camera).ray;
  assert(off.direction.x > 0.1 && off.direction.y < -0.05, `${off.direction.toArray()}`);
});

Deno.test("the raycaster turns with an orbit, as the camera is drawn", () => {
  const camera = new THREE.PerspectiveCamera(40, WIDE, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateProjectionMatrix();
  const orbit = new Orbit(camera, { yaw: 1 });
  orbit.yaw = 0.5;

  const ray = pointer(["move", 0.5, 0.5, null]).raycaster(camera).ray;
  assert(ray.origin.x < -1, `the ray starts where the orbit took the camera: ${ray.origin.toArray()}`);
  assertEquals(camera.position.toArray(), [0, 0, 10], "and the camera is put back");
});

Deno.test("a middle drag turns an orbit within its limits, and letting go eases it back", () => {
  const camera = new THREE.PerspectiveCamera(40, WIDE, 0.1, 100);
  camera.position.set(0, 0, 10);
  const orbit = new Orbit(camera, { yaw: 0.4, pitch: 0.2, settle: 1 });
  const p = new PointerState(THREE);
  const rox = { pointer: p, width: 1280, height: 720 };

  p.take("down", 0.2, 0.5, "middle");
  for (let i = 1; i <= 60; i++) {
    p.take("move", 0.2 + i * 0.02, 0.5 + i * 0.01, null);
    p.step(WIDE);
    orbit.update(rox, 1 / 60);
  }
  assert(orbit.busy, "busy while it drags");
  assertNear(orbit.yaw, 0.4, 0.01);
  assertNear(orbit.pitch, 0.2, 0.01);

  p.take("up", 1.4, 1.1, "middle");
  for (let i = 0; i < 180; i++) {
    p.step(WIDE);
    orbit.update(rox, 1 / 60);
  }
  assert(!orbit.busy && Math.abs(orbit.yaw) < 0.02, `eased back to ${orbit.yaw}`);
});

Deno.test("a left drag leaves an orbit alone, and scroll zooms it within limits", () => {
  const camera = new THREE.PerspectiveCamera(40, WIDE, 0.1, 100);
  camera.position.set(0, 0, 10);
  const orbit = new Orbit(camera, { zoom: [0.8, 1.2] });
  const p = new PointerState(THREE);
  const rox = { pointer: p, width: 1280, height: 720 };

  p.take("down", 0.2, 0.5, "left");
  p.take("move", 0.8, 0.5, null);
  p.step(WIDE);
  orbit.update(rox, 1 / 60);
  assertEquals(orbit.busy, false);

  for (let i = 0; i < 60; i++) {
    p.take("scroll", 0.5, 0.5, null, 0, 3);
    p.step(WIDE);
    orbit.update(rox, 1 / 60);
  }
  assertNear(orbit.zoom, 0.8, 0.01);

  orbit.apply();
  assertNear(camera.position.z, 8, 0.1);
  orbit.restore();
  assertEquals(camera.position.z, 10);
});

Deno.test("the preview's gestures turn into rox's lines, in time order", () => {
  const read = gestures("drag@1=0.2,0.5,0.8,0.5,0.5,middle;click@0.5=0.3,0.3;scroll@2=0.5,0.5,-2;leave@3");
  assert(typeof read !== "string", String(read));
  assertEquals(read.map((g) => g.kind).slice(0, 4), ["move", "down", "up", "move"]);
  const drag = read.filter((g) => g.at >= 1 && g.at < 2);
  assertEquals([drag[1].kind, drag[1].button, drag.at(-1)!.kind, drag.at(-1)!.x], [
    "down",
    "middle",
    "up",
    0.8,
  ]);
  assertEquals(read.find((g) => g.kind === "scroll")!.dy, -2);
  assertEquals(read.at(-1)!.kind, "leave");

  assertEquals(typeof gestures("0.5,0.5@2;0.5,0.5@5!"), "object", "the first forms still read");
  assert(typeof gestures("poke@1=0,0") === "string", "an unknown gesture says why");
});
