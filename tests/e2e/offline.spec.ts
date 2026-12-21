import { test, expect, type Page } from "@playwright/test";

// Offline / PWA behaviour of the exported site. The service worker precaches
// every route and its hashed assets on install; after one online visit the app
// must keep working with the network switched off (terrain tiles excepted —
// those are third-party and deliberately not intercepted).

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/Failed to load resource|net::ERR_FAILED|ERR_FAILED|ERR_INTERNET_DISCONNECTED/.test(text)) {
      return;
    }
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

test("the app shell keeps working offline after the first visit", async ({
  page,
  context,
}) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Image\s*→\s*Multi-Color 3D Print/
  );

  // Wait for the service worker to finish precaching and take control.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, {
    timeout: 60_000,
  });

  // Go offline and reload: the cached shell + chunks must still render.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Image\s*→\s*Multi-Color 3D Print/
  );
  await expect(
    page.getByRole("button", { name: "Try a sample image" })
  ).toBeVisible();
  // And the sample plate still builds offline (worker chunk is cached too).
  await page.getByRole("button", { name: "Try a sample image" }).click();
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 45_000,
  });
  expect(errors).toEqual([]);
});

test("another tool opens offline (cached route, chunks and fonts)", async ({
  page,
  context,
}) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, {
    timeout: 60_000,
  });
  await context.setOffline(true);

  // The text tool needs its web font, which the SW precached from the CSS.
  await page.getByRole("link", { name: "Text → 3D" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Text\s*→\s*2-Colour 3D Sign/
  );
  await expect(page.getByRole("button", { name: /Download 3MF/ })).toBeVisible({
    timeout: 45_000,
  });
  expect(errors).toEqual([]);
});
