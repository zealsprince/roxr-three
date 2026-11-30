import { pathToFileURL } from "node:url";

import { run } from "../src/host.ts";
import type { Manifest, Visual } from "../src/visual.ts";

const path = Deno.args[0];
if (path === undefined) {
  console.error("usage: deno task run <visual.ts>");
  Deno.exit(2);
}

const module: { default: Visual; manifest?: Manifest } = await import(
  pathToFileURL(await Deno.realPath(path)).href
);
await run(module.default, module.manifest);
