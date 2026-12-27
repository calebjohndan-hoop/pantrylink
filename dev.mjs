// Runs the four sites on four local ports, with memory state. OPENROUTER_API_KEY is optional.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { PANTRIES } from "./shared/catalog.mjs";
import { MemoryStore } from "./shared/store.mjs";
const { createPantryAgent } = await import("./out/eastside/lib/agent.mjs");
const { createHub } = await import("./out/hub/lib/orchestrator.mjs");
const { createModel } = await import("./out/hub/lib/model.mjs");
const { PEERS } = await import("./out/hub/lib/peers.mjs");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".png": "image/png" };
export function serve(port, dir, handle, isApi) {
  return new Promise((done) => {
    const s = createServer(async (q, r) => {
      const url = `http://localhost:${port}${q.url}`, path = new URL(url).pathname;
      if (isApi(path)) {
        const chunks = []; for await (const c of q) chunks.push(c);
        const res = await handle(new Request(url, { method: q.method, headers: q.headers, body: q.method === "GET" ? undefined : Buffer.concat(chunks) }));
        r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(await res.text()); return;
      }
      try { const f = join(dir, normalize(path === "/" ? "/index.html" : path)); const b = await readFile(f); r.writeHead(200, { "content-type": TYPES[extname(f)] ?? "text/plain" }); r.end(b); } catch { r.writeHead(404); r.end("Not found"); }
    }).listen(port, () => done(s));
  });
}
const model = process.env.FAKE_MODEL ? (await import(process.env.FAKE_MODEL)).default : createModel({ apiKey: process.env.OPENROUTER_API_KEY });
await serve(8080, "out/hub/public", createHub({ store: new MemoryStore(), model, peers: PEERS }), (p) => p.startsWith("/api/"));
for (const p of PANTRIES) await serve(Number(new URL(PEERS[p.slug]).port), `out/${p.slug}/public`, createPantryAgent({ pantry: p, store: new MemoryStore() }), (x) => x.startsWith("/agent/") || x.startsWith("/.well-known/"));
console.log("Open http://localhost:8080");
