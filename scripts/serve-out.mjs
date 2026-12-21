// Minimal static file server for the exported site (`out/`), used by the
// Playwright smoke tests and handy locally (`node scripts/serve-out.mjs`).
//
//   PORT=4173 node scripts/serve-out.mjs             -> serves out/ at /
//   BASE_PATH=/ImageToSTL node scripts/serve-out.mjs  -> serves out/ under /ImageToSTL/
//
// Unknown paths answer with out/404.html (like GitHub Pages), no dependencies.

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const ROOT = resolve("out");
const PORT = Number(process.env.PORT ?? 4173);
const BASE = (process.env.BASE_PATH ?? "").replace(/\/$/, "");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".stl": "model/stl",
  ".3mf": "model/3mf",
};

/** Resolve a URL pathname to a file inside ROOT (or null when unsafe). */
function fileFor(pathname) {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, "");
  const full = resolve(join(ROOT, rel));
  if (full !== ROOT && !full.startsWith(ROOT + "/") && !full.startsWith(ROOT + "\\")) {
    return null;
  }
  return full;
}

async function find(pathname) {
  const direct = fileFor(pathname);
  if (!direct) return null;
  for (const candidate of [direct, join(direct, "index.html"), `${direct}.html`]) {
    try {
      const info = await stat(candidate);
      if (info.isFile()) return candidate;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    let pathname = url.pathname;

    if (BASE) {
      if (pathname === "/" || pathname === "") {
        res.writeHead(302, { Location: `${BASE}/` });
        res.end();
        return;
      }
      if (!pathname.startsWith(`${BASE}/`) && pathname !== BASE) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not found");
        return;
      }
      pathname = pathname.slice(BASE.length) || "/";
    }

    const file = await find(pathname);
    if (file) {
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(body);
      return;
    }

    // Unknown path: the exported 404 page, status 404.
    try {
      const notFound = await readFile(join(ROOT, "404.html"));
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      res.end(notFound);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end(String(err));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(
    `Serving ${ROOT} at http://127.0.0.1:${PORT}${BASE ? `${BASE}/` : "/"}`
  );
});
