// Label geometry: a flat rectangular (or square) plate with raised or engraved
// text on top. Text is rasterized from a font onto the rectangular plate mask.

import {
  buildHeightfieldGeometry,
  buildMaskExtrusion,
  type TriangleSoup,
} from "./mesh";
import { modelBounds } from "./bounds";
import { erodeMask } from "./masks";
import type { RGB } from "./quantize";

/** Text-size multiplier bounds (1× = the largest size that fits the text region). */
export const MIN_TEXT_SCALE = 0.3;
export const MAX_TEXT_SCALE = 5;

export interface LabelInput {
  textLeft: string;
  textRight: string;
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
  marginMm: number;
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

function rasterizeTextBlock(
  text: string,
  gw: number,
  gh: number,
  clipMask: Uint8Array,
  input: LabelInput,
  regL: number,
  regR: number,
  align: "left" | "right",
  fontPxOverride?: number
): Uint8Array {
  const mask = new Uint8Array(gw * gh);
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (lines.length === 0) return mask;

  const canvas = document.createElement("canvas");
  canvas.width = gw;
  canvas.height = gh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const weight = input.bold ? "700 " : "";
  const style = input.italic ? "italic " : "";
  const marginPx = Math.max(1, input.marginMm / input.pixelMm);
  const boxLeft = regL + marginPx;
  const boxRight = regR - marginPx;
  const availW = Math.max(4, boxRight - boxLeft);
  const availH = Math.max(4, gh - 2 * marginPx);
  const lineH = 1.18;

  const setFont = (px: number) => {
    ctx.font = `${style}${weight}${px}px ${input.fontFamily}`;
  };
  let fontPx = 0;
  if (fontPxOverride && fontPxOverride > 0) {
    fontPx = fontPxOverride;
    setFont(fontPx);
  } else {
    fontPx = availH / lines.length / lineH;
    for (let iter = 0; iter < 24 && fontPx > 4; iter++) {
      setFont(fontPx);
      let maxW = 0;
      for (const l of lines) maxW = Math.max(maxW, ctx.measureText(l).width);
      if (maxW <= availW) break;
      fontPx *= Math.min(0.98, availW / Math.max(1, maxW));
    }
    fontPx *= Math.max(MIN_TEXT_SCALE, Math.min(MAX_TEXT_SCALE, input.textScale));
    setFont(fontPx);
  }

  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  const totalH = lines.length * fontPx * lineH;
  let y = gh / 2 - totalH / 2 + (fontPx * lineH) / 2;
  const textX = align === "left" ? boxLeft : boxRight;
  for (const l of lines) {
    ctx.fillText(l, textX, y);
    y += fontPx * lineH;
  }

  const data = ctx.getImageData(0, 0, gw, gh).data;
  for (let i = 0; i < mask.length; i++) {
    mask[i] = data[i * 4 + 3] >= 128 && clipMask[i] ? 1 : 0;
  }
  return mask;
}

function orMask(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] || b[i] ? 1 : 0;
  return out;
}


function fitFontSize(
  text: string,
  gw: number,
  gh: number,
  input: LabelInput,
  regL: number,
  regR: number
): number {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (lines.length === 0) return 0;
  const marginPx = Math.max(1, input.marginMm / input.pixelMm);
  const boxLeft = regL + marginPx;
  const boxRight = regR - marginPx;
  const availW = Math.max(4, boxRight - boxLeft);
  const availH = Math.max(4, gh - 2 * marginPx);
  const lineH = 1.18;
  // Use a temporary canvas for measurement.
  const canvas = document.createElement("canvas");
  canvas.width = gw;
  canvas.height = gh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const weight = input.bold ? "700 " : "";
  const style = input.italic ? "italic " : "";
  const setFont = (px: number) => {
    ctx.font = `${style}${weight}${px}px ${input.fontFamily}`;
  };
  let fontPx = availH / lines.length / lineH;
  for (let iter = 0; iter < 24 && fontPx > 4; iter++) {
    setFont(fontPx);
    let maxW = 0;
    for (const l of lines) maxW = Math.max(maxW, ctx.measureText(l).width);
    if (maxW <= availW) break;
    fontPx *= Math.min(0.98, availW / Math.max(1, maxW));
  }
  return fontPx;
}

export function rasterizeLabel(input: LabelInput): {
  plateMask: Uint8Array;
  textMask: Uint8Array;
  gw: number;
  gh: number;
  pixelMm: number;
} {
  const pixelMm = input.pixelMm;
  const gw = Math.max(16, Math.round(input.widthMm / pixelMm));
  const gh = Math.max(16, Math.round(input.heightMm / pixelMm));
  const plateMask = new Uint8Array(gw * gh);
  plateMask.fill(1);
  const marginPx = Math.max(1, input.marginMm / pixelMm);
  const innerMask = erodeMask(plateMask, gw, gh, marginPx);

  const regionLeftEnd = Math.floor(gw / 2);
  const regionRightStart = Math.ceil(gw / 2);

  let leftMask: Uint8Array;
  let rightMask: Uint8Array;

  if (input.singleFontSize) {
    const leftBase = fitFontSize(input.textLeft, gw, gh, input, 0, regionLeftEnd);
    const rightBase = fitFontSize(input.textRight, gw, gh, input, regionRightStart, gw);
    const bases = [leftBase, rightBase].filter((b) => b > 0);
    const commonBase = bases.length > 0 ? Math.min(...bases) : 0;
    const commonFontPx =
      commonBase > 0
        ? commonBase * Math.max(MIN_TEXT_SCALE, Math.min(MAX_TEXT_SCALE, input.textScale))
        : 0;
    leftMask = rasterizeTextBlock(
      input.textLeft,
      gw,
      gh,
      innerMask,
      input,
      0,
      regionLeftEnd,
      "left",
      commonFontPx
    );
    rightMask = rasterizeTextBlock(
      input.textRight,
      gw,
      gh,
      innerMask,
      input,
      regionRightStart,
      gw,
      "right",
      commonFontPx
    );
  } else {
    leftMask = rasterizeTextBlock(
      input.textLeft,
      gw,
      gh,
      innerMask,
      input,
      0,
      regionLeftEnd,
      "left"
    );
    rightMask = rasterizeTextBlock(
      input.textRight,
      gw,
      gh,
      innerMask,
      input,
      regionRightStart,
      gw,
      "right"
    );
  }

  const textMask = orMask(leftMask, rightMask);
  return { plateMask, textMask, gw, gh, pixelMm };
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
  const { plateMask, textMask, gw, gh, pixelMm } = rasterizeLabel(input);
  return buildLabelFromMasks(plateMask, textMask, gw, gh, pixelMm, {
    plateMm: input.plateMm,
    textMm: input.textMm,
    textStyle: input.textStyle,
    plateColor,
    textColor,
  });
}

