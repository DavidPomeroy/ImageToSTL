// Per-tool settings schemas: one place that says what a valid settings object
// looks like for every tool. Ranges mirror the sliders in the matching
// *Controls component. Used by `useStoredState` (URL + localStorage) and the
// Image → 3D hydration so a shared link or a stale storage entry can never feed
// the geometry builders out-of-range numbers or unknown enum values.
//
// Pure: the only cross-imports from components are `import type` (erased), so
// this module is safe to unit test in Node.

import {
  bool,
  boolList,
  int,
  nullableStr,
  normalizeSettings,
  num,
  oneOf,
  oneOfList,
  rgb,
  rgbList,
  str,
  type Field,
  type Schema,
  type StateNormalizer,
} from "./stateSchema";
import type { RGB } from "./quantize";
import type { ShapeType } from "./shapes";
import type { PrintMode } from "./pipeline";
import type { BadgeShape, CoasterShape } from "./masks";
import type { BoxLid } from "./box";
import type { FrameBack, FrameRetain } from "./frame";
import type { LabelAlign } from "./label";
import { DECOR_FACES } from "./decor";
import { MAX_TEXT_SCALE, MIN_TEXT_SCALE } from "./label";
import { BOX_SHAPE_TYPES } from "./boxPrefill";
import { FRAME_SHAPE_TYPES } from "./framePrefill";
import { SHAPE_CATEGORIES } from "./shapes";

import type { BadgeControlValues } from "../components/BadgeControls";
import type { BoxControlValues } from "../components/BoxControls";
import type { FrameControlValues } from "../components/FrameControls";
import type { DrawersControlValues } from "../components/DrawersControls";
import type { CoasterControlValues } from "../components/CoasterControls";
import type { TextControlValues } from "../components/TextControls";
import type { TerrainControlValues } from "../components/TerrainControls";
import type { LabelSettings } from "../components/LabelControls";

// ---- Shared enum lists -----------------------------------------------------

/** `TEXT_FONTS` (components/TextControls.tsx) has 8 entries; 7 = custom font. */
const MAX_FONT_INDEX = 7;

const PRINT_MODES: readonly PrintMode[] = [
  "mosaic",
  "layered",
  "lithophane",
  "cmyk",
];

/** Every selectable plate outline: rectangle + the shape categories + custom. */
const ALL_SHAPE_TYPES: readonly ShapeType[] = [
  "rectangle",
  ...SHAPE_CATEGORIES.flatMap((c) => c.shapes.map((s) => s.type)),
  "custom",
];

const BADGE_SHAPE_IDS: readonly BadgeShape[] = [
  "rounded",
  "square",
  "circle",
  "dogtag",
  "hexagon",
  "heart",
  "star",
];

const COASTER_SHAPE_IDS: readonly CoasterShape[] = [
  "circle",
  "hexagon",
  "octagon",
  "rounded",
  "square",
];

const TEXT_STYLES = ["raised", "engraved"] as const;
const BOX_LIDS: readonly BoxLid[] = [
  "none",
  "separate",
  "hinged",
  "hinged-separate",
];
const FRAME_RETAINS: readonly FrameRetain[] = ["rebate", "lip"];
const FRAME_BACKS: readonly FrameBack[] = ["open", "panel", "channel"];
const LABEL_ALIGNS: readonly LabelAlign[] = ["left", "center", "right"];

/** Longest text accepted in a single text field / text line (characters). */
export const MAX_TEXT_CHARS = 500;
/** Characters allowed in a single label text row. */
export const MAX_LABEL_ROW_CHARS = 200;
/**
 * Label rows per shared link / stored list. The label tool rasterises every
 * row, so an unbounded list would freeze the tab.
 */
export const MAX_LABEL_ENTRIES = 64;

// ---- Badge -----------------------------------------------------------------

const BADGE_SCHEMA: Schema<BadgeControlValues> = {
  text: str(MAX_TEXT_CHARS),
  fontIdx: int(0, MAX_FONT_INDEX),
  customFamily: nullableStr(80),
  bold: bool,
  italic: bool,
  shape: oneOf(BADGE_SHAPE_IDS),
  widthMm: num(20, 120),
  heightMm: num(20, 120),
  cornerMm: num(0, 30),
  plateMm: num(1, 6),
  textStyle: oneOf(TEXT_STYLES),
  textMm: num(0.4, 4),
  textScale: num(0.3, 1),
  marginMm: num(1, 15),
  holeEnabled: bool,
  holeMm: num(2, 10),
  holeInsetMm: num(0, 15),
  plateColor: rgb(),
  textColor: rgb(),
};

export const normalizeBadgeCfg: StateNormalizer<BadgeControlValues> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, BADGE_SCHEMA);

// ---- Box -------------------------------------------------------------------

const BOX_SCHEMA: Schema<BoxControlValues> = {
  plateWidthMm: num(20, 300),
  plateHeightMm: num(20, 300),
  plateThicknessMm: num(0.6, 20),
  shapeType: oneOf(BOX_SHAPE_TYPES),
  shapeSize: num(0.2, 1),
  wallMm: num(0.8, 8),
  depthMm: num(5, 120),
  lid: oneOf(BOX_LIDS),
  overhangMm: num(0.4, 8),
  clearanceMm: num(0.05, 0.8),
  plugDepthMm: num(1, 20),
  plugChamferMm: num(0, 20),
  hingeClearanceMm: num(0.1, 0.5),
  resolution: int(120, 500),
  color: rgb(),
};

export const normalizeBoxCfg: StateNormalizer<BoxControlValues> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, BOX_SCHEMA);

// ---- Frame -----------------------------------------------------------------

const FRAME_SCHEMA: Schema<FrameControlValues> = {
  plateWidthMm: num(20, 300),
  plateHeightMm: num(20, 300),
  plateThicknessMm: num(0.6, 20),
  shapeType: oneOf(FRAME_SHAPE_TYPES),
  shapeSize: num(0.2, 1),
  clearanceMm: num(0, 1),
  borderMm: num(2, 40),
  ledgeMm: num(1, 10),
  gapMm: num(0, 40),
  revealMm: num(0, 10),
  curveDeg: num(0, 360),
  retain: oneOf(FRAME_RETAINS),
  lipMm: num(0.5, 6),
  lipOpenMm: num(0, 40),
  topStop: bool,
  back: oneOf(FRAME_BACKS),
  backMm: num(0.6, 6),
  channelWidthMm: num(4, 20),
  channelDepthMm: num(0.2, 3),
  wireHoleMm: num(0, 15),
  resolution: int(120, 500),
  color: rgb(),
};

export const normalizeFrameCfg: StateNormalizer<FrameControlValues> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, FRAME_SCHEMA);

// ---- Coaster ---------------------------------------------------------------

const COASTER_SCHEMA: Schema<CoasterControlValues> = {
  shape: oneOf(COASTER_SHAPE_IDS),
  sizeMm: num(50, 160),
  baseMm: num(1, 6),
  rimMm: num(0, 15),
  cornerMm: num(0, 30),
  mode: oneOf(["mosaic", "relief"] as const),
  depthMm: num(0.2, 3),
  resolution: int(80, 400),
  baseColor: rgb(),
  colorCount: int(2, 8),
  reliefInvert: bool,
};

export const normalizeCoasterCfg: StateNormalizer<CoasterControlValues> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, COASTER_SCHEMA);

// ---- Text sign -------------------------------------------------------------

const TEXT_SCHEMA: Schema<TextControlValues> = {
  fontIdx: int(0, MAX_FONT_INDEX),
  customFamily: nullableStr(80),
  bold: bool,
  italic: bool,
  firstLetterScale: num(1, 2.5),
  lineHeight: num(0.8, 2),
  widthMm: num(40, 300),
  outlineMm: num(0, 6),
  insetMm: num(0, 4),
  baseHeightMm: num(1, 10),
  topHeightMm: num(0.4, 5),
  bg: rgb(),
  fg: rgb(),
};

export const normalizeTextCfg: StateNormalizer<TextControlValues> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, TEXT_SCHEMA);

/** The `?textline=` parameter: a plain string, length-capped. */
export const normalizeTextLine: StateNormalizer<string> = (raw, fallback) =>
  typeof raw === "string" ? raw.slice(0, MAX_TEXT_CHARS) : fallback;

// ---- Drawers ---------------------------------------------------------------

const rgbField = rgb();

/** "face" (the face's own filament) or an RGB colour. */
const decorBackgroundField: Field<"face" | RGB> = (value, fallback) => {
  if (value === "face") return "face";
  if (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((x) => typeof x === "number" && Number.isFinite(x))
  ) {
    return rgbField(value, fallback === "face" ? [128, 128, 128] : fallback);
  }
  return fallback;
};

const DRAWERS_SCHEMA: Schema<DrawersControlValues> = {
  cabinetWidthMm: num(40, 300),
  cabinetDepthMm: num(40, 300),
  cabinetHeightMm: num(40, 300),
  wallMm: num(1, 10),
  floorMm: num(0.8, 10),
  roofMm: num(0.8, 10),
  shelfMm: num(0.8, 10),
  shelfRailMm: num(2, 40),
  drawerCount: int(1, 8),
  trayWallMm: num(1, 6),
  trayFloorMm: num(0.8, 6),
  frontMm: num(1.5, 20),
  chamferMm: num(0, 8),
  fitClearanceMm: num(0.05, 0.8),
  gapMm: num(0, 2),
  decorFaces: oneOfList(DECOR_FACES, DECOR_FACES.length),
  decorRecessMm: num(0, 4),
  decorProudMm: num(0, 8),
  decorClearanceMm: num(0, 1),
  decorFill: bool,
  decorSizePct: num(0.2, 1),
  decorResolution: int(48, 256),
  decorColorCount: int(2, 8),
  decorBackgroundInlay: bool,
  decorBackground: decorBackgroundField,
  decorInlay: boolList(16),
  resolution: int(120, 500),
  color: rgb(),
  drawerColor: rgb(),
  frontColor: rgb(),
  trayWallStyle: oneOf(["solid", "hex"] as const),
  hexMm: num(4, 25),
};

export const normalizeDrawersCfg: StateNormalizer<DrawersControlValues> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, DRAWERS_SCHEMA);

// ---- Terrain ---------------------------------------------------------------

const TERRAIN_SCHEMA: Schema<TerrainControlValues> = {
  source: oneOf(["upload", "map"] as const),
  // The export builds at this resolution on demand — it must never be allowed
  // past the slider's 320 px (a huge grid allocates an enormous Float32Array).
  resolution: int(40, 320),
  widthMm: num(40, 300),
  reliefMm: num(2, 80),
  baseMm: num(0.5, 6),
  seaLevelPct: num(0, 90),
  invert: bool,
  autoLevel: bool,
  layerHeight: num(0.08, 0.3),
  bands: int(1, 6),
  stepped: bool,
  bandColors: rgbList(6),
  color: rgb(),
  frameEnabled: bool,
  frameWidthMm: num(1, 12),
  frameColor: rgb(),
  mapWidthM: num(200, 40000),
  mapHeightM: num(200, 40000),
  buildings: bool,
  metresPerLevel: num(2, 5),
  buildingHeightScale: num(0.5, 2),
  buildingColor: rgb(),
};

export const normalizeTerrainCfg: StateNormalizer<TerrainControlValues> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, TERRAIN_SCHEMA);

// ---- Labels ----------------------------------------------------------------

const LABEL_SETTINGS_SCHEMA: Schema<LabelSettings> = {
  widthMm: num(20, 200),
  heightMm: num(10, 200),
  plateMm: num(1, 8),
  textMm: num(0.2, 4),
  textStyle: oneOf(TEXT_STYLES),
  marginXMm: num(1, 15),
  marginYMm: num(1, 15),
  plateColor: rgb(),
  textColor: rgb(),
};

export const normalizeLabelSettings: StateNormalizer<LabelSettings> = (
  raw,
  defaults
) => normalizeSettings(raw, defaults, LABEL_SETTINGS_SCHEMA);

/** One printable label in the Label → 3D list. */
export interface LabelEntry {
  id: number;
  textTop: string;
  textBottom: string;
  /** Second text set — drawn in the same rows as the first, with its own alignment. */
  textTop2: string;
  textBottom2: string;
  fontIdx: number;
  bold: boolean;
  italic: boolean;
  textScale: number;
  singleFontSize: boolean;
  align: LabelAlign;
  align2: LabelAlign;
}

/** Default first label (matches the label page's starting state). */
export const LABEL_ENTRY_DEFAULTS: LabelEntry = {
  id: 1,
  textTop: "Top",
  textBottom: "Bottom",
  textTop2: "",
  textBottom2: "",
  fontIdx: 6,
  bold: false,
  italic: false,
  textScale: 1.2,
  singleFontSize: true,
  align: "center",
  align2: "center",
};

const LABEL_ENTRY_SCHEMA: Schema<LabelEntry> = {
  id: int(1, 1_000_000),
  textTop: str(MAX_LABEL_ROW_CHARS),
  textBottom: str(MAX_LABEL_ROW_CHARS),
  textTop2: str(MAX_LABEL_ROW_CHARS),
  textBottom2: str(MAX_LABEL_ROW_CHARS),
  fontIdx: int(0, MAX_FONT_INDEX),
  bold: bool,
  italic: bool,
  textScale: num(MIN_TEXT_SCALE, MAX_TEXT_SCALE),
  singleFontSize: bool,
  align: oneOf(LABEL_ALIGNS),
  align2: oneOf(LABEL_ALIGNS),
};

/**
 * Coerce a label list: entries are validated field by field, the list is
 * capped, and ids are renumbered 1..n so they stay unique React keys.
 */
export function normalizeLabelEntries(
  raw: unknown,
  fallback: LabelEntry[]
): LabelEntry[] {
  const base = fallback[0] ?? LABEL_ENTRY_DEFAULTS;
  const keep = fallback.map((e) => ({ ...e }));
  if (!Array.isArray(raw)) return keep;
  const out: LabelEntry[] = [];
  for (const item of raw.slice(0, MAX_LABEL_ENTRIES)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = normalizeSettings(
      item,
      base,
      LABEL_ENTRY_SCHEMA
    );
    out.push({ ...entry, id: out.length + 1 });
  }
  return out.length > 0 ? out : keep;
}

// ---- Image → 3D plate ------------------------------------------------------

export interface ImageSettings {
  mode: PrintMode;
  colorCount: number;
  resolution: number;
  widthMm: number;
  depthMm: number;
  layerHeight: number;
  minThickness: number;
  colorLayers: number;
  whiteMinLayers: number;
  whiteMaxLayers: number;
  mosaicTopMm: number;
  mosaicBaseColor: RGB;
  smooth: boolean;
  shapeType: ShapeType;
  shapeCx: number;
  shapeCy: number;
  shapeSize: number;
  shapeCropW: number;
  shapeCropH: number;
  borderMm: number;
  curveDeg: number;
}

/** Starting values for the Image → 3D tool (also the normalizer's defaults). */
export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
  mode: "mosaic",
  colorCount: 4,
  resolution: 120,
  widthMm: 100,
  depthMm: 5,
  layerHeight: 0.2,
  minThickness: 0.8,
  colorLayers: 4,
  whiteMinLayers: 2,
  whiteMaxLayers: 16,
  mosaicTopMm: 0.8,
  mosaicBaseColor: [24, 24, 27],
  smooth: false,
  shapeType: "rectangle",
  shapeCx: 0.5,
  shapeCy: 0.5,
  shapeSize: 1,
  shapeCropW: 0.8,
  shapeCropH: 0.8,
  borderMm: 0,
  curveDeg: 0,
};

const IMAGE_SETTINGS_SCHEMA: Schema<ImageSettings> = {
  mode: oneOf(PRINT_MODES),
  colorCount: int(2, 16),
  resolution: int(32, 512),
  widthMm: num(40, 300),
  depthMm: num(2, 12),
  layerHeight: num(0.08, 0.3),
  minThickness: num(0.4, 2),
  colorLayers: int(1, 8),
  whiteMinLayers: int(1, 6),
  whiteMaxLayers: int(4, 30),
  mosaicTopMm: num(0.2, 12),
  mosaicBaseColor: rgb(),
  smooth: bool,
  shapeType: oneOf(ALL_SHAPE_TYPES),
  shapeCx: num(0, 1),
  shapeCy: num(0, 1),
  shapeSize: num(0.05, 1.5),
  shapeCropW: num(0.05, 1),
  shapeCropH: num(0.05, 1),
  borderMm: num(0, 5),
  curveDeg: num(0, 360),
};

/**
 * Coerce stored/shared Image → 3D settings, then restore the cross-field rules
 * the UI enforces: the colour skin never exceeds the plate thickness and the
 * white-layer range is never inverted.
 */
export function normalizeImageSettings(raw: unknown): ImageSettings {
  const s = normalizeSettings(raw, DEFAULT_IMAGE_SETTINGS, IMAGE_SETTINGS_SCHEMA);
  if (s.mosaicTopMm > s.depthMm) s.mosaicTopMm = s.depthMm;
  if (s.whiteMaxLayers < s.whiteMinLayers) s.whiteMaxLayers = s.whiteMinLayers;
  return s;
}

// ---- Defaults --------------------------------------------------------------
// Single source of truth for every tool's starting settings: the pages
// initialise their state from these, pass them to the normalizers, and restore
// them on Reset. Changing a default here changes it everywhere.

export const DEFAULT_BADGE_CFG: BadgeControlValues = {
  text: "Alex",
  fontIdx: 0,
  customFamily: null,
  bold: true,
  italic: false,
  shape: "rounded",
  widthMm: 60,
  heightMm: 30,
  cornerMm: 6,
  plateMm: 3,
  textStyle: "raised",
  textMm: 1,
  textScale: 0.8,
  marginMm: 4,
  holeEnabled: true,
  holeMm: 5,
  holeInsetMm: 4,
  plateColor: [37, 99, 235],
  textColor: [245, 245, 245],
};

export const DEFAULT_BOX_CFG: BoxControlValues = {
  plateWidthMm: 100,
  plateHeightMm: 80,
  plateThicknessMm: 5,
  shapeType: "rectangle",
  shapeSize: 1,
  wallMm: 3,
  depthMm: 30,
  lid: "separate",
  overhangMm: 1.5,
  clearanceMm: 0.3,
  plugDepthMm: 5,
  plugChamferMm: 3,
  hingeClearanceMm: 0.3,
  resolution: 220,
  color: [24, 24, 27],
};

export const DEFAULT_FRAME_CFG: FrameControlValues = {
  plateWidthMm: 100,
  plateHeightMm: 80,
  plateThicknessMm: 5,
  shapeType: "rectangle",
  shapeSize: 1,
  clearanceMm: 0.3,
  borderMm: 10,
  ledgeMm: 3,
  gapMm: 12,
  revealMm: 1,
  curveDeg: 0,
  retain: "rebate",
  lipMm: 2,
  lipOpenMm: 8,
  topStop: false,
  back: "panel",
  backMm: 2,
  channelWidthMm: 10,
  channelDepthMm: 1.5,
  wireHoleMm: 5,
  resolution: 300,
  color: [24, 24, 27],
};

export const DEFAULT_DRAWERS_CFG: DrawersControlValues = {
  cabinetWidthMm: 120,
  cabinetDepthMm: 120,
  cabinetHeightMm: 120,
  wallMm: 4,
  floorMm: 4,
  roofMm: 4,
  shelfMm: 4,
  shelfRailMm: 10,
  drawerCount: 3,
  trayWallMm: 3,
  trayFloorMm: 3,
  frontMm: 5,
  chamferMm: 3,
  fitClearanceMm: 0.3,
  gapMm: 0.4,
  decorFaces: ["front"],
  decorRecessMm: 1.2,
  decorProudMm: 0,
  decorClearanceMm: 0,
  decorFill: false,
  decorSizePct: 0.8,
  decorResolution: 128,
  decorColorCount: 4,
  decorBackgroundInlay: true,
  decorBackground: "face",
  decorInlay: [],
  resolution: 200,
  color: [245, 200, 30],
  drawerColor: [240, 240, 240],
  frontColor: [235, 235, 240],
  trayWallStyle: "solid",
  hexMm: 10,
};

export const DEFAULT_COASTER_CFG: CoasterControlValues = {
  shape: "circle",
  sizeMm: 100,
  baseMm: 3,
  rimMm: 4,
  cornerMm: 10,
  mode: "mosaic",
  depthMm: 1,
  resolution: 300,
  baseColor: [24, 24, 27],
  colorCount: 4,
  reliefInvert: false,
};

export const DEFAULT_TEXT_CFG: TextControlValues = {
  fontIdx: 4,
  customFamily: null,
  bold: false,
  italic: false,
  firstLetterScale: 1,
  lineHeight: 1.15,
  widthMm: 120,
  outlineMm: 2.5,
  insetMm: 0.9,
  baseHeightMm: 3,
  topHeightMm: 1.2,
  bg: [139, 92, 246],
  fg: [245, 245, 245],
};

/** Hypsometric ramp (low → high) used for the terrain tool's colour bands. */
export const DEFAULT_BAND_COLORS: RGB[] = [
  [46, 110, 66],
  [120, 150, 80],
  [176, 155, 96],
  [140, 110, 84],
  [205, 205, 205],
  [245, 245, 245],
];

export const DEFAULT_TERRAIN_CFG: TerrainControlValues = {
  source: "map",
  resolution: 160,
  widthMm: 120,
  reliefMm: 25,
  baseMm: 1.5,
  seaLevelPct: 0,
  invert: false,
  autoLevel: true,
  layerHeight: 0.2,
  bands: 1,
  stepped: false,
  bandColors: DEFAULT_BAND_COLORS.map((c) => [...c] as RGB),
  color: [176, 155, 96],
  frameEnabled: false,
  frameWidthMm: 3,
  frameColor: [60, 60, 60],
  mapWidthM: 4000,
  mapHeightM: 4000,
  buildings: false,
  metresPerLevel: 3,
  buildingHeightScale: 1,
  buildingColor: [130, 130, 135],
};

export const DEFAULT_LABEL_SETTINGS: LabelSettings = {
  widthMm: 34.7,
  heightMm: 12.5,
  plateMm: 1,
  textMm: 0.3,
  textStyle: "raised",
  marginXMm: 1.5,
  marginYMm: 1,
  plateColor: [37, 99, 235],
  textColor: [245, 245, 245],
};




