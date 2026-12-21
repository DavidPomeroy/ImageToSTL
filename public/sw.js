/* Service worker for offline use of the exported site.
 *
 * On install it precaches the whole app shell from sw-manifest.json (written
 * by scripts/gen-sw-manifest.mjs after `next build`): every route's HTML and
 * RSC payload, the hashed JS / CSS chunks (including dynamic imports such as
 * the 3D viewer), fonts and icons. It then serves:
 *   - navigation requests: network-first, falling back to the cached page;
 *   - /_next/static/* (content-hashed): cache-first;
 *   - anything else same-origin: stale-while-revalidate.
 * Cross-origin requests (OSM tiles, Nominatim, Overpass, AWS elevation tiles)
 * are never intercepted, so the terrain tool behaves exactly as online.
 *
 * All URLs are resolved against the registration scope, so the same file works
 * at the site root and under the /ImageToSTL/ base path.
 */

const CACHE = "i2stl-shell-v3";

/** Fallback precache list when sw-manifest.json is missing (e.g. a manual
 *  deploy of a plain `next build` output without the postbuild step). */
const ROUTES = [
  "",
  "text/",
  "badge/",
  "label/",
  "coaster/",
  "frame/",
  "box/",
  "drawers/",
  "terrain/",
  "manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const scope = self.registration.scope;
      let files = null;
      try {
        const res = await fetch(new URL("sw-manifest.json", scope).href, {
          cache: "no-store",
        });
        if (res.ok) files = (await res.json()).files;
      } catch {
        /* fall back to the route list below */
      }
      if (!Array.isArray(files) || files.length === 0) {
        files = ROUTES.map((r) => (r === "" || r.endsWith("/") ? `${r}index.html` : r));
      }
      // Best-effort: one missing file must not abort the whole precache.
      await Promise.allSettled(
        files.map(async (file) => {
          const url = new URL(file, scope).href;
          const res = await fetch(url, { cache: "no-store" });
          if (res.ok) await cache.put(url, res);
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

// Next's router appends a cache-busting query to its RSC prefetches
// (`/text/index.txt?_rsc=…`), so every cache lookup ignores the search part —
// the precached clean URL then answers the offline prefetch.
const MATCH_OPTS = { ignoreSearch: true };

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, MATCH_OPTS);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    const url = new URL(request.url);
    // The precache stores "index.html" for each route; a navigation to the
    // directory URL ("/text/") is answered from it (the manifest file).
    const candidates = [request];
    if (url.pathname.endsWith("/")) {
      candidates.push(new URL(`${url.pathname}index.html`, url.origin).href);
    }
    for (const candidate of candidates) {
      const hit = await cache.match(candidate, MATCH_OPTS);
      if (hit) return hit;
    }
    return (
      (await cache.match(new URL("index.html", self.registration.scope).href)) ||
      Response.error()
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, MATCH_OPTS);
  const refresh = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit || Response.error());
  // Never resolve to undefined: a cache miss while offline answers with the
  // network error response rather than making respondWith() fail.
  return hit || refresh;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const scope = new URL(self.registration.scope);
  const url = new URL(request.url);
  // Only same-origin, in-scope requests: leave third-party services alone.
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) {
    return;
  }
  if (url.pathname.includes("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
