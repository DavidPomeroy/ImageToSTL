// Label geometry: a flat rectangular (or square) plate with raised or engraved
// text on top. Text is rasterized from a font onto the rectangular plate mask
// as two rows: a top row anchored to the top edge and a bottom row anchored to
// the bottom edge, both inset from the left / right edges.

import {
  buildHeightfieldGeometry,
  buildMaskExtrusion,
  type TriangleSoup,
} from "./mesh";
import { modelBounds } from "./bounds";
import type { RGB } from "./quantize";

/** Text-size multiplier bounds (1× = the largest size that fits the text region). */
export const MIN_TEXT_SCALE = 0.3;
export const MAX_TEXT_SCALE = 5;

/** Horizontal alignment of the top / bottom text inside their side margins. */
export type LabelAlign = "left" | "center" | "right";

export interface LabelInput {
  textTop: string;
  textBottom: string;
  /** Second text set: drawn in the same top / bottom rows as the first so the
   *  two sets can be aligned independently (e.g. one left, one right). */
  textTop2: string;
  textBottom2: string;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  widthMm: number;
  heightMm: number;
  plateMm: number;
  textMm: number;
  textStyle: "raised" | "engraved";
  textScale: number;
  singleFontSize: boolean;
  /** Inset from the top and bottom edges for the text rows (mm). */
  marginYMm: number;
  /** Inset from the left and right edges for the text rows (mm). */
  marginXMm: number;
  /** Horizontal alignment of the first text set. */
  align: LabelAlign;
  /** Horizontal alignment of the second text set. */
  align2: LabelAlign;
  pixelMm: number;
}

export interface LabelPart {
  name: string;
  color: RGB;
  z0: number;
  z1: number;
  positions: TriangleSoup;
}

export interface LabelResult {
  parts: LabelPart[];
  gw: number;
  gh: number;
  pixelSizeMm: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  triangleCount: number;
  bboxMm: { x: number; y: number; z: number };
  centerMm: { x: number; y: number };
  plateMask: Uint8Array;
  textMask: Uint8Array;
  warnings: string[];
}

const LINE_HEIGHT = 1.18;

/** Pixel box a single text row is fitted into (x1 / y1 exclusive). */
interface TextBand {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function textLines(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function fontSpec(input: LabelInput, px: number): string {
  const weight = input.bold ? "700 " : "";
  const style = input.italic ? "italic " : "";
  return `${style}${weight}${px}px ${input.fontFamily}`;
}

/** Ink width of one line — the advance width misses italic overhang / swashes. */
function lineInkWidth(ctx: CanvasRenderingContext2D, line: string): number {
  const m = ctx.measureText(line);
  const l = m.actualBoundingBoxLeft;
  const r = m.actualBoundingBoxRight;
  if (typeof l === "number" && typeof r === "number" && l + r > 0) return l + r;
  return m.width;
}

/** Ink ascent / descent of one line (measured; falls back to em fractions). */
function lineInk(ctx: CanvasRenderingContext2D, line: string, px: number) {
  const m = ctx.measureText(line);
  return {
    ascent: m.actualBoundingBoxAscent ?? px * 0.8,
    descent: m.actualBoundingBoxDescent ?? px * 0.2,
  };
}

/** Largest font size (px, before the textScale multiplier) whose ink fits the band. */
function fitFontSize(lines: string[], input: LabelInput, band: TextBand): number {
  if (lines.length === 0) return 0;
  const availW = Math.max(4, band.x1 - band.x0);
  const availH = Math.max(4, band.y1 - band.y0);
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  let fontPx = availH / lines.length / LINE_HEIGHT;
  for (let iter = 0; iter < 24 && fontPx > 4; iter++) {
    ctx.font = fontSpec(input, fontPx);
    let maxW = 0;
    for (const l of lines) maxW = Math.max(maxW, lineInkWidth(ctx, l));
    const first = lineInk(ctx, lines[0], fontPx);
    const last = lineInk(ctx, lines[lines.length - 1], fontPx);
    const inkH =
      first.ascent + (lines.length - 1) * fontPx * LINE_HEIGHT + last.descent;
    const ratio = Math.min(
      maxW > availW ? availW / Math.max(1, maxW) : 1,
      inkH > availH ? availH / Math.max(1, inkH) : 1
    );
    if (ratio >= 1) break;
    fontPx *= Math.min(0.98, ratio);
  }
  return fontPx;
}

function orMask(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] || b[i] ? 1 : 0;
  return out;
}


function rasterizeTextBlock(
  text: string,
  gw: number,
  gh: number,
  clipMask: Uint8Array,
  input: LabelInput,
  band: TextBand,
  anchor: "top" | "bottom",
  align: LabelAlign,
  fontPxOverride?: number
): Uint8Array {
  const mask = new Uint8Array(gw * gh);
  const lines = textLines(text);
  if (lines.length === 0) return mask;

  const canvas = document.createElement("canvas");
  canvas.width = gw;
  canvas.height = gh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let fontPx: number;
  if (fontPxOverride && fontPxOverride > 0) {
    fontPx = fontPxOverride;
  } else {
    fontPx = fitFontSize(lines, input, band);
    fontPx *= Math.max(MIN_TEXT_SCALE, Math.min(MAX_TEXT_SCALE, input.textScale));
  }
  ctx.font = fontSpec(input, fontPx);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "alphabetic";

  // Draw the block roughly where it will end up: horizontally at the
  // alignment edge, vertically with the ink anchored to the band edge. The
  // pixel-exact pass below then shifts it by the residual (side bearings,
  // italic overhang, hinting) so the ink really sits on the requested offset.
  ctx.textAlign =
    align === "left" ? "left" : align === "right" ? "right" : "center";
  const textX =
    align === "left"
      ? band.x0
      : align === "right"
        ? band.x1
        : (band.x0 + band.x1) / 2;
  const first = lineInk(ctx, lines[0], fontPx);
  const last = lineInk(ctx, lines[lines.length - 1], fontPx);
  const lead = (lines.length - 1) * fontPx * LINE_HEIGHT;
  let y = anchor === "top" ? band.y0 + first.ascent : band.y1 - last.descent - lead;
  for (const l of lines) {
    ctx.fillText(l, textX, y);
    y += fontPx * LINE_HEIGHT;
  }

  const data = ctx.getImageData(0, 0, gw, gh).data;
  let minX = gw;
  let maxX = -1;
  let minY = gh;
  let maxY = -1;
  for (let py = 0; py < gh; py++) {
    for (let px = 0; px < gw; px++) {
      if (data[(py * gw + px) * 4 + 3] < 128) continue;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
  }
  if (maxX < 0) return mask;

  const dx =
    align === "left"
      ? band.x0 - minX
      : align === "right"
        ? band.x1 - 1 - maxX
        : Math.round((band.x0 + band.x1) / 2 - (minX + maxX + 1) / 2);
  const dy = anchor === "top" ? band.y0 - minY : band.y1 - 1 - maxY;

  for (let py = 0; py < gh; py++) {
    const ty = py + dy;
    if (ty < 0 || ty >= gh) continue;
    for (let px = 0; px < gw; px++) {
      if (data[(py * gw + px) * 4 + 3] < 128) continue;
      const tx = px + dx;
      if (tx < 0 || tx >= gw) continue;
      const ti = ty * gw + tx;
      if (clipMask[ti]) mask[ti] = 1;
    }
  }
  return mask;
}

/** Mask with ones inside [x0, x1) × [y0, y1). */
function rectMask(
  gw: number,
  gh: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number
): Uint8Array {
  const mask = new Uint8Array(gw * gh);
  const xa = Math.max(0, Math.min(gw, Math.round(x0)));
  const xb = Math.max(0, Math.min(gw, Math.round(x1)));
  const ya = Math.max(0, Math.min(gh, Math.round(y0)));
  const yb = Math.max(0, Math.min(gh, Math.round(y1)));
  for (let y = ya; y < yb; y++)
    for (let x = xa; x < xb; x++) mask[y * gw + x] = 1;
  return mask;
}

export function rasterizeLabel(input: LabelInput): {
  plateMask: Uint8Array;
  textMask: Uint8Array;
  gw: number;
  gh: number;
  pixelMm: number;
  /** Pixels where both text sets have ink (0 when they don't collide). */
  overlapPx: number;
} {
  const pixelMm = input.pixelMm;
  const gw = Math.max(16, Math.round(input.widthMm / pixelMm));
  const gh = Math.max(16, Math.round(input.heightMm / pixelMm));
  const plateMask = new Uint8Array(gw * gh);
  plateMask.fill(1);

  // The offsets are snapped to the raster grid (within half a pixel) — 1 mm
  // and 1.5 mm are not whole multiples of the 0.12 mm pixel.
  const mx = Math.max(
    1,
    Math.min(Math.round(input.marginXMm / pixelMm), Math.floor((gw - 8) / 2))
  );
  const my = Math.max(
    1,
    Math.min(Math.round(input.marginYMm / pixelMm), Math.floor((gh - 8) / 2))
  );
  const mid = Math.floor(gh / 2);
  const topBand: TextBand = { x0: mx, x1: gw - mx, y0: my, y1: mid };
  const bottomBand: TextBand = { x0: mx, x1: gw - mx, y0: mid, y1: gh - my };
  const clipMask = rectMask(gw, gh, mx, gw - mx, my, gh - my);

  // Both text sets share the top / bottom rows; each set has its own alignment
  // so one can hug the left edge and the other the right.
  const rows: {
    texts: [string, string];
    band: TextBand;
    anchor: "top" | "bottom";
  }[] = [
    { texts: [input.textTop, input.textTop2], band: topBand, anchor: "top" },
    { texts: [input.textBottom, input.textBottom2], band: bottomBand, anchor: "bottom" },
  ];
  const aligns: [LabelAlign, LabelAlign] = [input.align, input.align2];

  let commonFontPx = 0;
  if (input.singleFontSize) {
    const bases: number[] = [];
    for (const row of rows)
      for (const t of row.texts) {
        const b = fitFontSize(textLines(t), input, row.band);
        if (b > 0) bases.push(b);
      }
    const commonBase = bases.length > 0 ? Math.min(...bases) : 0;
    commonFontPx =
      commonBase > 0
        ? commonBase * Math.max(MIN_TEXT_SCALE, Math.min(MAX_TEXT_SCALE, input.textScale))
        : 0;
  }

  const setMasks: [Uint8Array, Uint8Array] = [
    new Uint8Array(gw * gh),
    new Uint8Array(gw * gh),
  ];
  for (const row of rows) {
    for (let s = 0; s < 2; s++) {
      const m = rasterizeTextBlock(
        row.texts[s],
        gw,
        gh,
        clipMask,
        input,
        row.band,
        row.anchor,
        aligns[s],
        input.singleFontSize ? commonFontPx : undefined
      );
      const dst = setMasks[s];
      for (let i = 0; i < m.length; i++) if (m[i]) dst[i] = 1;
    }
  }

  const textMask = orMask(setMasks[0], setMasks[1]);
  let overlapPx = 0;
  for (let i = 0; i < textMask.length; i++)
    if (setMasks[0][i] && setMasks[1][i]) overlapPx++;
  return { plateMask, textMask, gw, gh, pixelMm, overlapPx };
}
export function buildLabelFromMasks(
  plateMask: Uint8Array,
  textMask: Uint8Array,
  gw: number,
  gh: number,
  pixelMm: number,
  opts: {
    plateMm: number;
    textMm: number;
    textStyle: "raised" | "engraved";
    plateColor: RGB;
    textColor: RGB;
  }
): LabelResult {
  const parts: LabelPart[] = [];
  const warnings: string[] = [];
  let depthMm = opts.plateMm;

  if (opts.textStyle === "engraved") {
    const depth = Math.min(
      Math.max(0, opts.textMm),
      Math.max(0, opts.plateMm - 0.4)
    );
    const n = gw * gh;
    const z0s = new Float32Array(n);
    const z1s = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (!plateMask[i]) continue;
      z0s[i] = 0;
      z1s[i] = textMask[i] ? Math.max(0, opts.plateMm - depth) : opts.plateMm;
    }
    const positions = buildHeightfieldGeometry(z0s, z1s, gw, gh, pixelMm);
    if (positions.length)
      parts.push({
        name: "Label",
        color: opts.plateColor,
        z0: 0,
        z1: opts.plateMm,
        positions,
      });
    depthMm = opts.plateMm;
  } else {
    const plate = buildMaskExtrusion(plateMask, gw, gh, pixelMm, 0, opts.plateMm);
    if (plate.length)
      parts.push({
        name: "Label",
        color: opts.plateColor,
        z0: 0,
        z1: opts.plateMm,
        positions: plate,
      });

    const text = buildMaskExtrusion(
      textMask,
      gw,
      gh,
      pixelMm,
      opts.plateMm,
      opts.plateMm + opts.textMm
    );
    if (text.length)
      parts.push({
        name: "Text",
        color: opts.textColor,
        z0: opts.plateMm,
        z1: opts.plateMm + opts.textMm,
        positions: text,
      });
    depthMm = opts.plateMm + (text.length ? opts.textMm : 0);
  }

  const { bboxMm, centerMm } = modelBounds(parts);
  const triangleCount = parts.reduce((s, p) => s + p.positions.length, 0) / 9;
  if (parts.length === 0) warnings.push("Nothing to build — check the text.");

  return {
    parts,
    gw,
    gh,
    pixelSizeMm: pixelMm,
    widthMm: gw * pixelMm,
    heightMm: gh * pixelMm,
    depthMm,
    triangleCount,
    bboxMm,
    centerMm,
    plateMask,
    textMask,
    warnings,
  };
}

export function buildLabel(
  input: LabelInput,
  plateColor: RGB,
  textColor: RGB
): LabelResult {
  const { plateMask, textMask, gw, gh, pixelMm, overlapPx } = rasterizeLabel(input);
  const res = buildLabelFromMasks(plateMask, textMask, gw, gh, pixelMm, {
    plateMm: input.plateMm,
    textMm: input.textMm,
    textStyle: input.textStyle,
    plateColor,
    textColor,
  });
  if (overlapPx > 0)
    res.warnings.push(
      "The two text sets overlap — shorten the text, lower the text size, or align them to opposite sides."
    );
  return res;
}

