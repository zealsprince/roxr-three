// A lit knot that swells with the bass, flashes on the beat and wears the
// theme's colours. The smallest useful visual: start from this one. It sits
// on the colour around it, leans toward the pointer, spins on a click, and
// lets a middle or right drag turn the view.

import type { Manifest, Visual } from "../src/visual.ts";
import { Orbit } from "../src/orbit.ts";

export const manifest: Manifest = {
  label: "Three Hello",
  description: "A lit knot that swells with the bass and flashes on the beat, in the theme's colours.",
  previews: [
    {
      file: "previews/hello-dark.webp",
      caption: "The knot in rox's dark theme",
      theme: "dark",
      shot: { at: 9.2, palette: "dark" },
    },
    {
      file: "previews/hello-light.webp",
      caption: "The same knot on the light theme",
      theme: "light",
      shot: { at: 9.2, palette: "light" },
    },
  ],
};

const hello: Visual = (three, rox) => {
  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(40, rox.width / rox.height, 0.1, 100);
  camera.position.set(0, 0, 7);

  const material = new three.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2 });
  const knot = new three.Mesh(new three.TorusKnotGeometry(1, 0.32, 300, 48), material);
  scene.add(knot);

  // A key light from above, and a rim from behind in the highlight colour.
  const key = new three.DirectionalLight(0xffffff, 2.5);
  key.position.set(3, 4, 5);
  const rim = new three.DirectionalLight(0xffffff, 4);
  rim.position.set(-4, -2, -3);
  scene.add(key, rim, new three.AmbientLight(0xffffff, 0.25));

  const bloom = { strength: 0.4, radius: 0.5, threshold: 0.8 };
  const lean = { x: 0, y: 0 };
  let spin = 0;
  let kick = 0;

  return {
    scene,
    camera,
    bloom,
    toneMapping: three.ACESFilmicToneMapping,
    // Off unless a visual makes one: the host can't know where a camera
    // may turn before it shows a scene's edges.
    orbit: new Orbit(camera, { yaw: 0.8, pitch: 0.4 }),
    update(dt) {
      const { palette, pointer } = rox;

      // The ground is what the picture sits on, so the panel blends into the window.
      scene.background = palette.ground;
      material.color.copy(palette.accent);
      rim.color.copy(palette.highlight);

      // The emissive flash is the beat, and bloom spreads it.
      material.emissive.copy(palette.highlight).multiplyScalar(rox.beat * 0.8);
      bloom.strength = 0.25 + rox.beat * 0.7;

      // It looks toward the pointer while it's over the picture, and a
      // left click throws it into a quick spin that winds down.
      const toward = pointer.over ? pointer.ndc() : { x: 0, y: 0 };
      lean.x += (toward.x - lean.x) * Math.min(dt * 3, 1);
      lean.y += (toward.y - lean.y) * Math.min(dt * 3, 1);
      if (pointer.clicked()) kick = 6;
      kick *= Math.exp(-dt * 2);

      spin += dt * (0.3 + rox.level + kick);
      knot.rotation.set(spin * 0.7 - lean.y * 0.4, spin + lean.x * 0.5, 0);
      knot.scale.setScalar(1 + rox.bass * 0.25);
    },
  };
};

export default hello;
