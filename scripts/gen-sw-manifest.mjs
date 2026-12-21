// Writes out/sw-manifest.json: every exported file (relative to the site
// root), so the offline service worker can precache the whole app on install —
// including the dynamic-import chunks (the 3D viewer, the map picker), fonts
// and the RSC payloads that the page HTML alone does not reference.
// Runs automatically as npm's `postbuild` after `next build`.

import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const OUT = "out";

/** Files the service worker itself owns / that never need caching. */
const SKIP = new Set(["sw.js", "sw-manifest.json"]);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) out.push(...walk(full));
    else out.push(relative(OUT, full).split(sep).join("/"));
  }
  return out;
}

const files = walk(OUT)
  .filter((f) => !SKIP.has(f) && !f.endsWith(".map"))
  .sort();

writeFileSync(join(OUT, "sw-manifest.json"), JSON.stringify({ files }));
console.log(`sw-manifest.json: ${files.length} files`);
