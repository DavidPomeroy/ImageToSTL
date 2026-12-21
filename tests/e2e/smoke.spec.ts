import { test, expect, type Page } from "@playwright/test";

// End-to-end smoke tests against the exported site (`out/`, served by
// scripts/serve-out.mjs). Every route must render its heading and navigation,
// build its default model (via the Web Worker where the tool uses it) and log
// no uncaught JS errors. All non-localhost requests are blocked so the suite
// never depends on OpenStreetMap / Nominatim / Overpass / AWS.
//
// Service workers are blocked here so request routing stays deterministic and
// nothing is served from the offline cache; tests/e2e/offline.spec.ts covers
// the service worker itself.

test.use({ serviceWorkers: "block" });

const ROUTES: { path: string; heading: RegExp }[] = [
  { path: "/", heading: /Image\s*→\s*Multi-Color 3D Print/ },
  { path: "/text", heading: /Text\s*→\s*2-Colour 3D Sign/ },
  { path: "/badge", heading: /Badge\s*→\s*3D Keychain/ },
  { path: "/label", heading: /Label\s*→\s*3D/ },
  { path: "/coaster", heading: /Coaster\s*→\s*3D Print/ },
  { path: "/frame", heading: /Frame\s*→\s*3D Print/ },
  { path: "/box", heading: /Box\s*→\s*3D Print/ },
  { path: "/drawers", heading: /Drawers\s*→\s*3D Print/ },
  { path: "/terrain", heading: /Heightmap\s*→\s*3D Terrain/ },
];

/** Collect uncaught JS errors and console errors (network aborts excluded). */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // Blocked external requests log a generic resource error — expected here.
    if (/Failed to load resource|net::ERR_FAILED|ERR_FAILED/.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

test.beforeEach(async ({ context, baseURL }) => {
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (baseURL && url.startsWith(baseURL)) return route.continue();
    return route.abort();
  });
});

for (const route of ROUTES) {
  test(`${route.path} renders`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(route.path);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      route.heading
    );
    await expect(page.getByRole("navigation", { name: "Tools" })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("image tool builds the sample plate in a worker and offers downloads", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const workers: string[] = [];
  page.on("worker", (w) => workers.push(w.url()));

  await page.goto("/");
  await page.getByRole("button", { name: "Try a sample image" }).click();
  const download = page.getByRole("button", { name: /Download 3MF/ });
  await expect(download).toBeVisible({ timeout: 45_000 });
  await expect(download).toBeEnabled();
  // The geometry build must have run in a Web Worker, not on the main thread.
  expect(workers.length).toBeGreaterThan(0);
  await expect(page.locator("canvas").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("text sign builds on load", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/text");
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});

test("badge builds on load", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/badge");
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});

test("label builds on load", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/label");
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});

test("coaster builds from the sample image", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/coaster");
  await expect(
    page.getByText("Upload an image to make a coaster.")
  ).toBeVisible();
  await page.getByRole("button", { name: "Try a sample image" }).click();
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});

for (const route of [
  { path: "/frame", label: "frame" },
  { path: "/box", label: "box" },
  { path: "/drawers", label: "drawers" },
]) {
  test(`${route.label} builds on load in a worker`, async ({ page }) => {
    const errors = watchErrors(page);
    const workers: string[] = [];
    page.on("worker", (w) => workers.push(w.url()));
    await page.goto(route.path);
    await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
      timeout: 45_000,
    });
    expect(workers.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}

test("terrain builds from the sample heightmap in a worker", async ({ page }) => {
  const errors = watchErrors(page);
  const workers: string[] = [];
  page.on("worker", (w) => workers.push(w.url()));
  await page.goto("/terrain");
  // Default source is the map; tiles are blocked here, so switch to upload.
  await page.getByRole("button", { name: "Upload heightmap" }).click();
  await page.getByRole("button", { name: "Try a sample heightmap" }).click();
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 45_000,
  });
  expect(workers.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("an SVG upload is rasterised at the print resolution", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><rect x="4" y="4" width="56" height="40" fill="#e11d48"/><circle cx="32" cy="24" r="10" fill="#2563eb"/></svg>`;
  await page.locator('input[type="file"]').setInputFiles({
    name: "logo.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(svg),
  });
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 45_000,
  });
  // A 64-unit-wide vector is redrawn on the print grid (120 px default, 4:3).
  await expect(page.getByText("Quantized image · 120×90 px")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the 3D preview downloads a PNG screenshot", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try a sample image" }).click();
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 45_000,
  });
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save PNG" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("preview.png");
});

test("production build ships a CSP and a web app manifest", async ({ page }) => {
  await page.goto("/");
  const csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content");
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("worker-src 'self'");
  expect(csp).toContain("https://s3.amazonaws.com");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    /manifest\.webmanifest$/
  );
  const manifest = await page.evaluate(async () => {
    const res = await fetch("/manifest.webmanifest");
    return res.json();
  });
  expect(manifest.name).toContain("3D");
  expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
});

