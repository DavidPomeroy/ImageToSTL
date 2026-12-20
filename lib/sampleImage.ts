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
