// The browser preview's server, for the author's own browser: serves
// preview/index.html, bundles the page and each visual for the browser with
// `deno bundle`, and tells the page to swap the visual when a file changes.
// It listens on 127.0.0.1 only.
//
//   deno task dev, then open http://127.0.0.1:8173

import { command } from "./spawn.ts";

const PORT = 8173;
const root = new URL("../", import.meta.url).pathname;
const encoder = new TextEncoder();

/** Bundles kept until a file under watch changes. */
const bundles = new Map<string, string>();
const listeners = new Set<ReadableStreamDefaultController<Uint8Array>>();

async function bundle(entry: string): Promise<Response> {
  let code = bundles.get(entry);
  if (code === undefined) {
    const result = await command("deno", {
      args: ["bundle", "--quiet", "--platform", "browser", entry],
      cwd: root,
      stdout: "piped",
      stderr: "piped",
    }).output();

    if (!result.success) {
      return new Response(new TextDecoder().decode(result.stderr), { status: 500 });
    }
    code = new TextDecoder().decode(result.stdout);
    bundles.set(entry, code);
  }
  return new Response(code, { headers: { "content-type": "text/javascript", "cache-control": "no-store" } });
}

async function visuals(): Promise<string[]> {
  const names: string[] = [];
  for await (const file of Deno.readDir(`${root}visuals`)) {
    if (file.isFile && file.name.endsWith(".ts")) names.push(file.name.slice(0, -3));
  }
  return names.sort();
}

function events(): Response {
  let mine: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      mine = controller;
      listeners.add(controller);
    },
    cancel() {
      listeners.delete(mine);
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
  });
}

async function watch(): Promise<void> {
  for await (const event of Deno.watchFs([`${root}visuals`, `${root}src`, `${root}preview`])) {
    if (event.kind !== "modify" && event.kind !== "create" && event.kind !== "remove") continue;

    bundles.clear();
    for (const listener of listeners) {
      try {
        listener.enqueue(encoder.encode(`data: ${event.paths[0]}\n\n`));
      } catch {
        listeners.delete(listener);
      }
    }
  }
}

watch();

Deno.serve({ hostname: "127.0.0.1", port: PORT }, async (request) => {
  const path = new URL(request.url).pathname;

  if (path === "/") {
    return new Response(await Deno.readFile(`${root}preview/index.html`), {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
  if (path === "/preview.css") {
    return new Response(await Deno.readFile(`${root}preview/preview.css`), {
      headers: { "content-type": "text/css; charset=utf-8" },
    });
  }
  if (path === "/page.js") return bundle("preview/page.ts");
  if (path === "/visuals.json") return Response.json(await visuals());
  if (path === "/events") return events();

  const visual = path.match(/^\/visual\/([a-z0-9-]+)\.js$/);
  if (visual !== null && (await visuals()).includes(visual[1])) return bundle(`visuals/${visual[1]}.ts`);

  return new Response("not found", { status: 404 });
});
