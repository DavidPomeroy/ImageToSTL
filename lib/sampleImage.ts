/**
 * Procedurally generated flat-colour test picture (a sunset over mountains).
 * Lets the image-based tools be tried without hunting for a file — pure canvas
 * drawing, so nothing needs to be bundled or fetched.
 */
export function sampleImageDataUrl(): string {
  if (typeof document === "undefined") return "";
  const c = document.createElement("canvas");
  c.width = 480;
  c.height = 320;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const sky = ctx.createLinearGradient(0, 0, 0, 320);
  sky.addColorStop(0, "#f97316");
  sky.addColorStop(0.55, "#fbbf24");
  sky.addColorStop(0.56, "#0ea5e9");
  sky.addColorStop(1, "#1e3a8a");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 480, 320);
  ctx.fillStyle = "#fde68a";
  ctx.beginPath();
  ctx.arc(340, 120, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#312e81";
  ctx.beginPath();
  ctx.moveTo(0, 250);
  ctx.lineTo(120, 170);
  ctx.lineTo(210, 235);
  ctx.lineTo(320, 140);
  ctx.lineTo(480, 260);
  ctx.lineTo(480, 320);
  ctx.lineTo(0, 320);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#1e1b4b";
  ctx.beginPath();
  ctx.moveTo(0, 300);
  ctx.lineTo(150, 240);
  ctx.lineTo(300, 300);
  ctx.lineTo(480, 250);
  ctx.lineTo(480, 320);
  ctx.lineTo(0, 320);
  ctx.closePath();
  ctx.fill();
  return c.toDataURL("image/png");
}

/** Name used for the generated sample (also the download file base). */
export const SAMPLE_IMAGE_NAME = "sample";

/** Load the sample picture as an HTMLImageElement. */
export function loadSampleImage(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not create the sample image"));
    img.src = sampleImageDataUrl();
  });
}

/**
 * Procedurally generated grayscale heightmap (smooth hills, 0–255) for the
 * Terrain tool's "Upload heightmap" source. Deterministic — no random state —
 * so the same relief is produced on every load.
 */
export function sampleHeightmapDataUrl(): string {
  if (typeof document === "undefined") return "";
  const w = 256;
  const h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(w, h);
  const hills: [number, number, number, number][] = [
    [0.3, 0.35, 0.28, 1.0],
    [0.68, 0.6, 0.24, 0.85],
    [0.5, 0.2, 0.2, 0.6],
    [0.2, 0.75, 0.22, 0.55],
    [0.82, 0.25, 0.18, 0.5],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const v = y / (h - 1);
      let elev = 0;
      for (const [cu, cv, r, amp] of hills) {
        const d2 = (u - cu) ** 2 + (v - cv) ** 2;
        elev += amp * Math.exp(-d2 / (2 * r * r));
      }
      // gentle ripple so the surface is not perfectly smooth
      elev += 0.08 * Math.sin(u * 18) * Math.cos(v * 14);
      const val = Math.max(0, Math.min(1, 0.08 + elev * 0.72));
      const g = Math.round(val * 255);
      const o = (y * w + x) * 4;
      img.data[o] = g;
      img.data[o + 1] = g;
      img.data[o + 2] = g;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

/** Name used for the generated heightmap (also the download file base). */
export const SAMPLE_HEIGHTMAP_NAME = "sample-heightmap";
