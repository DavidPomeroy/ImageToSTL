// Minimal SVG intrinsic-size reader for the Image → 3D tool.
//
// An uploaded SVG is rasterised in the browser (drawn onto a canvas), so the
// image tool wants its *aspect ratio* and a hint that it is vector: the
// pipeline then renders it at the print resolution instead of being capped at
// the declared pixel size. Only the opening <svg> tag is inspected; no XML
// parser or DOM is needed, which keeps this testable in Node.

export interface SvgSize {
  width: number;
  height: number;
}

const UNIT_TO_PX: Record<string, number> = {
  "": 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
};

/** Parse a positive CSS length (`"120"`, `"120px"`, `"50mm"`, …) to pixels. */
function parseLength(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^\s*([0-9]*\.?[0-9]+)\s*([a-z%]*)\s*$/i.exec(value);
  if (!match) return null;
  const factor = UNIT_TO_PX[match[2].toLowerCase()];
  if (factor === undefined) return null;
  const px = Number(match[1]) * factor;
  return Number.isFinite(px) && px > 0 ? px : null;
}

/**
 * Intrinsic size of an SVG document: width/height attributes, else the
 * viewBox's width/height, else a square derived from whichever single
 * dimension is given. Returns null when the document has no usable size.
 */
export function readSvgSize(text: string): SvgSize | null {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!tag) return null;
  const attr = (name: string): string | undefined => {
    const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "i").exec(tag);
    return m?.[1];
  };
  const width = parseLength(attr("width"));
  const height = parseLength(attr("height"));
  if (width && height) return { width, height };

  const viewBox = attr("viewBox") ?? attr("viewbox");
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (
      parts.length === 4 &&
      Number.isFinite(parts[2]) &&
      Number.isFinite(parts[3]) &&
      parts[2] > 0 &&
      parts[3] > 0
    ) {
      return { width: parts[2], height: parts[3] };
    }
  }
  if (width) return { width, height: width };
  if (height) return { width: height, height };
  return null;
}
