import { Orbit } from "../src/orbit.ts";
import type { Manifest, SettingsOf, Visual } from "../src/visual.ts";

export const manifest = {
  label: "Three Bubbles",
  description: "A row of glass bubbles, each swelling with its own slice of the spectrum.",
  spectrum: true,
  settings: [
    { key: "count", type: "number", title: "Bubbles", min: 4, max: 32, step: 1, default: 16 },
    {
      key: "glass",
      type: "enum",
      title: "Glass",
      choices: [
        { value: "iridescent", label: "Iridescent" },
        { value: "clear", label: "Clear" },
        { value: "frosted", label: "Frosted" },
      ],
    },
  ],
  previews: [
    {
      file: "previews/bubbles.webp",
      caption: "Sixteen bubbles, each swelling with its slice of the spectrum",
      theme: "dark",
      shot: { at: 9.4 },
    },
  ],
} as const satisfies Manifest;

const MAX = 32;

/** Clear keeps a trace of iridescence: at 0 three drops it from the material, and easing back rebuilds the shader. */
const GLASS = {
  iridescent: { roughness: 0.04, iridescence: 1 },
  clear: { roughness: 0.02, iridescence: 0.02 },
  frosted: { roughness: 0.45, iridescence: 0.3 },
} as const;

const bubbles: Visual<SettingsOf<typeof manifest>> = (three, rox) => {
  const { TSL } = three;

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(40, rox.width / rox.height, 0.1, 100);
  camera.position.set(0, 0, 12);

  // ── The sky: a gradient, and the spectrum as a glow along the bottom ──

  const spectrum = TSL.texture(rox.spectrum?.texture ?? new three.DataTexture(new Uint8Array(4), 2, 2));
  const tint = TSL.uniform(new three.Color());

  scene.backgroundNode = TSL.Fn(() => {
    const uv = TSL.screenUV;
    const up = TSL.float(1).sub(uv.y);
    const sky = TSL.mix(TSL.vec3(0.02, 0.18, 0.4), TSL.vec3(0.0, 0.03, 0.12), up).toVar();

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
  const mesh = new three.InstancedMesh(new three.SphereGeometry(1, 48, 24), material, MAX);
  scene.add(mesh);

  const matrix = new three.Matrix4();
  const quaternion = new three.Quaternion();
  const position = new three.Vector3();
  const scale = new three.Vector3();
  const sizes = new Float32Array(MAX);
  const near = new Float32Array(MAX);
  let spread: number = rox.settings.count;

  return {
    scene,
    camera,
    bloom: { strength: 0.4, radius: 0.5, threshold: 0.9 },
    toneMapping: three.ACESFilmicToneMapping,
    orbit: new Orbit(camera, { yaw: 0.5, pitch: 0.25 }),
    update(dt) {
      tint.value.copy(rox.palette.accent);

      const count = rox.settings.count;
      const glass = GLASS[rox.settings.glass];
      const ease = Math.min(dt * 3, 1);
      material.roughness += (glass.roughness - material.roughness) * ease;
      material.iridescence += (glass.iridescence - material.iridescence) * ease;
      spread += (count - spread) * ease;

      const drawn = Math.min(Math.max(count, Math.ceil(spread - 0.05)), MAX);
      mesh.count = drawn;

      const log = rox.spectrum?.log;

      const ray = rox.pointer.over ? rox.pointer.raycaster(camera).ray : null;

      const span = 2 * Math.tan(((camera.fov / 2) * Math.PI) / 180) * camera.position.z * camera.aspect *
        0.85;

      for (let i = 0; i < drawn; i++) {
        const across = Math.min(i / Math.max(spread - 1, 1), 1);
        const bin = Math.round(13 + across * 92);
        const heard = log !== undefined
          ? log[bin]
          : [rox.bass, rox.mid, rox.high][Math.min(Math.floor(across * 3), 2)];

        const room = 16 / Math.max(spread, 4);
        const scaleBy = Math.min(Math.sqrt(room), 1.6);
        const bob = Math.sin(rox.elapsed * 0.8 + i * 0.7) * 0.3;
        position.set((across - 0.5) * span, bob, 0);

        const under = ray !== null && ray.distanceToPoint(position) < sizes[i] ? 1 : 0;
        near[i] += (under - near[i]) * Math.min(dt * 6, 1);
        const size = i < count ? (0.35 + heard * 0.6) * scaleBy * (1 + near[i] * 0.25) : 0;
        sizes[i] += (size - sizes[i]) * Math.min(dt * 8, 1);
        scale.setScalar(sizes[i]);
        mesh.setMatrixAt(i, matrix.compose(position, quaternion, scale));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
};

export default bubbles;
