# rox-three

rox-three lets you write a visual for [rox](https://github.com/zealsprince/rox), a desktop music player, in Three.js. You write one module that builds a scene and animates it from a `rox` object holding the music's bass, mids, highs, beat and spectrum, the theme's colours and the playing track's cover. The host draws it with three's WebGPU renderer under Deno, with no browser, and hands each frame to rox as a renderer, in a Renderer panel or a render target on a canvas.

## Requirements

- [Deno](https://deno.com) 2.8 or later. rox starts each visual through it, looking for `deno` on its own PATH and in the folders listed under Program Folders on its Renderers settings page.
- A GPU with a Vulkan driver on Linux. Deno's WebGPU finds the Vulkan loader (`libvulkan.so.1`) on the system's library path. NixOS keeps it off every default path, so there it has to come from the environment rox was started in, such as rox's or this repo's dev shell.
- ffmpeg on PATH, for the headless preview's audio and clips. Python 3, for running a visual against rox's stand-in host.

With Nix, `nix develop` (or direnv, through `.envrc`) gives you all of them.

## Writing a visual

A visual is one TypeScript file in `visuals/`. Its default export takes `three` and `rox`, builds a scene once, and returns it with an `update` the host calls before every frame:

```ts
import type { Manifest, Visual } from "../src/visual.ts";

export const manifest: Manifest = {
  label: "Pulse",
  description: "A sphere that swells with the bass.",
};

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
    update(dt) {
      scene.background = rox.palette.background;
      material.color.copy(rox.palette.accent);
      ball.scale.setScalar(1 + rox.bass * 0.4);
      ball.rotation.y += dt * (0.2 + rox.level);
    },
  };
};

export default pulse;
```

`three` is the `three/webgpu` module, so every class is there, and `three.TSL` has the shading language for node materials. Take everything from it and import only types: the host, the headless preview and the browser page each hand a visual the three they run on, and a second copy imported by the visual would be a different three.

Three visuals come with the repo. `visuals/hello.ts` is the smallest working one: it sits on the window's ground, looks toward the pointer and spins on a click. `visuals/field.ts` draws the spectrum as a landscape of 40,000 columns moved on the GPU with TSL, keeping a history texture it writes a row of every frame, and a click sends a ring out from the point under the pointer, found by casting the pointer's ray at the field's plane. `visuals/bubbles.ts` reads the spectrum both ways a visual can: its glass bubbles each take a slice of `rox.spectrum.log` on the CPU, and its sky samples `rox.spectrum.texture` in a shader; the bubble under the pointer swells. Each lets a middle or right drag turn its view.

The host owns the renderer, the picture's size and getting each frame to rox. A visual returns:

| Field                     |                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `scene`, `camera`         | What's drawn. A perspective camera's aspect is set to the picture's for you, and an orthographic one widens or narrows to it.         |
| `update(dt)`              | Called before each frame with the seconds since the last. Optional.                                                                   |
| `resize(rox)`             | Called after the picture changes size, before the next `update`. Optional: see Resizing.                                              |
| `settings(rox, changed)`  | Called before the next `update` when the user changed settings, with the keys that changed. Optional: see Settings.                   |
| `orbit`                   | An `Orbit` for middle or right drag to turn the camera and scroll to move it. Optional: see The orbit.                                |
| `bloom`                   | `{ strength, radius, threshold }`, three's bloom on bright pixels. Read every frame, so `update` can pulse it. Leave it out for none. |
| `toneMapping`, `exposure` | three's tone mapping, `three.ACESFilmicToneMapping` and the like. None when left out.                                                 |

The function can be `async` if building the scene needs to wait on something.

### The manifest

`manifest` says what the visual's package asks rox for. rox shows each ask on the card the user switches the renderer on with, and sends nothing a manifest doesn't ask for.

| Field         |                                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`       | The name rox lists it under.                                                                                                                                            |
| `description` | A sentence for the card.                                                                                                                                                |
| `cover`       | `true` for `rox.cover`.                                                                                                                                                 |
| `spectrum`    | `true` for `rox.spectrum`.                                                                                                                                              |
| `rests`       | `true` to suggest that a new render target pause the visual while the music is paused or stopped. It only sets where the target's setting starts, and the user owns it. |
| `resizes`     | `false` for a visual that can't draw at a new size. Left out, it follows its render target's size.                                                                      |
| `settings`    | What a render target lets the user set for the visual. See Settings.                                                                                                    |
| `previews`    | Up to six pictures of the visual for rox's Renderers row, its enable card and its viewer. See Previews.                                                                 |

Every package also gets the theme's palette and asks rox for five signals: three bands, a level, and a beat on the low band.

### The `rox` object

It's updated in place before every `update`, so a visual can hold on to it.

| Field                    | Type                  |                                                                                                                                                                                                                                                                    |
| ------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bass`, `mid`, `high`    | 0 to 1                | 30 to 120 Hz, 250 Hz to 2 kHz and 2 to 8 kHz: from the spectrum when rox lends it, each the mean of the band's bins, or from the pool's bands. Each is spread over its own recent range, so a loud master still swings, then eased: quick to rise, slower to fall. |
| `level`                  | 0 to 1                | The whole spectrum's loudness, spread and eased the same way. From the spectrum, or the pool's level signal, or with neither the loudest band.                                                                                                                     |
| `beat`                   | 0 to 1                | A pulse: it jumps on a hit and falls back over a few frames. It's the highest beat, onset or trigger from the pool since the last frame, together with a beat detector of the host's own on the low end, which reads the spectrum when rox lends it.               |
| `hit`                    | boolean               | True on the one frame a hit lands, for starting something.                                                                                                                                                                                                         |
| `spectrum`               | object or null        | The music's spectrum, below. Null when rox lent none.                                                                                                                                                                                                              |
| `signals`                | array                 | Every signal in the user's pool, raw: `name`, `kind`, `low` and `high` in Hz, `value`, and `peak`, the highest since the last frame.                                                                                                                               |
| `signal(nameOrIndex)`    | 0 to 1                | One pool signal's newest value, 0 when there's none.                                                                                                                                                                                                               |
| `time`                   | seconds               | The playing position, as rox last sent it.                                                                                                                                                                                                                         |
| `playing`                | boolean               | Whether music is playing, as rox says on each signals line. An older rox doesn't say, and then it's whether the position is moving.                                                                                                                                |
| `phase`                  | seconds               | Seconds of music played, or the pool's running total when it has one. A clock that only moves with the music.                                                                                                                                                      |
| `palette`                | object                | The theme's colours as three `Color`s, eased: see The ground.                                                                                                                                                                                                      |
| `cover`                  | `DataTexture` or null | The playing track's cover, 256 by 256, upright for three's UVs. Its `version` goes up when it changes, and `cover.image.data` holds the pixels.                                                                                                                    |
| `pointer`                | object                | The pointer: see The pointer.                                                                                                                                                                                                                                      |
| `width`, `height`        | pixels                | The picture's size. It changes when rox resizes the target.                                                                                                                                                                                                        |
| `settings`               | object                | Every setting the manifest declares, with the value the user picked or its default. The same object all along.                                                                                                                                                     |
| `dt`, `frame`, `elapsed` |                       | Seconds since the last frame, frames drawn, and seconds since the visual started. `elapsed` keeps going with nothing playing.                                                                                                                                      |

With nothing playing, rox stops sending signals. A second later every band, the level and the beat settle to 0, so a visual should still move on `elapsed` and look right at rest.

The pool's bands are chosen by kind and frequency, never by name: the pool is the user's, and they can rename or remove anything. rox offers to add the five signals the package asks for when the pool lacks them.

### The ground

`rox.palette` holds the theme's colours as three `Color`s: `background`, `surface`, `text`, `muted`, `accent` and `highlight`; `stage`, `artPrimary` and `artSecondary` when rox sends them and null otherwise; `ground`; `dark`; and `darkness`.

`ground` is the colour the picture sits on: `stage` when rox names one, else `background`. Paint the scene's background with it, or fade the picture's edges into it, and the panel belongs to the window around it instead of sitting in it as a black box. rox names a stage for a Renderer panel at full Surface Opacity, a canvas's solid stage, and the window's floor behind a backdrop while song theming is off. Under song theming the theme follows the cover, so in a window tinted a deep navy or a wine the ground is that colour. A dark ground can still be far from black, and a light one far from white.

rox sends a theme's colours once, as they'll be when its own fade lands. The host eases every colour toward them over 0.35 s, rox's own pace, so a visual that reads `rox.palette.ground` every frame fades with the app. `darkness` eases from 0 for a light theme to 1 for a dark one in the same time, for a scene that turns with the theme; `dark` says where it's going. A look can set a slower fade of its own (Aero's takes 0.6 s), which rox doesn't tell a renderer, so the host keeps to the default.

### The pointer

`rox.pointer` is there from the first frame. rox sends the pointer only while it's over the picture and outside design mode, never to a backdrop, and a Renderer panel keeps the right button for its own menu, so a visual has to look right without it.

| Field               |                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `over`              | Whether the pointer is over the picture now.                                                                 |
| `x`, `y`            | Where it was last seen, 0 to 1 from the top left.                                                            |
| `buttons`           | `{ left, middle, right, back, forward }`, each true while held. `down` is `buttons.left`.                    |
| `moved`             | `{ x, y }`, how far it moved since the last frame, in the same units.                                        |
| `scroll`            | `{ x, y }`, the lines scrolled since the last frame. `y` above 0 is the wheel turned up, away from the user. |
| `events`            | Every line since the last frame, oldest first: `{ kind, x, y, button, dx, dy }`.                             |
| `pressed(button)`   | True on the frame a button went down. The left when no button is named, as for each of these.                |
| `released(button)`  | True on the frame it came up, or a leave let it go.                                                          |
| `clicked(button)`   | True on the frame it came up having moved less than 0.8% of the picture's height since it went down.         |
| `dragging(button)`  | True while it's held and has moved further than that.                                                        |
| `ndc()`             | The point in normalised device coordinates, -1 to 1 with y up.                                               |
| `raycaster(camera)` | A `Raycaster` through the point from `camera` as it's drawn this frame, the orbit's turn included.           |

A press and its release inside one frame still show as both. A leave lets go of every button, and none of them counts as a click. An up with no down before it, from a press that began elsewhere, is neither.

```ts
const floor = new three.Plane(new three.Vector3(0, 1, 0), 0);
const hit = new three.Vector3();

update(dt) {
  const { pointer } = rox;
  if (pointer.clicked() && pointer.raycaster(camera).ray.intersectPlane(floor, hit) !== null) {
    ripple.start(hit.x, hit.z);
  }
  if (pointer.dragging()) stir.push(pointer.moved.x, pointer.moved.y);
  glow.intensity += ((pointer.over ? 1 : 0) - glow.intensity) * Math.min(dt * 4, 1);
}
```

### The orbit

A visual that returns `orbit: new Orbit(camera, options)` lets the user turn its camera with a middle or right drag and move it in and out with scroll. Once a drag lets go, the view eases back to the visual's own. A middle or right click with no drag puts it back at once. It's an offset on whatever the visual does with its camera: the host turns the camera after `update`, draws, and puts it back, so a visual that moves its camera every frame keeps its own motion under the orbit.

```ts
import { Orbit } from "../src/orbit.ts";

return {
  scene,
  camera,
  orbit: new Orbit(camera, { target: [0, 0, -2], yaw: 0.7, pitch: 0.2, zoom: [0.7, 1.2] }),
};
```

| Option    |                                                                                                |
| --------- | ---------------------------------------------------------------------------------------------- |
| `target`  | The point it turns round. The origin when left out.                                            |
| `yaw`     | The most it turns either way round the vertical, in radians. 0.6.                              |
| `pitch`   | The most it tips up or down. 0.3.                                                              |
| `zoom`    | The nearest and farthest scroll takes it, as shares of the visual's own distance. 0.75 to 1.3. |
| `buttons` | The buttons that turn it. Middle and right.                                                    |
| `speed`   | Radians for a drag the picture's height. 2.5.                                                  |
| `settle`  | Seconds to ease back after a drag, or null to hold where it was left. 1.5.                     |
| `scroll`  | Whether scroll moves it in and out. True.                                                      |

It's off unless a visual makes one, since only the visual knows where its camera can turn before it shows a scene's edges or the back of something drawn flat. The three examples each make one. `orbit.yaw`, `orbit.pitch` and `orbit.zoom` are the view as drawn, for a visual whose background is drawn flat and should slide with the turn. `orbit.busy` is true while a drag turns it, and `orbit.enabled = false` hands every gesture back to the visual.

### Resizing

A render target follows its box: a Renderer panel's body, or a canvas item, at the screen's pixels times its Render Scale. When the box settles at another size rox tells the visual, and the host resizes the renderer, its render targets and the readback, sets the camera's aspect, updates `rox.width` and `rox.height`, then calls `resize(rox)` if the visual has one. A visual that sized nothing itself needs no hook. One that made a render target of its own at `rox.width` by `rox.height` resizes it there. The frame drawn just before the change still shows, so nothing flashes. Set `resizes: false` in the manifest only if the visual can't draw at a new size: rox then starts it at the box's size and fits the picture to the box from then on.

### Settings

`settings` in the manifest lists what the user can set on each render target, in rox's shape: `{ key, type, title }` with `type` one of `enum` (with `choices`, each `{ value, label }`), `bool` or `number` (with `min`, `max` and an optional `step`), and an optional `default` and `apply`. rox shows them as rows in the canvas inspector and the Renderer panel's settings, each target keeping its own values. `rox.settings` holds every key from the first frame, so a visual can just read `rox.settings.look` every frame. `settings(rox, changed)` is for work a change needs once. Ease toward a new value in `update` rather than jumping to it: the user is watching when they move one. `apply: "restart"` starts the visual again with the new value instead, for something it only reads at its start.

Pulse from above, with a size and a look the user sets:

```ts
export const manifest = {
  label: "Pulse",
  description: "A sphere that swells with the bass.",
  settings: [
    { key: "size", type: "number", title: "Size", min: 0.5, max: 2, step: 0.1, default: 1 },
    {
      key: "look",
      type: "enum",
      title: "Look",
      choices: [{ value: "matte", label: "Matte" }, { value: "shiny", label: "Shiny" }],
    },
  ],
} as const satisfies Manifest;

// In the visual, typed Visual<SettingsOf<typeof manifest>>, with the scene built as before:
let size = rox.settings.size;
return {
  scene,
  camera,
  update(dt) {
    size += (rox.settings.size - size) * Math.min(dt * 3, 1);
    ball.scale.setScalar(size * (1 + rox.bass * 0.4));
  },
  settings(rox, changed) {
    if (changed.includes("look")) material.roughness = rox.settings.look === "shiny" ? 0.1 : 0.9;
  },
};
```

`as const satisfies Manifest` keeps each key and choice as written, so `SettingsOf` types `rox.settings` from the declaration: comparing `look` with a value it doesn't offer is a type error. Import `SettingsOf` beside `Manifest` and `Visual`. Packaging holds the declaration to rox's rules (a key of lowercase letters, digits and underscores, plain titles of at most 48 characters, 1 to 32 choices, a range with min below max, a default the setting takes, at most 32 settings) and refuses a bad one with the reason rox would give, so it fails there and not on rox's Renderers page.

### The spectrum

`rox.spectrum` holds how loud each frequency is, read from rox's shared memory once a frame. Every value runs from 0 to 1 over rox's -66 to -12 dB window, and it's all zeros with nothing playing. rox writes each FFT as it is, so the host smooths both rows on its own clock, rising at about 21 a second and falling at about 6, the rates of a pool band at its default Response.

| Field     |                                                                                                                                                                                                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `log`     | `Float32Array(128)`, evenly spaced in pitch from 20 Hz to 20 kHz. Bin `i` starts at `20 * 1000 ** (i / 128)` Hz, so 100 Hz is bin 29 and 1 kHz bin 72.                                                                                                                       |
| `linear`  | `Float32Array(512)`, 21.533 Hz apart from 0 Hz, the layout ShaderToy-style audio shaders read.                                                                                                                                                                               |
| `texture` | Both rows as one `DataTexture`, 512 by 2, a byte a texel in the red channel, filtered linearly. The log row is the bottom row, stretched across the width: sample it at `v = 0.25`, with `u = (bin + 0.5) / 128` landing on a bin's centre. The linear row is at `v = 0.75`. |

A byte in the red channel is a format every WebGPU and WebGL 2 device can filter, which a float texture isn't, and it's a fifth of a decibel of rox's window, finer than a picture shows. In TSL:

```ts
const spectrum = TSL.texture(rox.spectrum.texture);
const loud = spectrum.sample(TSL.vec2(TSL.screenUV.x, 0.25)).r;
```

A peak in a wide bin reads noise louder than a narrow one does, so the top of the log row reads higher than its music sounds. Adding `0.056 * Math.log2(hz / 1000)` to a bin at `hz` makes pink noise flat, as `field` does.

## Previews

A visual's manifest can list up to six pictures of it, which rox shows on the package's Renderers row, on its enable card and in a viewer a click opens. Each names a file by a path from the visual's own file, with an optional `caption` and the `theme` it was taken in, `light` or `dark`, so rox shows one that suits its own theme. A `shot` says how `deno task shoot` makes it:

```ts
previews: [
  {
    file: "previews/field-cover.webp",
    caption: "The spectrum as a field, coloured from a sunset cover",
    theme: "dark",
    shot: { at: 10.3, palette: "dark", cover: "sunset" },
  },
],
```

```sh
deno task shoot field
deno task shoot field --only field-cover.webp
```

The shoot tool draws the visual headless with the fake rox, playing the built-in piece or the `audio` file a shot names, up to `at` seconds, in the shot's `palette` (`dark` and `light` are rox's stock themes; `--help` on the preview lists the rest), at its `size` (1280x720 when left out), with its `cover`, `pointer` gestures and `settings`. ffmpeg writes the frame as WebP, PNG or JPEG by the file's name. A WebP of a soft scene runs to tens of kilobytes.

Packaging copies each picture into the package's `previews/` under its own name and lists it in `renderer.json`'s `meta.previews`. It holds them to rox's rules and refuses with the reason: at most six, plain names that don't collide once they're in one folder, PNG, JPEG or WebP whose content is the format its name says, at most 2 MiB and 3840 by 2160 pixels, a caption of at most 120 characters, and a theme of `light` or `dark`. The pictures are part of the package's approved files, so changing one asks the user to switch the renderer on again.

## Previewing

### Headless, to frames or a clip

```sh
deno task preview visuals/field.ts track.flac --seconds 20 --start 60 --video field.mp4
deno task preview visuals/bubbles.ts --seconds 10 --every 2 --palette aqua
deno task preview visuals/field.ts --at 1,4.5,9 --switch aero-night@5 --cover sunset
```

`--resize 720x720@4` draws at another size from 4 seconds on, as a size line from rox does, with each frame written at its own size. `--set look=ice` sets a declared setting from the start, and `--set look=ice@4` changes it 4 seconds in, calling the visual's `settings` hook. `--pointer` plays the pointer as `;`-separated gestures, timed in seconds: `hover@S=X,Y`, `click@S=X,Y[,BUTTON]`, `drag@S=X,Y,X2,Y2,SECONDS[,BUTTON]`, `scroll@S=X,Y,LINES` and `leave@S`, with X and Y from 0 to 1 from the top left.

This renders without rox and without a window. Given an audio file, ffmpeg decodes it into memory and a fake rox works out what rox would send from it: a 2048-point FFT; each band's loudest bin in a -66 to -12 dB window, smoothed at Response 30, with rox's beat and onset rules; and the spectrum's two rows, worked out the way rox's guide describes them, for a visual whose manifest asks. Without a file it plays a synthetic piece made in code, whose first two seconds play nothing so the visual's rest shows. Frames go to `frames/preview/<visual>/` as numbered PPM files, or with `--video` straight into an MP4 with the audio. It prints how long the visual's update and three's draw took a frame. `--help` lists the options: the size, palettes and switches between them, a stop, a cover, pointer moves and clicks, and the spectrum turned on or off whatever the manifest says.

### In your browser, while you write

```sh
deno task dev
```

Then open http://127.0.0.1:8173. The page runs the same visual with three's normal renderer (WebGPU, or WebGL 2 where the browser has no WebGPU) and feeds it a fake rox from an audio file you pick, through the browser's own analyser, spectrum included. You can pick a palette and a cover image too, and it shows a control for each setting the visual declares. The pointer over the canvas goes to the visual as rox sends it. Resizing the window resizes the visual as rox would. Saving a visual swaps it in without a reload. The server bundles the page and each visual with `deno bundle` and listens on 127.0.0.1 only.

### Against rox's stand-in host

rox ships a stand-in for itself, `examples/renderers/standin.py` in its repository. It lends a renderer the shared memory, a test cover and a synthetic spectrum the way rox does, writes rox's lines from a scripted piece, pauses and resumes, closes stdin, checks every frame as rox would and saves the frames asked for. `tools/measure.py` runs it unchanged and adds what it doesn't measure: the renderer's CPU while drawing and while paused, its memory over the run, and the host's own frame rate and main thread time.

```sh
deno task package field
python3 tools/measure.py --standin ../rox/examples/renderers/standin.py \
  --seconds 30 --size 1920x1080 --spectrum --palette --cover dist/rox-three-field
```

Every option but `--standin` is the stand-in's own: `--dump 300,900 --dump-dir frames` saves frames by number, `--frames 1920x1080 --resize 640x360,1280x1280` sends size lines across the run, and `--set count=8@15` changes a setting 15 seconds in. With sizes it also reports each resize's cost and whether the host's textures and readback stayed flat. Linux only.

The stand-in sends one palette and a short pointer script. `tools/drive.py` stands between it and the renderer and adds the rest: rox's light theme, a navy one song theming made and the dark one again, switched mid-run, and the pointer as a person uses it, with a left click on the water and the sky, a left drag, a middle drag, a right click and scrolls both ways. It passes the stand-in's own lines and fds through and holds its lines back while the renderer is paused, as rox does. `measure.py` measures the renderer under it:

```sh
python3 tools/measure.py --standin ../rox/examples/renderers/standin.py --seconds 60 \
  --resizes --spectrum --palette \
  -- python3 tools/drive.py --seconds 60 -- dist/rox-three-field/bin/rox-three "$PWD/dist/rox-three-field/rox-three.js"
```

## Packaging and installing into rox

```sh
deno task package field
```

This lays out `dist/rox-three-field/`, one folder per visual, and packs it as `dist/rox-three-field.roxr`, the file rox installs. The folder holds:

- `renderer.json`, a renderer asking for the palette, the five signals, and the cover, the spectrum and resting when the visual's manifest says so, saying it resizes unless the manifest says otherwise, and carrying its settings and its previews.
- `previews/`, the pictures the manifest lists, when it lists any.
- `rox-three.js`, the host, the visual and three bundled into one file by `deno bundle`, so nothing is fetched when rox starts it.
- `bin/rox-three`, the launcher. rox runs it with the bundle's full path and finds it in the package's `bin/` first. It runs Deno with `--cached-only --no-remote --no-npm --no-config`, the network denied, reading its own folder, the `ROX_` variables and FFI.

`tools/pack.ts` packs the folder by rox's archive rules: every file but the three the OS writes, entries sorted by name, each deflated and stamped 1980-01-01 with its Unix mode, and no directory entries. The same folder packs to the same bytes on every run. It refuses what rox's own packer refuses, with rox's reason: a link, a name that isn't UTF-8 or that rox refuses, two names that differ only by case, and a renderer under a plugin's names. Its compressed bytes differ from `roxctl renderer pack`'s, since rox deflates with another library.

`rox --check dist/rox-three-field.roxr` reads the file as installing it would, without opening a window, and prints what its enable card would say as JSON. The renderer loads only with `deno` on its PATH.

`tools/package.ts` takes a path to a visual anywhere, `--id` for the package's id and `--version` for its version, which is `version` in the working folder's `deno.json` when left out. It writes into the working folder's `dist/`, so another repo can package its own visual with a vendored copy (see Vendoring the host). `tools/pack.ts <folder> <file>` packs a folder made another way.

FFI is how the host maps rox's shared memory, and a program with FFI can do anything its user can. Deno's permissions are no sandbox for this program.

To install it:

1. In rox, open Settings > Renderers, press Install and pick `dist/rox-three-field.roxr`, or drop the file on rox's window. It lists on the Renderers page, switched off.
2. Add a Renderer panel (an empty window offers one, and the Panels menu in design mode lists it under Visualizers), press Pick a Renderer and pick Three Field. Its card says what it gets. Switch On starts it, and rox offers to add the signals it follows.

Or on a canvas, in design mode: right-click the stage and pick Add Render Target > Three Field.

While you work on a visual, rox can run its folder instead: press Reveal Folder on the Renderers page and copy `dist/rox-three-field` into the renderers folder it opens.

rox runs a renderer from its data folder, which has to be on a filesystem that lets programs run. If the renderer stops with "deno: not found" in rox's log (F12 opens it), rox's PATH doesn't reach Deno: add the folder `deno` is in, which `dirname $(command -v deno)` prints, to Program Folders on the Renderers page.

## Vendoring the host

A repo with a visual of its own keeps a copy of the host, so it builds without this repo beside it. Copy `src/`, `preview/` and `tools/` from a release's source into a folder of that repo, such as `vendor/rox-three/`, and give the repo a `deno.json` with the same `three` imports as this one. Then run the tools from the copy:

```sh
deno run --allow-read --allow-write=dist,.cache --allow-run=deno --allow-env \
  vendor/rox-three/tools/package.ts visuals/pulse.ts --id pulse --version 1.0.0
```

That writes `dist/pulse/` and `dist/pulse.roxr` in that repo, bundled through its own `deno.json`. `preview/headless.ts` and `tools/shoot.ts` run from the copy the same way. A release's source is its tag, through `git archive v0.1.0` or the source archive GitHub attaches to the release.

## Releases

The version is `version` in `deno.json`, and the three example visuals are packaged at it. A release is a tag of `v` and that version:

```sh
git tag v0.1.0
git push origin v0.1.0
```

`.github/workflows/release.yml` refuses a tag that isn't `deno.json`'s version, runs the tests, packages the three visuals and attaches `rox-three-hello.roxr`, `rox-three-bubbles.roxr`, `rox-three-field.roxr` and `SHA256SUMS` to the tag's release. `.github/workflows/check.yml` runs the formatting check, the type check and the tests on every pull request and every push to main.

## Costs

Measured on 2026-11-26 on a Ryzen 9 5950X with a Radeon RX 6800 XT (RADV, Linux 6.18), Deno 2.8.3 and three 0.187.0. Each packaged visual ran for 30 seconds under rox's stand-in with the cover, the spectrum and the palette lent, through `tools/measure.py`, with other work on the machine (load average 1.5 to 3.5 by `uptime`):

| Visual  | Size      | Frames a second | Main thread a frame | Worst frame | CPU | RSS           | Torn or refused |
| ------- | --------- | --------------- | ------------------- | ----------- | --- | ------------- | --------------- |
| Hello   | 1280x720  | 60              | 2.3 ms              | 6.0 ms      | 17% | 238 to 287 MB | 0               |
| Hello   | 1920x1080 | 60              | 3.4 ms              | 13.4 ms     | 24% | 205 to 259 MB | 0               |
| Field   | 1280x720  | 60              | 3.0 ms              | 6.5 ms      | 25% | 239 to 302 MB | 0               |
| Field   | 1920x1080 | 60              | 3.6 ms              | 17.1 ms     | 24% | 213 to 273 MB | 0               |
| Bubbles | 1280x720  | 60              | 2.8 ms              | 6.9 ms      | 21% | 248 to 309 MB | 0               |
| Bubbles | 1920x1080 | 60              | 3.6 ms              | 10.6 ms     | 27% | 221 to 281 MB | 0               |

The main thread is three's draw on the CPU plus the copy into rox's slot, without the wait on the readback. CPU is one core at 100%. Paused, the host draws nothing and took under 1%, and every run exited within the 200 ms rox allows after stdin closes. In a real rox (a release build in a headless compositor at 1920x1080), Field in a Renderer panel at 1280x720 ran at 60 frames a second, with rox at 15% and Deno at 30%.

## Limits

- Frames go through shared memory only. rox can lend a renderer a GPU texture on Linux, but WebGPU has no way to import outside memory, so every frame is read back from the GPU and copied into rox's slot.
- A frame reaches rox two to three frames after it was drawn: the host reads back the frame from two frames earlier, so it never waits on the GPU.
- Any size from 16 by 16 to 3840 by 2160 works, at any aspect. rox maps the frames at the largest size the target can reach, its display times the Render Scale, and the host draws smaller frames into it.
- The host paces itself at 60 frames a second, since rox doesn't say the display's rate.

## Platforms

Linux is where it's built and tested. macOS lends the shared memory the same way, and the host maps it through the same code with macOS's libc, but it has never run there. Windows lends section handles that need `MapViewOfFile`, which the host doesn't have: it exits with a message saying so. The launcher is a shell script, so Windows would need its own. The browser preview has been type-checked, but never opened in a browser, its pointer included.

## Licence

MIT or Apache-2.0, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.
