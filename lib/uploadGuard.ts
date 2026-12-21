// Guards for user-supplied files. Images are capped before decoding (bytes)
// and again after decoding (pixels): a small compressed PNG can still expand
// to a huge bitmap, and rasterising that at 0.12 mm per pixel would freeze the
// tab. Every check returns a user-facing message or null.

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_FONT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGE_PIXELS = 40_000_000; // 40 megapixels (≈ 6325 × 6325)

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Reject an image file that is too large to read safely. */
export function checkImageFile(file: File): string | null {
  if (file.size > MAX_IMAGE_BYTES) {
    return `“${file.name}” is ${formatMegabytes(file.size)} — the limit is ${formatMegabytes(
      MAX_IMAGE_BYTES
    )}.`;
  }
  return null;
}

/** Reject a file whose type is not an image (drag-and-drop bypasses `accept`). */
export function checkImageType(file: File): string | null {
  if (!file.type.startsWith("image/")) {
    return `“${file.name}” isn't an image — drop a PNG, JPG, WebP or SVG file.`;
  }
  return null;
}

/** Reject a decoded image whose pixel count is too large to rasterise. */
export function checkImagePixels(
  name: string,
  img: { naturalWidth: number; naturalHeight: number }
): string | null {
  const px = img.naturalWidth * img.naturalHeight;
  if (!Number.isFinite(px) || px <= 0) {
    return `Couldn’t read “${name}” — try a PNG, JPG or WebP image.`;
  }
  if (px > MAX_IMAGE_PIXELS) {
    const mp = (px / 1_000_000).toFixed(1);
    const limit = (MAX_IMAGE_PIXELS / 1_000_000).toFixed(0);
    return `“${name}” is ${mp} megapixels — resize it to under ${limit} MP and try again.`;
  }
  return null;
}

/** Reject a font file that is too large to parse. */
export function checkFontFile(file: File): string | null {
  if (file.size > MAX_FONT_BYTES) {
    return `“${file.name}” is ${formatMegabytes(file.size)} — font files are limited to ${formatMegabytes(
      MAX_FONT_BYTES
    )}.`;
  }
  return null;
}
