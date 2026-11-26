// A lit knot that swells with the bass, flashes on the beat and wears the
// theme's colours. The smallest useful visual: start from this one.

import type { Manifest, Visual } from "../src/visual.ts";

export const manifest: Manifest = {
  label: "Three Hello",
  description: "A lit knot that swells with the bass and flashes on the beat, in the theme's colours.",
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
  let spin = 0;

  return {
    scene,
    camera,
    bloom,
    toneMapping: three.ACESFilmicToneMapping,
    update(dt) {
      const { palette } = rox;
      scene.background = palette.stage ?? palette.background;
      material.color.copy(palette.accent);
      rim.color.copy(palette.highlight);

      // The emissive flash is the beat, and bloom spreads it.
      material.emissive.copy(palette.highlight).multiplyScalar(rox.beat * 0.8);
      bloom.strength = 0.25 + rox.beat * 0.7;

      spin += dt * (0.3 + rox.level);
      knot.rotation.set(spin * 0.7, spin, 0);
      knot.scale.setScalar(1 + rox.bass * 0.25);
    },
  };
};

export default hello;
