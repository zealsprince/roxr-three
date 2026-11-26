// Glass bubbles in a row, each listening to its own slice of the spectrum,
// over a sky with a soft glow that is the spectrum's shape. It shows the two
// ways to read `rox.spectrum`: the bubbles take `rox.spectrum.log` on the
// CPU, and the sky samples `rox.spectrum.texture` in its shader. The glass is
// three's physical material reflecting an environment made in code.

import type { Manifest, Visual } from "../src/visual.ts";

export const manifest: Manifest = {
  label: "Three Bubbles",
  description: "A row of glass bubbles, each swelling with its own slice of the spectrum.",
  spectrum: true,
};

const COUNT = 16;

const bubbles: Visual = (three, rox) => {
  const { TSL } = three;

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(40, rox.width / rox.height, 0.1, 100);
  camera.position.set(0, 0, 12);

  // ── The sky: a gradient, and the spectrum as a glow along the bottom ──

  // A spectrum that's all zeros until rox lends one, so the shader always
  // has a texture to sample. Under rox with the grant, rox.spectrum is there
  // from the first frame.
  const spectrum = TSL.texture(rox.spectrum?.texture ?? new three.DataTexture(new Uint8Array(4), 2, 2));
  const tint = TSL.uniform(new three.Color());

  scene.backgroundNode = TSL.Fn(() => {
    const uv = TSL.screenUV;
    const up = TSL.float(1).sub(uv.y);
    const sky = TSL.mix(TSL.vec3(0.02, 0.18, 0.4), TSL.vec3(0.0, 0.03, 0.12), up).toVar();

    // The log row is v = 0.25 across the whole width, 20 Hz to 20 kHz. The
    // glow rises from the bottom as high as each frequency is loud.
    const level = spectrum.sample(TSL.vec2(uv.x.mul(0.8).add(0.1), 0.25)).r;
    const glow = TSL.exp(up.sub(level.mul(0.5)).max(0).mul(-8)).mul(level);
    return sky.add(tint.mul(glow).mul(0.6));
  })();

  // ── What the glass reflects: a bright sky with a sun, as an equirectangular map ──

  const [w, h] = [128, 64];
  const env = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const up = 1 - (y / (h - 1)) * 2;
    for (let x = 0; x < w; x++) {
      const along = (x / w) * Math.PI * 2;
      const sky = Math.max(up, 0) * 0.6 + 0.3;
      const sun = Math.exp(-((along - 2.2) ** 2 + (up - 0.5) ** 2 * 4) * 40) * 30;
      env.set([sky * 0.7 + sun, sky * 0.9 + sun, sky + sun, 1], (y * w + x) * 4);
    }
  }
  const environment = new three.DataTexture(env, w, h, three.RGBAFormat, three.FloatType);
  environment.mapping = three.EquirectangularReflectionMapping;
  environment.needsUpdate = true;
  scene.environment = environment;

  // ── The bubbles ──

  const material = new three.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.04,
    transmission: 1,
    thickness: 0.1,
    ior: 1.2,
    iridescence: 1,
    iridescenceIOR: 1.3,
  });
  const mesh = new three.InstancedMesh(new three.SphereGeometry(1, 48, 24), material, COUNT);
  scene.add(mesh);

  const matrix = new three.Matrix4();
  const quaternion = new three.Quaternion();
  const position = new three.Vector3();
  const scale = new three.Vector3();
  const sizes = new Float32Array(COUNT);

  return {
    scene,
    camera,
    bloom: { strength: 0.4, radius: 0.5, threshold: 0.9 },
    toneMapping: three.ACESFilmicToneMapping,
    update(dt) {
      tint.value.copy(rox.palette.accent);
      const log = rox.spectrum?.log;
      // The row fills most of what the camera sees across at its depth.
      const span = 2 * Math.tan(((camera.fov / 2) * Math.PI) / 180) * camera.position.z * camera.aspect *
        0.85;

      for (let i = 0; i < COUNT; i++) {
        // Bubble i listens to its share of the log row from 40 Hz to 10 kHz,
        // the bass on the left. Without a spectrum it follows the bands.
        const bin = Math.round(13 + (i / (COUNT - 1)) * 92);
        const heard = log !== undefined
          ? log[bin]
          : [rox.bass, rox.mid, rox.high][Math.floor((i * 3) / COUNT)];
        sizes[i] += (0.35 + heard * 0.6 - sizes[i]) * Math.min(dt * 8, 1);

        const bob = Math.sin(rox.elapsed * 0.8 + i * 0.7) * 0.3;
        position.set((i / (COUNT - 1) - 0.5) * span, bob, 0);
        scale.setScalar(sizes[i]);
        mesh.setMatrixAt(i, matrix.compose(position, quaternion, scale));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
};

export default bubbles;
