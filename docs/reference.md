# Reference

## A visual

A visual's module exports a `manifest` and a default function `(three, rox)`, which can be `async`. `three` is the `three/webgpu` module, with `three.TSL` for node materials. Take every class from it and import only types from `three` yourself, since a second copy would be a different three from the one the host draws with.

The function returns:

| Field                     |                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| `scene`, `camera`         | What's drawn. A perspective camera's aspect is set for you; an orthographic one widens or narrows. |
| `update(dt)`              | Called before each frame with the seconds since the last.                                          |
| `resize(rox)`             | Called after the picture changes size, before the next `update`.                                   |
| `settings(rox, changed)`  | Called before the next `update` with the keys the user changed.                                    |
| `orbit`                   | An `Orbit`, below.                                                                                 |
| `bloom`                   | `{ strength, radius, threshold }`, read every frame.                                               |
| `toneMapping`, `exposure` | three's tone mapping, such as `three.ACESFilmicToneMapping`, and its exposure (1).                 |

Only `scene` and `camera` are required. The host draws at most 60 frames a second, and a frame reaches rox two to three frames after it's drawn.

## The manifest

| Field         |                                                                        |
| ------------- | ---------------------------------------------------------------------- |
| `label`       | The name rox lists it under. Required.                                 |
| `description` | A sentence for its enable card.                                        |
| `cover`       | `true` to get `rox.cover`.                                             |
| `spectrum`    | `true` to get `rox.spectrum`.                                          |
| `rests`       | `true` to start a new render target's Pause With the Music setting on. |
| `resizes`     | `false` for a visual that can't draw at a new size.                    |
| `settings`    | What the user can set on each render target. See Settings.             |
| `previews`    | Up to six pictures for rox's Renderers row, enable card and viewer.    |

Every package also asks for the palette and five signals: the three bands below, a level, and a beat on 30 to 120 Hz.

## `rox`

One object, updated in place before every `update`.

| Field                    |                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `bass`, `mid`, `high`    | 0 to 1 for 30 to 120 Hz, 250 Hz to 2 kHz and 2 to 8 kHz, spread over each band's recent range.          |
| `level`                  | 0 to 1, the whole spectrum's loudness.                                                                  |
| `beat`                   | 0 to 1. Jumps on a hit and falls back over a few frames.                                                |
| `hit`                    | True on the frame a hit lands.                                                                          |
| `spectrum`               | See The spectrum. Null unless the manifest asks for it.                                                 |
| `signals`                | The user's pool, raw: `name`, `kind`, `low` and `high` in Hz, `value`, and `peak` since the last frame. |
| `signal(nameOrIndex)`    | One pool signal's newest value, 0 when there's none.                                                    |
| `time`                   | The playing position in seconds.                                                                        |
| `playing`                | Whether music is playing.                                                                               |
| `phase`                  | Seconds of music played, or the pool's running total when it has one.                                   |
| `palette`                | See The palette.                                                                                        |
| `cover`                  | A 256 by 256 `DataTexture` of the track's cover, upright, or null. Its `version` goes up on a change.   |
| `pointer`                | See The pointer.                                                                                        |
| `width`, `height`        | The picture's size in pixels.                                                                           |
| `settings`               | Every declared setting's value from the first frame.                                                    |
| `dt`, `frame`, `elapsed` | Seconds since the last frame, frames drawn, seconds since the visual started.                           |

A second after the music stops, the bands, the level and the beat settle to 0. `elapsed` keeps counting.

## The palette

`rox.palette` holds three `Color`s: `background`, `surface`, `text`, `muted`, `accent`, `highlight` and `ground`, and `stage`, `artPrimary` and `artSecondary`, which can be null. `ground` is the colour the picture sits on, `stage` when rox names one, else `background`. `dark` is a boolean, and `darkness` runs from 0 for a light theme to 1 for a dark one. All of them ease toward a new palette over 0.35 s.

## The pointer

rox sends the pointer only while it's over the picture, outside design mode and never to a backdrop. A Renderer panel keeps the right button for its menu.

| Field               |                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `over`              | Whether the pointer is over the picture.                                                  |
| `x`, `y`            | Where it was last seen, 0 to 1 from the top left.                                         |
| `buttons`           | `{ left, middle, right, back, forward }`, each true while held. `down` is `buttons.left`. |
| `moved`             | `{ x, y }` since the last frame.                                                          |
| `scroll`            | `{ x, y }` lines since the last frame. `y` above 0 is the wheel turned up.                |
| `events`            | Every line since the last frame, oldest first: `{ kind, x, y, button, dx, dy }`.          |
| `pressed(button)`   | True on the frame the button went down. These four default to the left button.            |
| `released(button)`  | True on the frame it came up or a leave let it go.                                        |
| `clicked(button)`   | True on the frame it came up having moved less than 0.8% of the picture's height.         |
| `dragging(button)`  | True while held and moved further than that.                                              |
| `ndc()`             | The point in normalised device coordinates, -1 to 1 with y up.                            |
| `raycaster(camera)` | A `Raycaster` through the point from `camera` as drawn this frame, the orbit included.    |

A press and release inside one frame show as both. A leave lets go of every button without a click.

```ts
if (rox.pointer.clicked() && rox.pointer.raycaster(camera).ray.intersectPlane(floor, hit) !== null) {
  ripple.start(hit.x, hit.z);
}
```

## The orbit

`orbit: new Orbit(camera, options)` lets a middle or right drag turn the camera and scroll move it. After a drag it eases back, and a click of a turning button resets it at once. The host applies it after `update` and undoes it after the draw, so the visual's own camera motion still works.

```ts
import { Orbit } from "../src/orbit.ts";

return { scene, camera, orbit: new Orbit(camera, { target: [0, 0, -2], yaw: 0.7, pitch: 0.2 }) };
```

| Option    | Default          |                                                     |
| --------- | ---------------- | --------------------------------------------------- |
| `target`  | `[0, 0, 0]`      | The point it turns round.                           |
| `yaw`     | 0.6              | The most it turns round the vertical, in radians.   |
| `pitch`   | 0.3              | The most it tips, in radians.                       |
| `zoom`    | `[0.75, 1.3]`    | Nearest and farthest, as shares of the distance.    |
| `buttons` | middle and right | The buttons that turn it.                           |
| `speed`   | 2.5              | Radians for a drag the picture's height.            |
| `settle`  | 1.5              | Seconds to ease back after a drag, or null to hold. |
| `scroll`  | true             | Whether scroll moves it.                            |

`orbit.yaw`, `orbit.pitch` and `orbit.zoom` are the view as drawn, `orbit.busy` is true during a drag, `orbit.reset()` eases back, and `orbit.enabled = false` turns it off.

## Resizing

A render target runs from 16 by 16 to 3840 by 2160 at any aspect. When it changes, the host resizes the renderer and the camera's aspect, updates `rox.width` and `rox.height`, then calls `resize(rox)`, where a visual resizes anything it sized itself. With `resizes: false`, rox scales the first size to fit instead.

## Settings

| Field                |                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `key`                | Unique. A lowercase letter, then lowercase letters, digits and underscores, 32 bytes at most.  |
| `type`               | `enum`, `bool` or `number`.                                                                    |
| `title`              | Plain text, at most 48 characters.                                                             |
| `choices`            | `enum` only: 1 to 32 `{ value, label }`, a value 1 to 64 bytes, a label at most 48 characters. |
| `min`, `max`, `step` | `number` only. `min` below `max`, and an optional `step` above 0 that values snap to.          |
| `default`            | Optional. The first choice, `false` or `min` when left out.                                    |
| `apply`              | `line` (the default) hands a change to the running visual. `restart` starts it again.          |

At most 32. `deno task package` refuses what rox would refuse, with rox's reason, and an unknown `type`. Write the manifest `as const satisfies Manifest` and type the visual `Visual<SettingsOf<typeof manifest>>` to type `rox.settings` from the declaration:

```ts
export const manifest = {
  label: "Pulse",
  description: "A sphere that swells with the bass.",
  settings: [
    { key: "size", type: "number", title: "Size", min: 0.5, max: 2, step: 0.1, default: 1 },
    { key: "shiny", type: "bool", title: "Shiny" },
  ],
} as const satisfies Manifest;

const pulse: Visual<SettingsOf<typeof manifest>> = (three, rox) => {/* rox.settings.size is a number */};
```

## The spectrum

Each value is 0 to 1 over rox's -66 to -12 dB window, smoothed by the host at about 21.5 a second rising and 5.7 falling.

| Field     |                                                                                                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `log`     | `Float32Array(128)`, even in pitch from 20 Hz to 20 kHz. Bin `i` starts at `20 * 1000 ** (i / 128)` Hz.                                                   |
| `linear`  | `Float32Array(512)`, 21.533 Hz apart from 0 Hz.                                                                                                           |
| `texture` | A 512 by 2 `DataTexture`, a red byte a texel, filtered linearly. The log row is at `v = 0.25` with `u = (bin + 0.5) / 128`, the linear row at `v = 0.75`. |

```ts
const loud = TSL.texture(rox.spectrum.texture).sample(TSL.vec2(TSL.screenUV.x, 0.25)).r;
```

Adding `0.056 * Math.log2(hz / 1000)` to the bin at `hz` makes pink noise flat.

## Previews

| Field     |                                                                       |
| --------- | --------------------------------------------------------------------- |
| `file`    | A path from the visual's own file. Packaged as `previews/<its name>`. |
| `caption` | At most 120 characters.                                               |
| `theme`   | `light` or `dark`, so rox shows one that suits its theme.             |
| `shot`    | How `deno task shoot` makes it. See [tools.md](tools.md).             |

Packaging refuses more than six, names that collide in any case, a name over 255 bytes or holding `:` or a control character, anything but PNG, JPEG or WebP matching its extension, and a picture over 2 MiB or 3840 by 2160. Changing one asks the user to switch the renderer on again.
