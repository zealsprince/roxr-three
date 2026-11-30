import { Orbit } from "../src/orbit.ts";
import type { Manifest, SettingsOf, Visual } from "../src/visual.ts";

export const manifest = {
  label: "Three Field",
  description: "The music's spectrum as a landscape of 40,000 columns, coloured from the cover.",
  cover: true,
  spectrum: true,
  settings: [
    {
      key: "colours",
      type: "enum",
      title: "Colours",
      choices: [
        { value: "cover", label: "From the Cover" },
        { value: "theme", label: "From the Theme" },
      ],
      default: "cover",
    },
    { key: "height", type: "number", title: "Height", min: 0.5, max: 2, step: 0.1, default: 1 },
  ],
  previews: [
    {
      file: "previews/field-cover.webp",
      caption: "The spectrum as a field, coloured from a sunset cover",
      theme: "dark",
      shot: { at: 10.3, palette: "dark", cover: "sunset" },
    },
    {
      file: "previews/field-light.webp",
      caption: "In the theme's colours on a light theme",
      theme: "light",
      shot: { at: 10.3, palette: "light", settings: { colours: "theme" } },
    },
  ],
} as const satisfies Manifest;

type Settings = SettingsOf<typeof manifest>;

const SIDE = 200;
const RINGS = 6;
const SPACING = 0.1;
const LOW_HZ = 30;
const HIGH_HZ = 16000;

const field: Visual<Settings> = (three, rox) => {
  const { TSL } = three;

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(38, rox.width / rox.height, 0.1, 200);

  // ── The history: one row per frame, written into a ring ──

  const history = new Uint8Array(SIDE * SIDE);
  const historyTexture = new three.DataTexture(history, SIDE, SIDE, three.RedFormat, three.UnsignedByteType);

  historyTexture.magFilter = three.NearestFilter;
  historyTexture.minFilter = three.NearestFilter;
  historyTexture.needsUpdate = true;
  let head = 0;

  const columns = Array.from({ length: SIDE }, (_, x) => {
    const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** (x / (SIDE - 1));
    return { bin: (128 * Math.log(hz / 20)) / Math.log(1000) - 0.5, lift: 0.056 * Math.log2(hz / 1000) };
  });

  const writeRow = () => {
    head = (head + 1) % SIDE;
    const row = history.subarray(head * SIDE, (head + 1) * SIDE);
    const log = rox.spectrum?.log;

    columns.forEach(({ bin, lift }, x) => {
      let value: number;
      if (log !== undefined) {
        const lo = Math.max(Math.floor(bin), 0);
        const t = bin - lo;
        value = log[lo] + (log[Math.min(lo + 1, 127)] - log[lo]) * t + lift;
      } else {
        const at = x / (SIDE - 1);
        const hump = (centre: number, v: number) => v * Math.exp(-(((at - centre) / 0.12) ** 2));
        value = hump(0.12, rox.bass) + hump(0.5, rox.mid) + hump(0.8, rox.high);
      }
      row[x] = Math.round(Math.min(Math.max(value, 0), 1) * 255);
    });
    historyTexture.needsUpdate = true;
  };

  // ── The columns ──

  const headUniform = TSL.uniform(0);
  const time = TSL.uniform(0);

  const rings = Array.from({ length: RINGS }, () => ({
    reach: TSL.uniform(10),
    strength: TSL.uniform(0),
    centre: TSL.uniform(new three.Vector2()),
  }));
  const startRing = (x: number, z: number, strength: number) => {
    const faintest = rings.reduce((a, b) => (b.strength.value < a.strength.value ? b : a));

    faintest.reach.value = 0;
    faintest.strength.value = strength;
    faintest.centre.value.set(x, z);
  };
  const low = TSL.uniform(new three.Vector3());
  const top = TSL.uniform(new three.Vector3());

  const blank = new three.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  const coverNode = TSL.texture(blank);
  const useCover = TSL.uniform(0);
  const tall = TSL.uniform(1);

  const i = TSL.float(TSL.instanceIndex);
  const cell = TSL.vec2(i.mod(SIDE), i.div(SIDE).floor());
  const uv = cell.add(0.5).div(SIDE);
  const ground = TSL.vec2(uv.x.sub(0.5), TSL.float(0.5).sub(uv.y)).mul(SIDE * SPACING);

  const row = headUniform.sub(cell.y).add(SIDE).mod(SIDE);
  const level = TSL.texture(historyTexture, TSL.vec2(uv.x, row.add(0.5).div(SIDE))).r;

  const age = uv.y;
  const shock = rings
    .map((r) => r.strength.mul(TSL.exp(ground.sub(r.centre).length().sub(r.reach).pow(2).mul(-3))))
    .reduce((sum, next) => sum.add(next));
  const idle = TSL.sin(ground.x.mul(0.9).add(time.mul(0.7))).mul(0.5).add(0.5).mul(0.06);
  const height = TSL.float(0.04).add(idle).add(level.mul(TSL.mix(3.2, 1.6, age)).mul(tall)).add(shock);

  const material = new three.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.1 });
  const local = TSL.positionLocal;
  material.positionNode = TSL.vec3(
    local.x.add(ground.x),
    local.y.add(0.5).mul(height),
    local.z.add(ground.y),
  );

  const fromCover = coverNode.sample(TSL.vec2(uv.x, TSL.float(1).sub(uv.y))).rgb;
  const fromPalette = TSL.mix(low, top, uv.x);
  const base = TSL.mix(fromPalette, fromCover, useCover);
  material.colorNode = TSL.mix(base, TSL.vec3(1, 1, 1), TSL.smoothstep(0.6, 3, height).mul(0.5));
  material.emissiveNode = base.mul(level.mul(TSL.float(1).sub(age)).mul(0.5).add(shock.mul(0.8)));

  const column = new three.BoxGeometry(SPACING * 0.82, 1, SPACING * 0.82);
  const mesh = new three.InstancedMesh(column, material, SIDE * SIDE);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const key = new three.DirectionalLight(0xffffff, 2.2);
  key.position.set(-6, 10, 8);
  scene.add(key, new three.HemisphereLight(0xffffff, 0x202030, 0.9));

  const fog = new three.Fog(0x000000, 14, 30);
  scene.fog = fog;

  const bloom = { strength: 0.35, radius: 0.4, threshold: 0.85 };
  let sway = 0;
  let coverShown = 0;

  const floor = new three.Plane(new three.Vector3(0, 1, 0), 0);
  const hit = new three.Vector3();

  return {
    scene,
    camera,
    bloom,
    toneMapping: three.ACESFilmicToneMapping,
    orbit: new Orbit(camera, { target: [0, 0, -2], yaw: 0.7, pitch: 0.2, zoom: [0.7, 1.2] }),
    update(dt) {
      const { palette, pointer } = rox;
      scene.background = palette.ground;
      low.value.set(palette.accent.r, palette.accent.g, palette.accent.b);
      top.value.set(palette.highlight.r, palette.highlight.g, palette.highlight.b);
      fog.color.copy(palette.ground);

      const { colours, height } = rox.settings;
      const ease = Math.min(dt * 3, 1);
      if (rox.cover !== null && coverNode.value !== rox.cover) coverNode.value = rox.cover;
      coverShown += ((rox.cover !== null && colours === "cover" ? 1 : 0) - coverShown) * ease;
      useCover.value = coverShown;
      tall.value += (height - tall.value) * ease;

      writeRow();
      headUniform.value = head;
      time.value = rox.elapsed;

      if (rox.hit) startRing(0, 0, 0.3 + rox.beat * 0.6);
      if (pointer.clicked() && pointer.raycaster(camera).ray.intersectPlane(floor, hit) !== null) {
        startRing(hit.x, hit.z, 0.8);
      }
      for (const r of rings) {
        r.reach.value += dt * 9;
        r.strength.value *= Math.exp(-dt * 1.8);
      }

      const lean = pointer.over ? (pointer.x - 0.5) * 0.8 : Math.sin(rox.elapsed * 0.1) * 0.15;
      sway += (lean - sway) * Math.min(dt * 2, 1);
      camera.position.set(Math.sin(sway) * 17, 10, Math.cos(sway) * 17);
      camera.lookAt(0, 0, -2);
    },
  };
};

export default field;
