# rox-three

rox-three is a host for writing renderers for [rox](https://github.com/zealsprince/rox), the desktop music player, in Three.js. A visual is one TypeScript module that animates a scene from the music, the theme and the playing track's cover. The host draws it under Deno and hands each frame to rox. Three example visuals come with it.

<p>
  <img src="visuals/previews/field-cover.webp" alt="Field" width="32%">
  <img src="visuals/previews/bubbles.webp" alt="Bubbles" width="32%">
  <img src="visuals/previews/hello-light.webp" alt="Hello" width="32%">
</p>

## Requirements

- [Deno](https://deno.com) 2.8 or later, on rox's PATH or in a folder listed under Program Folders on rox's Renderers settings page.
- A graphics driver: Vulkan on Linux, Metal on macOS, Direct3D 12 on Windows. On NixOS the Vulkan loader has to come from the environment rox starts in, such as this repo's dev shell.
- ffmpeg and Python 3, for the preview tools.

`nix develop` gives you all of them.

## Installing into rox

1. Get a `.roxr` from a release, or build one.
2. In rox, open Settings > Renderers, press Install and pick the file, or drop it on rox's window.
3. Add a Renderer panel, press Pick a Renderer and pick the visual, then Switch On. On a canvas, in design mode, right-click the stage and pick Add Render Target.

If rox's log (F12) says "deno: not found", add the folder `dirname $(command -v deno)` prints to Program Folders.

## Building

```sh
deno task package field
```

That writes `dist/zealsprince-three-field.roxr`. The other examples are `hello` and `bubbles`.

```sh
deno task check
deno task test
```

## Writing a renderer

Save this as `visuals/pulse.ts`, watch it with `deno task dev` at http://127.0.0.1:8173, and package it with `deno task package pulse`:

```ts
import type { Manifest, Visual } from "../src/visual.ts";

export const manifest: Manifest = { label: "Pulse", description: "A sphere that swells with the bass." };

const pulse: Visual = (three, rox) => {
  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(40, rox.width / rox.height, 0.1, 100);
  camera.position.z = 5;

  const material = new three.MeshStandardMaterial();
  const ball = new three.Mesh(new three.SphereGeometry(1, 64, 32), material);
  scene.add(ball, new three.DirectionalLight(0xffffff, 3));

  return {
    scene,
    camera,
    update() {
      scene.background = rox.palette.ground;
      material.color.copy(rox.palette.accent);
      ball.scale.setScalar(1 + rox.bass * 0.4);
    },
  };
};

export default pulse;
```

The API is in [docs/reference.md](docs/reference.md), and the preview, packaging and vendoring tools are in [docs/tools.md](docs/tools.md).

## Releases

A release is a tag of `v` and the `version` in `deno.json`:

```sh
git tag v1.0.0
git push origin v1.0.0
```

The release workflow refuses a tag that doesn't match, runs the tests, and attaches the three example packages and `SHA256SUMS` to the release.

## Licence

MIT or Apache-2.0, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.
