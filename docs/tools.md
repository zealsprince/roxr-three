# Tools

## In a browser

```sh
deno task dev
```

Open http://127.0.0.1:8173. The page runs a visual on WebGPU, or WebGL 2 without it, from an audio file you pick, with controls for the palette, the cover and each setting. Saving the visual swaps it in.

## Headless

```sh
deno task preview visuals/field.ts track.flac --seconds 20 --start 60 --video field.mp4
deno task preview visuals/field.ts --at 1,4.5,9 --switch aero-night@5 --cover sunset
deno task preview visuals/field.ts --pointer "click@2=0.5,0.6;drag@3=0.2,0.5,0.8,0.5,1,middle"
deno task preview visuals/field.ts --help
```

ffmpeg decodes the audio file, and without one a built-in piece plays, silent for its first two seconds. Frames go to `frames/preview/<visual>/` as PPM, or with `--video` into an MP4. `--help` lists every option and the `--pointer` gestures, which also take the older `X,Y@S` move and `X,Y@S!` left click.

## Previews

```sh
deno task shoot field
deno task shoot field --only field-cover.webp
```

Draws each preview with a `shot` and writes it to its `file`, as WebP, PNG or JPEG by its extension. `--quality` sets the WebP quality (82).

| `shot` field | Default            |                                                  |
| ------------ | ------------------ | ------------------------------------------------ |
| `at`         | required           | Seconds into the music.                          |
| `palette`    | `dark`             | A palette from the preview's `--help`.           |
| `size`       | `1280x720`         | `WxH`.                                           |
| `audio`      | the built-in piece | An audio file, from the folder the task runs in. |
| `start`      | 0                  | Where in the audio file to start, in seconds.    |
| `cover`      | none               | A generated cover's name or an image file.       |
| `pointer`    | none               | Gestures before `at`, in the `--pointer` form.   |
| `settings`   | the defaults       | Values by key.                                   |

## Packaging

```sh
deno task package field
deno task package path/to/visual.ts --id my-visual --version 1.0.0 --license MIT
rox --check dist/my-visual.roxr
```

A bare name is a file in `visuals/`. The id defaults to `zealsprince-three-<name>`, the version to `version` in the working folder's `deno.json`, and `--author` to `zealsprince`. It writes `dist/<id>/` and packs it as `dist/<id>.roxr`. `rox --check` reads a package as installing it would and prints its enable card as JSON, and it loads the renderer only with `deno` on its PATH.

The manifest names `deno` as the interpreter and its flags as the entry's `args` (`RUN_ARGS`, `tools/manifest.ts`), so rox starts Deno itself, in the package's folder. That's what lets it map the handles rox lends on Windows, which reach only the process rox starts. Deno runs offline with the network denied, but it's granted FFI to map rox's shared memory. A program with FFI can do anything its user can, so Deno's permissions are no sandbox here. The manifest needs a rox whose script entries take `args`.

`deno run --allow-read --allow-write tools/pack.ts <folder> <file>` packs a folder made another way.

## Against rox's stand-in

`tools/measure.py` runs rox's stand-in, `examples/renderers/standin.py` in rox's repository, and adds the renderer's CPU, memory and frame times. Every option but `--standin` goes to the stand-in. `tools/drive.py` between them adds palette switches and pointer gestures. Linux only.

```sh
python3 tools/measure.py --standin ../rox/examples/renderers/standin.py \
  --seconds 30 --size 1920x1080 --spectrum --palette --cover dist/zealsprince-three-field
python3 tools/measure.py --standin ../rox/examples/renderers/standin.py --seconds 60 \
  --resizes --spectrum --palette \
  -- python3 tools/drive.py --seconds 60 -- deno run --allow-ffi --allow-read --allow-env --deny-net \
  --v8-flags=--expose-gc "$PWD/dist/zealsprince-three-field/rox-three.js"
```

## Vendoring the host

Copy `src/`, `preview/` and `tools/` from a release's source into the other repo, such as `vendor/rox-three/`, give it a `deno.json` with the same `three` imports as this one, and run the tools from the copy:

```sh
deno run --allow-read --allow-write=dist,.cache --allow-run=deno --allow-env \
  vendor/rox-three/tools/package.ts visuals/pulse.ts --id pulse --version 1.0.0
```

That writes `dist/pulse.roxr` in that repo. `preview/headless.ts` and `tools/shoot.ts` run from the copy the same way.
