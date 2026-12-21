/**
 * Core-logic smoke test (run: npx tsx scripts/test-core.ts)
 * Builds synthetic images, runs all four print modes through the pipeline,
 * and validates geometry (manifoldness, z-bounds) plus STL/3MF output.
 */
import {
  autoPalette,
  collectPixels,
  mapPixelsToPalette,
  EMPTY,
  rgbToHex,
  nearestColorIndex,
  type RGB,
} from "../lib/quantize";
import { build3MF, buildProjectSettingsJson, buildSTL, buildSTLZip } from "../lib/exporters";
import {
  computeCmykStacks,
  meshPartPositions,
  processImageData,
  type ProcessedImage,
} from "../lib/pipeline";
import {
  classifyPixels,
  makeShapeSilhouette,
  shapePolygon,
  SHAPE_CATEGORIES,
} from "../lib/shapes";
import {
  makeFineShapeGrid,
  buildMaskExtrusion,
  buildShapeClippedGeometry,
  buildSnappedHeightfieldGeometry,
  shapeContourSnapper,
} from "../lib/mesh";
import { applyCurve, curveRadius } from "../lib/curve";
import {
  formatSliderValue,
  parseSliderInput,
  resolveSliderCommit,
  stepDecimals,
} from "../lib/slider";
import {
  bboxFromCenter,
  groundSizeMeters,
  latToTileY,
  lngToTileX,
  tileRangeForBbox,
  tileXToLng,
  tileYToLat,
  zoomForTargetPixels,
} from "../lib/geo";
import { decodeTerrarium, resampleBilinear } from "../lib/terrainTiles";
import {
  buildTerrainFromHeights,
  normFromElevations,
} from "../lib/terrain";
import { buildBadgeFromMasks } from "../lib/badge";
import { chamferToZero } from "../lib/textSign";
import { clearCircle, fitHole, runCentre } from "../lib/masks";
import { buildCoasterFromGrid, RELIEF_LEVELS } from "../lib/coaster";
import { buildFrame, FRAME_SHAPES } from "../lib/frame";
import { buildBox, BOX_SHAPES } from "../lib/box";
import { buildDrawers, shellFaceFrame } from "../lib/drawers";
import {
  colourMasks,
  countDesignColours,
  DECOR_FACE_LABELS,
  dominantDesignColour,
  fillEnclosedDesign,
  isLineArtDesign,
  layoutFace,
  planePoint,
  unionMask,
  type DecorFace,
} from "../lib/decor";
import { buildPinX, buildKnuckleX, buildWebX } from "../lib/hinge";
import {
  buildBuildingParts,
  buildingHeight,
  type BuildingContext,
  type BuildingFootprint,
} from "../lib/buildings";
import JSZip from "jszip";
import {
  analyzeEdges,
  checkMesh,
  checkParts,
  countFlippedFaces,
  countNonManifoldEdges,
  signedVolume,
} from "../lib/meshCheck";
import {
  buildPrintCard,
  buildSwapPlan,
  estimatePrintMinutes,
  estimatePurge,
  filamentMetres,
  formatDuration,
  gramsForVolume,
} from "../lib/printMetrics";
import { DEFAULT_PROFILE, normalizeProfile } from "../lib/printProfile";
import {
  decodeState,
  encodeState,
  MAX_STATE_CHARS,
  shareUrl,
  syncUrlState,
} from "../lib/urlState";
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
} from "../lib/stateSchema";
import {
  DEFAULT_BADGE_CFG,
  DEFAULT_BOX_CFG,
  DEFAULT_COASTER_CFG,
  DEFAULT_DRAWERS_CFG,
  DEFAULT_FRAME_CFG,
  DEFAULT_IMAGE_SETTINGS,
  DEFAULT_LABEL_SETTINGS,
  DEFAULT_TERRAIN_CFG,
  DEFAULT_TEXT_CFG,
  MAX_LABEL_ENTRIES,
  MAX_TEXT_CHARS,
  normalizeBadgeCfg,
  normalizeBoxCfg,
  normalizeCoasterCfg,
  normalizeDrawersCfg,
  normalizeFrameCfg,
  normalizeImageSettings,
  normalizeLabelEntries,
  normalizeLabelSettings,
  normalizeTerrainCfg,
  normalizeTextCfg,
  normalizeTextLine,
} from "../lib/toolSettings";

let failures = 0;
function check(cond: boolean, msg: string) {
  if (cond) {
    console.log(`  ok  - ${msg}`);
  } else {
    failures++;
    console.error(`  FAIL - ${msg}`);
  }
}


/** Distance from `o` along `d` to the first triangle of `positions`, or Infinity.
 *  Used to probe a built part's surface (e.g. the closed chest's corner chamfer). */
function rayHit(positions: number[], o: number[], d: number[]): number {
  let best = Infinity;
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const ax = positions[i],
      ay = positions[i + 1],
      az = positions[i + 2];
    const e1x = positions[i + 3] - ax,
      e1y = positions[i + 4] - ay,
      e1z = positions[i + 5] - az;
    const e2x = positions[i + 6] - ax,
      e2y = positions[i + 7] - ay,
      e2z = positions[i + 8] - az;
    const px = d[1] * e2z - d[2] * e2y;
    const py = d[2] * e2x - d[0] * e2z;
    const pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const sx = o[0] - ax,
      sy = o[1] - ay,
      sz = o[2] - az;
    const u = (sx * px + sy * py + sz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y,
      qy = sz * e1x - sx * e1z,
      qz = sx * e1y - sy * e1x;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-6 && t < best) best = t;
  }
  return best;
}

// --- Synthetic 8x8 RGBA image: 4 quadrant colors + transparent corner
const W = 8,
  H = 8;
const RED: RGB = [220, 30, 30];
const GREEN: RGB = [30, 200, 60];
const BLUE: RGB = [40, 60, 220];
const WHITE: RGB = [240, 240, 235];
const data = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    const c = x < 4 ? (y < 4 ? RED : BLUE) : y < 4 ? GREEN : WHITE;
    data[o] = Math.min(255, Math.max(0, c[0] + ((x * 7 + y * 13) % 9) - 4));
    data[o + 1] = Math.min(255, Math.max(0, c[1] + ((x * 5 + y * 11) % 9) - 4));
    data[o + 2] = Math.min(255, Math.max(0, c[2] + ((x * 3 + y * 17) % 9) - 4));
    data[o + 3] = 255;
  }
}
data[3] = 0; // transparent pixel at (0,0)
const quadImage = { data, width: W, height: H } as unknown as ImageData;

console.log("quantization:");
const palette = autoPalette(collectPixels(data), 4);
check(palette.length === 4, `autoPalette returns 4 colors (got ${palette.length})`);
console.log("  palette:", palette.map(rgbToHex).join(", "));

const targets = [RED, GREEN, BLUE, WHITE];
for (const t of targets) {
  const i = nearestColorIndex(t[0], t[1], t[2], palette);
  const p = palette[i];
  const dist = Math.abs(t[0] - p[0]) + Math.abs(t[1] - p[1]) + Math.abs(t[2] - p[2]);
  check(dist < 40, `palette has a close match for rgb(${t.join(",")}) (dist=${dist})`);
}

const grid = mapPixelsToPalette(data, palette);
check(grid.length === W * H, "grid has one entry per pixel");
check(grid[0] === EMPTY, "transparent pixel maps to EMPTY");

console.log("variable palette quantization (2, 5, 8 colors, and empty buffer):");
for (const k of [2, 5, 8]) {
  const pK = autoPalette(collectPixels(data), k);
  check(pK.length === k, `autoPalette returns ${k} colors for k=${k} (got ${pK.length})`);
  const mosaicK = processImageData(quadImage, pK, 40, 5, "mosaic");
  check(mosaicK.meshes.length === k + 1, `mosaic ${k}-color: ${k} skins + base`);
  for (const m of mosaicK.meshes) {
    const bad = countNonManifoldEdges(m.positions);
    check(bad === 0, `mosaic ${k}-color ${m.name}: manifold (${bad} bad edges)`);
  }
}
const emptyPal2 = autoPalette([], 2);
check(emptyPal2.length === 2, `autoPalette fallback on empty pixels produces 2 colors (got ${emptyPal2.length})`);
const emptyPal8 = autoPalette([], 8);
check(emptyPal8.length === 8, `autoPalette fallback on empty pixels produces 8 colors (got ${emptyPal8.length})`);

console.log("mosaic mode:");
const mosaic = processImageData(quadImage, palette, 40, 5, "mosaic");
check(mosaic.meshes.length === 5, "mosaic: 4 skins + base");
check(
  mosaic.meshes.map((m) => m.pixelCount).join(",") === "16,15,16,16,63",
  `mosaic per-color coverage 16,15,16,16 + base 63 (got ${mosaic.meshes.map((m) => m.pixelCount).join(",")})`
);
check(
  Math.abs((mosaic.mosaic?.baseTopMm ?? 0) - 4.2) < 1e-6 &&
    Math.abs((mosaic.mosaic?.topMm ?? 0) - 0.8) < 1e-6,
  `mosaic base 4.2mm + skin 0.8mm (got ${mosaic.mosaic?.baseTopMm} + ${mosaic.mosaic?.topMm})`
);
for (const m of mosaic.meshes) {
  check(m.positions.length > 0 && m.positions.length % 9 === 0, `${m.name}: positions valid`);
  const bad = countNonManifoldEdges(m.positions);
  check(bad === 0, `${m.name}: manifold (${bad} bad edges)`);
  const zs = m.positions.filter((_, i) => i % 3 === 2);
  check(
    zs.every((z) => z >= m.z0 - 1e-6 && z <= m.z1 + 1e-6),
    `${m.name}: z within [${m.z0.toFixed(1)}, ${m.z1.toFixed(1)}]`
  );
}
// Custom top thickness + base color.
{
  const custom = processImageData(
    quadImage,
    palette,
    40,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    undefined,
    0,
    { topMm: 1.2, baseColor: [10, 10, 10] }
  );
  check(
    Math.abs((custom.mosaic?.baseTopMm ?? 0) - 3.8) < 1e-6 &&
      Math.abs((custom.mosaic?.topMm ?? 0) - 1.2) < 1e-6,
    `mosaic custom skin 1.2mm (got base ${custom.mosaic?.baseTopMm} + skin ${custom.mosaic?.topMm})`
  );
  check(
    custom.meshes.length === 5 &&
      custom.meshes[4].color.join(",") === "10,10,10",
    `mosaic custom base color (got ${custom.meshes[4]?.color.join(",")})`
  );
  for (const m of custom.meshes) {
    const bad = countNonManifoldEdges(m.positions);
    check(bad === 0, `mosaic custom ${m.name}: manifold (${bad} bad edges)`);
  }
}
// Skin == full thickness: no base slab, full-height color columns.
{
  const fullSkin = processImageData(
    quadImage,
    palette,
    40,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    undefined,
    0,
    { topMm: 5 }
  );
  check(
    fullSkin.meshes.length === 4,
    `mosaic full-height skin: no base part (${fullSkin.meshes.length} parts)`
  );
  check(
    fullSkin.mosaic?.hasBase === false,
    `mosaic full-height skin: hasBase=false (got ${fullSkin.mosaic?.hasBase})`
  );
  // Border with no base falls back to Filament 1 (no base-color overlay), so
  // the mask is not exposed and the border pixels print as index 0.
  check(
    fullSkin.border === undefined,
    `mosaic full-height skin: no base-color border overlay (got ${fullSkin.border ? "some" : "none"})`
  );
  const noBaseBorder = processImageData(
    quadImage,
    palette,
    40,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    { borderMm: 3 },
    0,
    { topMm: 5 }
  );
  check(
    noBaseBorder.border === undefined,
    "mosaic full-height skin: border has no base-color overlay with a border width"
  );
  {
    // The full-rectangle border ring classified at pixel level: every ring
    // pixel must be forced to Filament 1 (index 0) in the preview grid.
    const ringCls = classifyPixels(
      8,
      8,
      { type: "rectangle", cx: 0.5, cy: 0.5, size: 1 },
      3 / (40 / 8)
    );
    if (ringCls) {
      const forcedToFilament1 = [...noBaseBorder.grid].every(
        (g, i) => ringCls[i] !== 1 || g === 0
      );
      check(
        forcedToFilament1,
        "mosaic full-height skin: border pixels print as Filament 1"
      );
    }
  }
  check(
    Math.abs((fullSkin.mosaic?.baseTopMm ?? -1) - 0) < 1e-6 &&
      Math.abs((fullSkin.mosaic?.topMm ?? 0) - 5) < 1e-6,
    `mosaic full-height skin: 0 + 5mm (got ${fullSkin.mosaic?.baseTopMm} + ${fullSkin.mosaic?.topMm})`
  );
  for (const m of fullSkin.meshes) {
    const bad = countNonManifoldEdges(m.positions);
    check(bad === 0, `mosaic full-height ${m.name}: manifold (${bad} bad edges)`);
    const zs = m.positions.filter((_, i) => i % 3 === 2);
    check(
      zs.every((z) => z >= -1e-6 && z <= 5 + 1e-6),
      `mosaic full-height ${m.name}: full 0..5 height`
    );
  }
}
// Skin thicker than the plate clamps to the full height.
{
  const clamped = processImageData(
    quadImage,
    palette,
    40,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    undefined,
    0,
    { topMm: 9 }
  );
  check(
    clamped.mosaic?.hasBase === false &&
      Math.abs((clamped.mosaic?.topMm ?? 0) - 5) < 1e-6,
    `mosaic skin > depth clamps to full height (got ${clamped.mosaic?.topMm})`
  );
  check(
    Math.abs(clamped.depthMm - 5) < 1e-6,
    `mosaic skin > depth keeps depth 5 (got ${clamped.depthMm})`
  );
}

console.log("layered (HueForge-style) mode:");
const layered = processImageData(quadImage, palette, 40, 5, "layered", 0.2);
const expectedTops = [1.2, 2.6, 3.8, 5.0];
check(
  layered.bands.every((b, i) => Math.abs(b.z1 - expectedTops[i]) < 1e-6),
  `band tops snap to layers [${layered.bands.map((b) => b.z1.toFixed(2)).join(", ")}]`
);
check(Math.abs(layered.depthMm - 5) < 1e-6, "effective depth = 5 mm");
check(
  layered.meshes.map((m) => m.pixelCount).join(",") === "63,47,32,16",
  `band coverage nests 63,47,32,16 (got ${layered.meshes.map((m) => m.pixelCount).join(",")})`
);
for (let i = 0; i < 4; i++) {
  const m = layered.meshes[i];
  const bad = countNonManifoldEdges(m.positions);
  check(bad === 0, `layered band ${i}: manifold (${bad} bad edges)`);
  const zs = m.positions.filter((_, i2) => i2 % 3 === 2);
  check(
    zs.every((z) => z >= m.z0 - 1e-6 && z <= m.z1 + 1e-6),
    `layered band ${i}: z within [${m.z0.toFixed(1)}, ${m.z1.toFixed(1)}]`
  );
}

console.log("lithophane mode:");
const GW = 16,
  GH = 16;
const gdata = new Uint8ClampedArray(GW * GH * 4);
for (let y = 0; y < GH; y++) {
  for (let x = 0; x < GW; x++) {
    const o = (y * GW + x) * 4;
    const g = x * 17; // horizontal gray gradient 0..255
    gdata[o] = g;
    gdata[o + 1] = g;
    gdata[o + 2] = g;
    gdata[o + 3] = 255;
  }
}
gdata[3] = 0; // transparent at (0,0)
const gImage = { data: gdata, width: GW, height: GH } as unknown as ImageData;
const litho = processImageData(gImage, [], 80, 4, "lithophane", 0.2, 0.8);

check(litho.meshes.length === 1, "lithophane produces a single part");
const lhGrid = litho.heights!;
check(lhGrid[0] === 0, "transparent pixel has no geometry");
check(
  Array.from(lhGrid).every(
    (h) => h === 0 || Math.abs(h / 0.2 - Math.round(h / 0.2)) < 1e-4
  ),
  "all heights snap to whole print layers"
);
const hAt = (x: number, y: number) => lhGrid[y * GW + x];
let monotone = true;
for (let x = 1; x < GW; x++) {
  if (hAt(x, 5) > hAt(x - 1, 5) + 1e-6) monotone = false;
}
check(monotone, "brighter pixels are never thicker (monotone gradient)");
check(
  Math.abs(hAt(0, 5) - 4) < 1e-4 && Math.abs(hAt(15, 5) - 0.8) < 1e-4,
  `black -> max 4.0mm, white -> min 0.8mm (got ${hAt(0, 5).toFixed(2)}, ${hAt(15, 5).toFixed(2)})`
);
{
  const lp = litho.meshes[0].positions;
  check(lp.length > 0 && lp.length % 9 === 0, "lithophane positions valid");
  const bad = countNonManifoldEdges(lp);
  check(bad === 0, `lithophane manifold (${bad} bad edges)`);
  const zs = lp.filter((_, i) => i % 3 === 2);
  check(
    zs.every((z) => z >= -1e-6 && z <= 4 + 1e-4),
    "lithophane z within [0, 4]"
  );
}

console.log("CMYK lithophane mode:");
const cmykData = new Uint8ClampedArray(5 * 1 * 4);
const setPx = (i: number, r: number, g: number, b: number, a = 255) => {
  cmykData[i * 4] = r;
  cmykData[i * 4 + 1] = g;
  cmykData[i * 4 + 2] = b;
  cmykData[i * 4 + 3] = a;
};
setPx(0, 255, 255, 255); // white
setPx(1, 0, 0, 0); // black
setPx(2, 255, 0, 0); // red
setPx(3, 128, 128, 128); // gray
setPx(4, 200, 40, 200, 0); // transparent
const cmykImage = { data: cmykData, width: 5, height: 1 } as unknown as ImageData;
const cmykOpts = { colorLayers: 4, whiteMinLayers: 2, whiteMaxLayers: 10 };
const stacks = computeCmykStacks(cmykImage, cmykOpts);

check(
  stacks.c[0] === 0 && stacks.m[0] === 0 && stacks.y[0] === 0 && stacks.w[0] === 2,
  "white pixel: no color layers, min white"
);
check(
  stacks.c[1] === 4 && stacks.m[1] === 4 && stacks.y[1] === 4 && stacks.w[1] === 10,
  "black pixel: max color layers, max white"
);
check(
  stacks.c[2] === 0 && stacks.m[2] === 4 && stacks.y[2] === 4,
  "red pixel: magenta + yellow only"
);
check(
  stacks.w[4] === 0 && stacks.c[4] + stacks.m[4] + stacks.y[4] === 0,
  "transparent pixel: no geometry"
);

const cmykProc = processImageData(cmykImage, [], 50, 5, "cmyk", 0.2, 0.8, cmykOpts);
check(cmykProc.meshes.length === 4, "CMYK produces 4 parts");
check(
  /Cyan/.test(cmykProc.meshes[0].name) && /White/.test(cmykProc.meshes[3].name),
  "part order is C, M, Y, White"
);
check(
  Math.abs(cmykProc.depthMm - 4.4) < 1e-4,
  `max height = 4.4 mm (got ${cmykProc.depthMm.toFixed(2)})`
);
check(
  cmykProc.meshes[0].pixelCount === 2,
  `cyan part covers black+gray = 2 pixels (got ${cmykProc.meshes[0].pixelCount})`
);
check(
  cmykProc.meshes[3].pixelCount === 4,
  `white part covers all 4 opaque pixels (got ${cmykProc.meshes[3].pixelCount})`
);
for (const m of cmykProc.meshes) {
  const bad = countNonManifoldEdges(m.positions);
  check(bad === 0, `${m.name}: manifold (${bad} bad edges)`);
}
const prev = cmykProc.cmykPreview!;
check(
  prev[0] > prev[4],
  `backlit preview: white pixel brighter than black (${prev[0]} vs ${prev[4]})`
);

console.log("smoothed surface mode:");

const lithoSmooth = processImageData(
  gImage,
  [],
  80,
  4,
  "lithophane",
  0.2,
  0.8,
  undefined,
  true
);
{
  const lp = lithoSmooth.meshes[0].positions;
  check(lp.length > 0 && lp.length % 9 === 0, "smooth lithophane positions valid");
  const bad = countNonManifoldEdges(lp);
  check(bad === 0, `smooth lithophane manifold (${bad} bad edges)`);
  const zs = lp.filter((_, i) => i % 3 === 2);
  check(
    zs.every((z) => z >= -1e-6 && z <= 4 + 1e-4),
    "smooth lithophane z within [0, 4]"
  );
  // interpolated surface volume should be close to the stepped column volume
  let columnVol = 0;
  for (let i = 0; i < lhGrid.length; i++) columnVol += lhGrid[i] * 25;
  const v = signedVolume(lp);
  check(
    Math.abs(v - columnVol) < 0.12 * columnVol,
    `smooth lithophane volume sane (${v.toFixed(0)} vs stepped ${columnVol.toFixed(0)})`
  );
}

const cmykSmooth = processImageData(
  cmykImage,
  [],
  50,
  5,
  "cmyk",
  0.2,
  0.8,
  cmykOpts,
  true
);
check(
  cmykSmooth.meshes.length === 4,
  "smooth CMYK produces 4 parts"
);
for (const m of cmykSmooth.meshes) {
  const bad = countNonManifoldEdges(m.positions);
  check(bad === 0, `smooth CMYK ${m.name}: manifold (${bad} bad edges)`);
}

console.log("shapes:");
// circle, size 100%, centered, 1px border on an 8x8 grid
const cls = classifyPixels(
  8,
  8,
  { type: "circle", cx: 0.5, cy: 0.5, size: 1 },
  1
);
check(cls !== null, "circle shape produces a classification");
check(cls![4 * 8 + 4] === 2, "circle: center pixel is inside");
check(cls![4] === 1, "circle: boundary pixel is border");
check(cls![7 * 8 + 7] === 0, "circle: corner pixel is outside");
{
  let n0 = 0,
    n1 = 0,
    n2 = 0;
  for (const c of cls!) {
    if (c === 0) n0++;
    else if (c === 1) n1++;
    else n2++;
  }
  check(n0 + n1 + n2 === 64, "classification covers all pixels");
  check(n1 > 0, `border ring exists (${n1} px)`);
  check(n2 > n1 && n2 > n0, `inside dominates (${n2} in, ${n0} out)`);
}

// shape sanity: centers inside (crescent moon's center is carved out, so
// check a point on its left limb instead), corners outside
for (const t of [
  "triangle",
  "hexagon",
  "heart",
  "star",
  "diamond",
  "cross",
  "tree",
  "snowflake",
  "stocking",
  "bell",
  "gingerbread-man",
  "gingerbread-woman",
  "pumpkin",
  "ghost",
  "bat",
  "leaf",
  "maple",
  "acorn",
  "egg",
  "bunny",
  "flower",
  "tulip",
  "butterfly",
  "shamrock",
  "sun",
  "shell",
  "starfish",
] as const) {
  const c = classifyPixels(16, 16, { type: t, cx: 0.5, cy: 0.5, size: 1 }, 0)!;
  check(c[8 * 16 + 8] === 2, `${t}: center inside`);
  check(c[0] === 0, `${t}: corner outside`);
}
{
  // crescent moon: the middle is carved out, so the left limb is solid
  const c = classifyPixels(
    16,
    16,
    { type: "moon", cx: 0.5, cy: 0.5, size: 1 },
    0
  )!;
  check(c[8 * 16 + 2] === 2, "moon: left limb inside");
  check(c[8 * 16 + 8] === 0, "moon: center carved out");
  check(c[0] === 0, "moon: corner outside");
}
{
  // square on a wide grid: far side is outside the shape
  const c = classifyPixels(32, 16, { type: "square", cx: 0.5, cy: 0.5, size: 1 }, 0)!;
  check(c[8 * 32 + 8] === 2, "square: center inside");
  check(c[8 * 32 + 0] === 0, "square: far side outside");
}
{
  // star: the concave notch between two points is outside the shape
  // (needs a fine grid so rounding does not slip back inside)
  const S = 128;
  const star = classifyPixels(S, S, { type: "star", cx: 0.5, cy: 0.5, size: 1 }, 0)!;
  const a = (Math.PI / 2) + (Math.PI / 5); // angle of first inner vertex
  const r = 0.42 * 1.25; // just past the inner vertex radius
  const px = Math.round(S / 2 + r * Math.cos(a) * (S / 2));
  const py = Math.round(S / 2 - r * Math.sin(a) * (S / 2));
  check(star[py * S + px] === 0, "star: inner notch is outside");
}

// outline sanity for every picker shape: the polygon must be simple (no
// crossing or doubled-back edges) and must never enclose background pixels.
// An arc sampled the wrong way round loops back through the shape's interior,
// which the even-odd fill then carves out as a hole — the bug that produced
// cut-outs in the gingerbread head, pumpkin stem, bell knob, ghost sides,
// acorn cap, shamrock stem and moon horns. Regression test for those.
{
  /** Segments sharing an interior point: a proper crossing, or a collinear
   *  overlap longer than EPS (the doubled-back-edge case). */
  const segsMeet = (
    a: [number, number],
    b: [number, number],
    c: [number, number],
    d: [number, number]
  ): boolean => {
    const d1x = b[0] - a[0];
    const d1y = b[1] - a[1];
    const d2x = d[0] - c[0];
    const d2y = d[1] - c[1];
    const denom = d1x * d2y - d1y * d2x;
    if (Math.abs(denom) > 1e-12) {
      const t = ((c[0] - a[0]) * d2y - (c[1] - a[1]) * d2x) / denom;
      const u = ((c[0] - a[0]) * d1y - (c[1] - a[1]) * d1x) / denom;
      return t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9;
    }
    const len1 = Math.hypot(d1x, d1y);
    if (len1 < 1e-9) return false;
    if (Math.abs((c[0] - a[0]) * d1y - (c[1] - a[1]) * d1x) / len1 > 1e-9) {
      return false; // parallel but not collinear
    }
    const ux = d1x / len1;
    const uy = d1y / len1;
    const proj = (p: [number, number]) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
    const lo = Math.max(0, Math.min(proj(c), proj(d)));
    const hi = Math.min(len1, Math.max(proj(c), proj(d)));
    return hi - lo > 1e-9;
  };

  const types = new Set<string>();
  for (const cat of SHAPE_CATEGORIES) {
    for (const s of cat.shapes) types.add(s.type);
  }
  const crossing: string[] = [];
  const holed: string[] = [];
  for (const t of types) {
    const poly = shapePolygon(t as Parameters<typeof shapePolygon>[0]);
    if (!poly) continue;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        // skip edges that share a vertex
        if ((j + 1) % n === i || (i + 1) % n === j) continue;
        if (segsMeet(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) {
          crossing.push(`${t} e${i}xe${j}`);
        }
      }
    }
    // Rasterize at 0.82 size so the shape sits inside a background ring, then
    // flood-fill the background from the frame (8-connected, so diagonal
    // pinches don't count) — anything unreachable is an enclosed hole.
    const S = 128;
    const cls = classifyPixels(
      S,
      S,
      { type: t as Parameters<typeof shapePolygon>[0], cx: 0.5, cy: 0.5, size: 0.82 },
      0
    )!;
    const seen = new Uint8Array(S * S);
    const stack: number[] = [];
    const push = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const k = y * S + x;
      if (seen[k] || cls[k] !== 0) return;
      seen[k] = 1;
      stack.push(k);
    };
    for (let x = 0; x < S; x++) {
      push(x, 0);
      push(x, S - 1);
    }
    for (let y = 0; y < S; y++) {
      push(0, y);
      push(S - 1, y);
    }
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % S;
      const y = (k / S) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) push(x + dx, y + dy);
      }
    }
    let trapped = 0;
    for (let k = 0; k < S * S; k++) {
      if (cls[k] === 0 && !seen[k]) trapped++;
    }
    if (trapped > 0) holed.push(`${t} (${trapped}px)`);
  }
  check(
    crossing.length === 0,
    `shape outlines never self-cross (${types.size} shapes` +
      (crossing.length ? `, bad: ${crossing.join(", ")}` : "") +
      ")"
  );
  check(
    holed.length === 0,
    `shape outlines carve no holes (${types.size} shapes` +
      (holed.length ? `, bad: ${holed.join(", ")}` : "") +
      ")"
  );
}

// pipeline integration: circle mask + border on the quadrant mosaic
const shapedMosaic = processImageData(
  quadImage,
  palette,
  40,
  5,
  "mosaic",
  0.2,
  0.8,
  undefined,
  false,
  { shape: { type: "circle", cx: 0.5, cy: 0.5, size: 1 }, borderMm: 5 }
);
check(
  shapedMosaic.filledPixels < 63,
  `circle mask removes pixels (${shapedMosaic.filledPixels}/63 filled)`
);
{
  // every non-empty pixel is inside or border; mosaic border prints in base
  let borderPxCount = 0;
  for (let i = 0; i < shapedMosaic.grid.length; i++) {
    if (shapedMosaic.grid[i] !== EMPTY && cls![i] === 1) borderPxCount++;
  }
  check(borderPxCount > 0, "mosaic: border pixels present");
  check(
    !!shapedMosaic.border && shapedMosaic.border.mask.some((m) => m === 1),
    "mosaic: border mask exposed for the base-color preview"
  );
  check(
    (shapedMosaic.border?.color ?? []).join(",") ===
      shapedMosaic.meshes[shapedMosaic.meshes.length - 1].color.join(","),
    "mosaic: border color matches the base part"
  );
  for (const m of shapedMosaic.meshes) {
    const bad = countNonManifoldEdges(m.positions);
    check(bad === 0, `shaped mosaic ${m.name}: manifold (${bad} bad edges)`);
  }
}

// border on Full (no shape): the frame around the image edges must change
// the mesh in every mode (regression: the border silently did nothing when
// shape was undefined because no fine grid was built).
{
  for (const mode of ["mosaic", "layered", "lithophane", "cmyk"] as const) {
    const noBorder = processImageData(
      quadImage,
      palette,
      40,
      5,
      mode,
      0.2,
      0.8,
      { colorLayers: 4, whiteMinLayers: 2, whiteMaxLayers: 10 },
      false,
      { borderMm: 0 },
      0,
      mode === "mosaic" ? { topMm: 0.8 } : undefined
    );
    const withBorder = processImageData(
      quadImage,
      palette,
      40,
      5,
      mode,
      0.2,
      0.8,
      { colorLayers: 4, whiteMinLayers: 2, whiteMaxLayers: 10 },
      false,
      { borderMm: 3 },
      0,
      mode === "mosaic" ? { topMm: 0.8 } : undefined
    );
    const differs = noBorder.meshes.some(
      (m, i) => m.positions.length !== withBorder.meshes[i].positions.length
    );
    check(differs, `${mode}: border on Full changes the mesh`);
    for (const m of withBorder.meshes) {
      // Holes are the real defect (open boundary); 4-way diagonal "saddles"
      // are tolerated point contacts, same as the adversarial sweep below.
      const { holes, bad } = analyzeEdges(m.positions);
      check(
        holes === 0 && bad === 0,
        `Full+border ${mode} ${m.name}: no holes/broken topology (holes=${holes} bad=${bad})`
      );
    }
  }
}

// lithophane with heart mask: outside pixels are empty, manifold
const shapedLitho = processImageData(
  gImage,
  [],
  80,
  4,
  "lithophane",
  0.2,
  0.8,
  undefined,
  false,
  { shape: { type: "heart", cx: 0.5, cy: 0.5, size: 1 } }
);
check(
  shapedLitho.filledPixels < 256,
  `heart mask removes lithophane pixels (${shapedLitho.filledPixels}/256 filled)`
);
{
  const bad = countNonManifoldEdges(shapedLitho.meshes[0].positions);
  check(bad === 0, `heart lithophane manifold (${bad} bad edges)`);
}

// smooth silhouette: shape edges follow the true geometry, not a pixel
// staircase
{
  // circle mosaic: no mesh vertex may protrude outside the true circle, and
  // a good number of vertices must sit exactly on it (blocky approximations
  // put vertices up to ~0.5px outside and only corners near the boundary)
  const shaped = processImageData(
    quadImage,
    palette,
    40,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    { shape: { type: "circle", cx: 0.5, cy: 0.5, size: 1 } }
  );
  const ps = 40 / 8; // pixel size, mm
  const rmm = 4 * ps; // circle radius in mm
  let maxOut = 0;
  let onCircle = 0;
  const seen = new Set<string>();
  for (const m of shaped.meshes) {
    for (let i = 0; i < m.positions.length; i += 3) {
      const X = m.positions[i];
      const Y = m.positions[i + 1];
      const k = X.toFixed(4) + "," + Y.toFixed(4);
      if (seen.has(k)) continue;
      seen.add(k);
      const d = Math.hypot(X - 4 * ps, 8 * ps - Y - 4 * ps);
      maxOut = Math.max(maxOut, d - rmm);
      if (Math.abs(d - rmm) < 0.05 * ps) onCircle++;
    }
  }
  check(
    maxOut <= 0.2 * ps,
    `circle silhouette never protrudes the true circle (max ${maxOut.toFixed(3)}mm, tol ${(0.2 * ps).toFixed(2)}mm)`
  );
  check(onCircle >= 16, `circle silhouette follows the curve (${onCircle} vertices on the boundary)`);
}

// sharp and concave shapes stay manifold through the pipeline
for (const t of ["triangle", "hexagon", "star", "heart"] as const) {
  const proc = processImageData(
    quadImage,
    palette,
    40,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    { shape: { type: t, cx: 0.5, cy: 0.5, size: 1 } }
  );
  for (const m of proc.meshes) {
    const bad = countNonManifoldEdges(m.positions);
    check(bad === 0, `${t} mosaic ${m.name}: manifold (${bad} bad edges)`);
  }
  // lithophane (smooth relief path) too
  const litho = processImageData(
    gImage,
    [],
    80,
    4,
    "lithophane",
    0.2,
    0.8,
    undefined,
    true,
    { shape: { type: t, cx: 0.5, cy: 0.5, size: 1 } }
  );
  const bad = countNonManifoldEdges(litho.meshes[0].positions);
  check(bad === 0, `${t} smooth lithophane: manifold (${bad} bad edges)`);
}

// adversarial geometry sweep: random noise images, random shapes/positions,
// all print modes and both relief modes. Every part of every plate must stay
// manifold (no boundary/over-connected edges) — this is what catches pinches,
// z-saddle corners and degenerate fine cells at shape edges.
console.log("randomised plate sweep:");
{
  let rng = 987654321;
  const rnd = () =>
    (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const shapeTypes = [
    "circle",
    "triangle",
    "hexagon",
    "star",
    "heart",
    "square",
    "diamond",
    "cross",
    "tree",
    "snowflake",
    "stocking",
    "bell",
    "gingerbread-man",
    "gingerbread-woman",
    "pumpkin",
    "ghost",
    "bat",
    "leaf",
    "maple",
    "acorn",
    "egg",
    "bunny",
    "flower",
    "tulip",
    "butterfly",
    "shamrock",
    "sun",
    "shell",
    "starfish",
    "moon",
  ] as const;
  const modes = ["mosaic", "layered", "lithophane", "cmyk"] as const;
  const sweepPalette: RGB[] = [
    [30, 30, 30],
    [200, 40, 40],
    [40, 200, 60],
    [240, 240, 235],
  ];
  let configs = 0;
  let badMeshes = 0;
  for (let iter = 0; iter < 24; iter++) {
    const W = 8 + Math.floor(rnd() * 32);
    const H = 8 + Math.floor(rnd() * 32);
    const pixels = new Uint8ClampedArray(W * H * 4);
    const transparency = rnd();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        pixels[o] = rnd() * 255;
        pixels[o + 1] = rnd() * 255;
        pixels[o + 2] = rnd() * 255;
        // mix opaque, checkerboard cut-outs and scattered transparent pixels
        pixels[o + 3] =
          transparency < 0.2
            ? (x + y) % 2
              ? 255
              : 0
            : transparency < 0.4
              ? rnd() < 0.15
                ? 0
                : 255
              : 255;
      }
    }
    const image = { data: pixels, width: W, height: H } as unknown as ImageData;
    const type = shapeTypes[Math.floor(rnd() * shapeTypes.length)];
    const mode = modes[Math.floor(rnd() * modes.length)];
    const smooth = rnd() < 0.5;
    const curve = rnd() < 0.25 ? rnd() * 180 : 0;
    const border = rnd() < 0.4 ? rnd() * 3 : 0;
    configs++;
    const proc = processImageData(
      image,
      sweepPalette,
      100,
      5,
      mode,
      0.2,
      0.8,
      { colorLayers: 4, whiteMinLayers: 2, whiteMaxLayers: 10 },
      smooth,
      {
        shape: {
          type,
          cx: 0.15 + rnd() * 0.7,
          cy: 0.15 + rnd() * 0.7,
          size: 0.3 + rnd() * 1.1,
        },
        borderMm: border,
      },
      curve
    );
    for (const m of proc.meshes) {
      // Real defects = holes (boundary edges) or genuinely broken topology.
      // Vertical 4-way "saddle" edges (two diagonal cells touching at a point)
      // are tolerated: zero-volume, slicer-auto-repaired, and always present
      // in the per-pixel builder.
      const { holes, bad, saddles } = analyzeEdges(m.positions);
      if (holes > 0 || bad > 0) {
        badMeshes++;
        if (badMeshes <= 3) {
          console.error(
            `  FAIL - sweep ${iter} (${type} ${mode} smooth=${smooth} curve=${curve.toFixed(0)} border=${border.toFixed(1)} ${W}x${H}) ${m.name}: holes=${holes} bad=${bad} saddles=${saddles}`
          );
        }
      }
      if (!m.positions.every(Number.isFinite)) {
        badMeshes++;
        console.error(`  FAIL - sweep ${iter} ${m.name}: non-finite coordinates`);
      }
    }
  }
  check(badMeshes === 0, `${configs} randomised plates are manifold (${badMeshes} bad meshes)`);
}

// Run-merge T-junctions: merged top/bottom face runs must never skip a fine
// vertex that a wall uses. A grid-aligned silhouette (no snapped corners to
// force column breaks) with per-pixel z variation used to merge runs across
// fine cells whose z-step / silhouette walls are emitted per fine cell,
// leaving T-junction boundary edges — slicers report those as non-manifold
// and Bambu Studio shows a repair prompt, for every shape except "full"
// (which never uses the merged builder). Regression for that report.
console.log("run-merge T-junction regression (grid-aligned shape):");
{
  const mk = (z1: (x: number, y: number) => number): number[] => {
    const gw = 4,
      gh = 2,
      ps = 10;
    const z0s = new Float32Array(gw * gh);
    const z1s = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) z1s[y * gw + x] = z1(x, y);
    }
    const fine = makeFineShapeGrid(
      makeShapeSilhouette({ type: "square", cx: 0.5, cy: 0.5, size: 1 }, gw, gh),
      gw,
      gh,
      4
    );
    return buildShapeClippedGeometry(z0s, z1s, gw, gh, ps, fine, false, null, null);
  };
  for (const [label, geom] of [
    ["uniform z", mk(() => 5)],
    ["z-step bands", mk((_x, y) => (y === 0 ? 5 : 3))],
  ] as [string, number[]][]) {
    const { holes, bad } = analyzeEdges(geom);
    check(
      holes === 0 && bad === 0,
      `shape-clipped ${label}: runs keep every wall vertex (holes=${holes} bad=${bad})`
    );
  }

  // Pipeline level: a perfectly grid-aligned square on a noisy image used to
  // leave hundreds to thousands of T-junction edges in every mode but mosaic.
  {
    const GW2 = 24,
      GH2 = 18;
    let rng = 24680;
    const rnd = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const px = new Uint8ClampedArray(GW2 * GH2 * 4);
    for (let i = 0; i < GW2 * GH2; i++) {
      const o = i * 4;
      px[o] = rnd() * 255;
      px[o + 1] = rnd() * 255;
      px[o + 2] = rnd() * 255;
      px[o + 3] = 255;
    }
    const img = { data: px, width: GW2, height: GH2 } as unknown as ImageData;
    const pal: RGB[] = autoPalette(collectPixels(px), 4);
    for (const mode of ["mosaic", "layered", "lithophane", "cmyk"] as const) {
      const proc = processImageData(
        img,
        pal,
        100,
        5,
        mode,
        0.2,
        0.8,
        { colorLayers: 4, whiteMinLayers: 2, whiteMaxLayers: 10 },
        false,
        { shape: { type: "square", cx: 0.5, cy: 0.5, size: 1 }, borderMm: 0 }
      );
      let holes = 0,
        bad = 0;
      for (const m of proc.meshes) {
        const r = analyzeEdges(m.positions);
        holes += r.holes;
        bad += r.bad;
      }
      check(
        holes === 0 && bad === 0,
        `grid-aligned square ${mode}: runs keep every wall vertex (holes=${holes} bad=${bad})`
      );
    }
  }
}

// 1-pixel checkerboard dithering (most 8/16-bit game art) is the worst case
// for per-colour diagonal contacts: two same-colour cells touching only at a
// corner leave a four-way point-contact edge, which Bambu Studio refuses
// instead of repairing. The pinch fill must run to convergence — with a fixed
// two passes thousands of contacts survive on real dithered art (measured on
// a 512 px 4-colour mosaic).
console.log("checkerboard dither pinch regression:");
{
  // A PERTURBED checkerboard: real dithered art is never a clean alternation
  // (quantisation and region junctions break it), and those defects are what
  // stop the pinch fill from cascading — measured 73 point-contact edges per
  // 32x32 plate (146 across its parts) and 1036 at 64x64 with the old
  // two-pass fill.
  const Wc = 32,
    Hc = 32;
  const cpx = new Uint8ClampedArray(Wc * Hc * 4);
  for (let y = 0; y < Hc; y++) {
    for (let x = 0; x < Wc; x++) {
      const o = (y * Wc + x) * 4;
      const even =
        (((x + y) % 2) ^
          ((Math.imul(x * 31 + y * 17, 2654435761) >>> 28) & 1)) === 0;
      cpx[o] = cpx[o + 1] = cpx[o + 2] = even ? 250 : 10;
      cpx[o + 3] = 255;
    }
  }
  const cimg = { data: cpx, width: Wc, height: Hc } as unknown as ImageData;
  const cpal: RGB[] = [
    [10, 10, 10],
    [250, 250, 250],
    [120, 40, 40],
    [40, 90, 160],
  ];
  const proc = processImageData(
    cimg,
    cpal,
    60,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    { shape: { type: "square", cx: 0.5, cy: 0.5, size: 0.8 }, borderMm: 0 }
  );
  let worst = 0;
  for (const m of proc.meshes) {
    const { holes, bad, saddles } = analyzeEdges(m.positions);
    worst = Math.max(worst, holes + bad + saddles);
  }
  check(
    worst === 0,
    `1-px checkerboard mosaic has no point-contact edges (worst=${worst})`
  );
}

// Edge-band dither absorption: the outer wall shows one colour column per
// boundary pixel, so a dithered outline turns the wall into a barcode of
// sub-millimetre colour columns that no slicer can print faithfully (it reads
// as a shattered edge). Runs shorter than a printable length must be absorbed
// into their neighbour, while interior pixels keep their exact colours.
console.log("edge-band dither absorption:");
{
  const S = 32;
  const epx = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const o = (y * S + x) * 4;
      const even =
        ((((x + y) % 2) ^
          ((Math.imul(x * 31 + y * 17, 2654435761) >>> 28) & 1)) === 0);
      epx[o] = epx[o + 1] = epx[o + 2] = even ? 250 : 10;
      epx[o + 3] = 255;
    }
  }
  const eimg = { data: epx, width: S, height: S } as unknown as ImageData;
  const epal: RGB[] = [
    [10, 10, 10],
    [250, 250, 250],
    [120, 40, 40],
    [40, 90, 160],
  ];
  const proc = processImageData(
    eimg,
    epal,
    60,
    5,
    "mosaic",
    0.2,
    0.8,
    undefined,
    false,
    { shape: { type: "square", cx: 0.5, cy: 0.5, size: 0.8 }, borderMm: 0 }
  );
  const g = proc.grid;
  const minRun = Math.max(2, Math.round(1.4 / proc.pixelSizeMm));
  let mL = -1,
    mR = -1,
    mT = -1,
    mB = -1;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (g[y * S + x] === EMPTY) continue;
      if (mL < 0 || x < mL) mL = x;
      if (x > mR) mR = x;
      if (mT < 0 || y < mT) mT = y;
      if (y > mB) mB = y;
    }
  }
  const wallRuns = (get: (k: number) => number, from: number, to: number): number[] => {
    const lens: number[] = [];
    let last = -1,
      cur = 0;
    for (let k = from; k <= to; k++) {
      const c = get(k);
      if (c === EMPTY) continue;
      if (c === last) cur++;
      else {
        if (cur) lens.push(cur);
        last = c;
        cur = 1;
      }
    }
    if (cur) lens.push(cur);
    return lens;
  };
  const edges = [
    wallRuns((k) => g[k * S + mL], mT, mB),
    wallRuns((k) => g[k * S + mR], mT, mB),
    wallRuns((k) => g[mT * S + k], mL, mR),
    wallRuns((k) => g[mB * S + k], mL, mR),
  ];
  const shortRuns = edges.flat().filter((l) => l < minRun).length;
  const totalRuns = edges.reduce((a, e) => a + e.length, 0);
  check(
    shortRuns === 0,
    `wall has no unprintably short colour runs (${shortRuns} runs < ${minRun}px, was 28)`
  );
  check(
    totalRuns <= 26,
    `dithered outline collapses into few wall colour runs (${totalRuns}, was 54)`
  );
}

// Border ring: the ring must be classified per fine cell against the true
// shape distance — reaching exactly out to the smooth silhouette (no ragged
// interior band short of the edge, the reported "outside edge gaps") — and
// its inner edge must be snapped onto the shape's inward offset (no pixel
// staircase). Verified against the real mesh geometry of every print mode:
//  - coverage: every fine cell inside the silhouette (clear of the outline)
//    carries material from at least one part, and the ring band belongs to
//    exactly the border part(s) of the mode;
//  - relief: in lithophane mode the ring band is the full max thickness;
//  - smoothness: every vertex straddling the ring's inner contour sits
//    exactly on the true offset circle.
console.log("border ring (fine cells, smooth inner edge):");
{
  const BW = 48,
    BH = 48;
  let rng = 13579;
  const rnd = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const bpx = new Uint8ClampedArray(BW * BH * 4);
  for (let i = 0; i < BW * BH; i++) {
    const o = i * 4;
    bpx[o] = rnd() * 255;
    bpx[o + 1] = rnd() * 255;
    bpx[o + 2] = rnd() * 255;
    bpx[o + 3] = 255;
  }
  const noiseImage = { data: bpx, width: BW, height: BH } as unknown as ImageData;
  const borderPalette: RGB[] = [
    [30, 30, 30],
    [200, 40, 40],
    [40, 200, 60],
    [240, 240, 235],
  ];
  const shape = { type: "circle" as const, cx: 0.5, cy: 0.5, size: 1 };
  const borderMm = 3.5;
  const widthMm = 48; // 1mm pixels -> border ring is 3.5 fine-ish pixels wide
  const pixelSize = widthMm / BW;
  const borderPx = borderMm / pixelSize;
  const sub = 4;
  const fine = makeFineShapeGrid(makeShapeSilhouette(shape, BW, BH), BW, BH, sub);
  const fw = fine.fw,
    fh = fine.fh;
  const cpx = 0.5 * BW,
    cpy = 0.5 * BH,
    R = 0.5 * Math.min(BW, BH);
  const radiusPx = (cx: number, cy: number): number =>
    Math.hypot(cx - cpx, cy - cpy);

  for (const mode of ["mosaic", "layered", "lithophane", "cmyk"] as const) {
    const proc = processImageData(
      noiseImage,
      borderPalette,
      widthMm,
      5,
      mode,
      0.2,
      0.8,
      { colorLayers: 4, whiteMinLayers: 2, whiteMaxLayers: 10 },
      false,
      { shape, borderMm }
    );

    // Rasterize every part's flat (equal-z) faces onto the fine cells to get
    // per-cell part coverage and the union's top height.
    const partMask = new Uint8Array(fw * fh); // bitmask of parts covering a cell
    const topZ = new Float32Array(fw * fh);
    const inTri = (
      ax: number, ay: number,
      bx: number, by: number,
      cx: number, cy: number,
      px: number, py: number
    ): boolean => {
      const d = (by - ay) * (cx - ax) - (bx - ax) * (cy - ay);
      if (Math.abs(d) < 1e-12) return false;
      const w1 = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / d;
      const w2 = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / d;
      const w0 = 1 - w1 - w2;
      return w0 >= -1e-9 && w1 >= -1e-9 && w2 >= -1e-9;
    };
    for (let k = 0; k < proc.meshes.length; k++) {
      const m = proc.meshes[k];
      for (let t = 0; t + 8 < m.positions.length; t += 9) {
        // mesh (mm, Y up) -> image pixel coords (row 0 at top) to match the
        // fine cell centers
        const ax = m.positions[t] / pixelSize,
          ay = BH - m.positions[t + 1] / pixelSize,
          az = m.positions[t + 2];
        const bx = m.positions[t + 3] / pixelSize,
          by = BH - m.positions[t + 4] / pixelSize,
          bz = m.positions[t + 5];
        const cx = m.positions[t + 6] / pixelSize,
          cy = BH - m.positions[t + 7] / pixelSize,
          cz = m.positions[t + 8];
        // only flat (top/bottom) faces say anything about XY coverage
        if (!(Math.abs(az - bz) < 1e-9 && Math.abs(bz - cz) < 1e-9)) continue;
        const minX = Math.min(ax, bx, cx),
          maxX = Math.max(ax, bx, cx);
        const minY = Math.min(ay, by, cy),
          maxY = Math.max(ay, by, cy);
        const fx0 = Math.max(0, Math.floor(minX * sub - 0.5));
        const fx1 = Math.min(fw - 1, Math.ceil(maxX * sub));
        const fy0 = Math.max(0, Math.floor(minY * sub - 0.5));
        const fy1 = Math.min(fh - 1, Math.ceil(maxY * sub));
        for (let fy = fy0; fy <= fy1; fy++) {
          for (let fx = fx0; fx <= fx1; fx++) {
            const px = (fx + 0.5) / sub;
            const py = (fy + 0.5) / sub;
            if (!inTri(ax, ay, bx, by, cx, cy, px, py)) continue;
            const i = fy * fw + fx;
            partMask[i] |= 1 << k;
            if (az > topZ[i]) topZ[i] = az;
          }
        }
      }
    }

    let uncovered = 0; // union gaps: real holes in the combined plate
    let wrongRing = 0; // ring band not owned by the mode's border part(s)
    let wrongRingZ = 0; // lithophane: ring band not at max thickness
    let wrongInterior = 0; // mosaic: interior cell not covered by base + exactly one skin
    // Mosaic is stacked: the last part is the base slab, parts 0..N-1 are skins.
    // The base owns the full-height border ring; skins own no ring.
    const mosaicBaseBit = mode === "mosaic" ? 1 << (proc.meshes.length - 1) : 0;
    const ringOwnerMask =
      mode === "cmyk" ? 0b1111 : mode === "mosaic" ? mosaicBaseBit : 1;
    for (let fy = 0; fy < fh; fy++) {
      for (let fx = 0; fx < fw; fx++) {
        const i = fy * fw + fx;
        if (!fine.inside[i]) continue;
        const px = (fx + 0.5) / sub;
        const py = (fy + 0.5) / sub;
        const edgeDist = R - radiusPx(px, py); // distance to the circle
        if (edgeDist < 2 / sub) continue; // too close to the outline
        const isRing = edgeDist <= borderPx;
        // skip the contour straddle band on both sides: the snapped edge
        // distorts the boundary cells' quads, so cell-center rasterisation
        // is not meaningful there
        if (isRing && edgeDist > borderPx - 2 / sub) continue;
        if (!isRing && edgeDist < borderPx + 2 / sub) continue;
        const mask = partMask[i];
        if (mask === 0) {
          uncovered++;
          continue;
        }
        if (isRing) {
          if (mode === "mosaic") {
            // Ring band: base slab only (full height, base color).
            if (mask !== ringOwnerMask) wrongRing++;
          } else {
            if (mask !== ringOwnerMask) wrongRing++;
          }
          if (mode === "lithophane" && Math.abs(topZ[i] - 5) > 1e-6) {
            wrongRingZ++;
          }
        } else if (mode === "mosaic") {
          // Interior: base bit + exactly one skin bit.
          const skins = mask & ~mosaicBaseBit;
          if (!(mask & mosaicBaseBit) || (skins & (skins - 1)) !== 0 || skins === 0) {
            wrongInterior++;
          }
        }
      }
    }
    check(
      uncovered === 0,
      `${mode}: no gaps in the combined plate (${uncovered} uncovered fine cells)`
    );
    check(
      wrongRing === 0,
      `${mode}: border ring band owned by the border part(s) (${wrongRing} wrong cells)`
    );
    if (mode === "lithophane") {
      check(
        wrongRingZ === 0,
        `lithophane: border ring band is full max thickness (${wrongRingZ} wrong cells)`
      );
    }
    if (mode === "mosaic") {
      check(
        wrongInterior === 0,
        `mosaic: interior cells covered by base + exactly one skin (${wrongInterior} wrong cells)`
      );
    }

    // Smooth inner edge: every vertex whose 2x2 neighbourhood straddles the
    // ring contour is emitted exactly on the true offset circle.
    let straddle = 0;
    let onContour = 0;
    const meshVertices = new Set<string>();
    for (const m of proc.meshes) {
      for (let t = 0; t < m.positions.length; t += 3) {
        meshVertices.add(
          m.positions[t].toFixed(5) + "," + m.positions[t + 1].toFixed(5)
        );
      }
    }
    for (let vy = 0; vy <= fh; vy++) {
      for (let vx = 0; vx <= fw; vx++) {
        const px = vx / sub;
        const py = vy / sub;
        const d = R - radiusPx(px, py);
        if (Math.abs(d - borderPx) > 1.5 / sub) continue;
        let ringIn = 0;
        let total = 0;
        for (let oy = -1; oy <= 0; oy++) {
          for (let ox = -1; ox <= 0; ox++) {
            const fx = vx + ox;
            const fy = vy + oy;
            if (fx < 0 || fy < 0 || fx >= fw || fy >= fh) continue;
            const i = fy * fw + fx;
            if (!fine.inside[i]) continue;
            total++;
            if (R - radiusPx((fx + 0.5) / sub, (fy + 0.5) / sub) <= borderPx) {
              ringIn++;
            }
          }
        }
        if (!(ringIn > 0 && ringIn < total)) continue;
        // radial projection of the grid vertex onto the offset circle
        const pr = radiusPx(px, py);
        const targetR = R - borderPx;
        const tx = cpx + ((px - cpx) / pr) * targetR;
        const ty = cpy + ((py - cpy) / pr) * targetR;
        straddle++;
        if (
          meshVertices.has(
            (tx * pixelSize).toFixed(5) + "," + ((BH - ty) * pixelSize).toFixed(5)
          )
        ) {
          onContour++;
        }
      }
    }
    check(
      straddle > 8 && onContour === straddle,
      `${mode}: every ring-boundary vertex sits on the true offset circle (${onContour}/${straddle})`
    );
  }
}

console.log("curvature:");
// radius math
check(curveRadius(100, 0) === Infinity, "flat -> infinite radius");
check(
  Math.abs(curveRadius(100, 180) - 100 / Math.PI) < 1e-9,
  "180deg -> R = width / pi"
);

// transform math: single vertex checks via a tiny synthetic mesh
{
  // 1x1 pixel cell, pixelSize 10, top face at z=2
  const pos = [
    0, 0, 2, 10, 0, 2, 10, 10, 2,
    0, 0, 2, 10, 10, 2, 0, 10, 2,
    5, 5, 2, 5, 0, 2, 5, 10, 2, // center column: checks the radial mapping
  ];
  applyCurve(pos, 10, 180);
  const R = 10 / Math.PI;
  // bed placement: min Z = 0
  let minZ = Infinity;
  for (let i = 2; i < pos.length; i += 3) minZ = Math.min(minZ, pos[i]);
  check(Math.abs(minZ) < 1e-6, "curved mesh rests on the bed (min Z = 0)");
  // seam edges (x=0/10 -> phi=+-90deg) sit at |X| = R + 2, center back at z = R
  const xs = pos.filter((_, i) => i % 3 === 0);
  check(
    Math.abs(Math.max(...xs) - (R + 2)) < 1e-6 &&
      Math.abs(Math.min(...xs) + (R + 2)) < 1e-6,
    `180deg half-cylinder spans +/-(R+z) in X`
  );
  // the image height runs along the print's up axis: Z = image Y (0..10)
  const zs = pos.filter((_, i) => i % 3 === 2);
  check(
    Math.abs(Math.min(...zs)) < 1e-6 && Math.abs(Math.max(...zs) - 10) < 1e-6,
    "image height becomes the print height (Z spans 0..10)"
  );
  // the top-center vertex (x=5, z=2) lands on the cylinder's inner surface,
  // straight in front of the axis: X = 0, Y = R - (R + z) = -z
  check(
    pos.some(
      (_, i) =>
        i % 3 === 0 && Math.abs(pos[i]) < 1e-6 && Math.abs(pos[i + 1] + 2) < 1e-6
    ),
    "top-center vertex at (0, -z) on the inner surface"
  );
}

/** Area of horizontal (XY-plane) triangles sitting at the mesh's lowest Z. */
function contactArea(positions: number[]): number {
  let minZ = Infinity;
  for (let i = 2; i < positions.length; i += 3) minZ = Math.min(minZ, positions[i]);
  let area = 0;
  for (let t = 0; t + 8 < positions.length; t += 9) {
    if (
      Math.abs(positions[t + 2] - minZ) > 1e-6 ||
      Math.abs(positions[t + 5] - minZ) > 1e-6 ||
      Math.abs(positions[t + 8] - minZ) > 1e-6
    ) {
      continue;
    }
    const ax = positions[t], ay = positions[t + 1];
    const bx = positions[t + 3], by = positions[t + 4];
    const cx = positions[t + 6], cy = positions[t + 7];
    area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  return area;
}

// integration: curved lithophane stays manifold, stands up and rests on its
// bottom edge. Bambu Studio reported "empty initial layer" + "floating
// regions" because the bent plate only touched the bed along its end lines.
const curvedLitho = processImageData(
  gImage,
  [],
  80,
  4,
  "lithophane",
  0.2,
  0.8,
  undefined,
  false,
  undefined,
  180
);
{
  const bad = countNonManifoldEdges(curvedLitho.meshes[0].positions);
  check(bad === 0, `curved lithophane manifold (${bad} bad edges)`);
  // lamp-shade orientation: the image height is the print's up axis
  // the image's bottom row becomes a flat annulus at z = 0, so the object
  // rests on a real area (width x thickness) instead of a razor-thin line
  const contact = contactArea(curvedLitho.meshes[0].positions);
  check(
    contact > 0.4 * 80 * 0.8 && contact < 80 * 4 + 1,
    `curved lithophane bottom contact area sane (${contact.toFixed(1)} mm2)`
  );
  check(
    Math.abs(curvedLitho.bboxMm.z - 80) < 1e-6,
    `curved lithophane stands on its bottom edge (Z extent = image height, ${curvedLitho.bboxMm.z.toFixed(1)})`
  );
}

// full cylinder (clamped to 359.5deg to keep the seam open)
const cylinder = processImageData(
  quadImage,
  palette,
  40,
  5,
  "mosaic",
  0.2,
  0.8,
  undefined,
  false,
  undefined,
  360
);
for (const m of cylinder.meshes) {
  const bad = countNonManifoldEdges(m.positions);
  check(bad === 0, `cylinder mosaic ${m.name}: manifold (${bad} bad edges)`);
}
// full cylinder: outer diameter = 2 * (R + depth)
check(
  Math.abs(cylinder.bboxMm.x - 2 * (curveRadius(40, 360) + 5)) < 1,
  `full-cylinder outer diameter (${cylinder.bboxMm.x.toFixed(1)})`
);

/** Min radial distance of a layered band's vertices from the bend axis. */
function band2Radial(p: { meshes: { positions: number[] }[] }): number {
  const R = curveRadius(40, 90);
  let rMin = Infinity;
  const b2 = p.meshes[1].positions;
  for (let i = 0; i < b2.length; i += 3) {
    rMin = Math.min(rMin, Math.hypot(b2[i], R - b2[i + 1]));
  }
  return rMin;
}

// regression: curved multi-part plates must share ONE bed translation —
// per-part translation pulled stacked bands out of radial alignment
{
  const cl = processImageData(
    quadImage,
    palette,
    40,
    5,
    "layered",
    0.2,
    0.8,
    undefined,
    false,
    undefined,
    90
  );
  const minZ = (m: { positions: number[] }): number => {
    let z = Infinity;
    for (let i = 2; i < m.positions.length; i += 3) z = Math.min(z, m.positions[i]);
    return z;
  };
  check(
    Math.abs(minZ(cl.meshes[0])) < 1e-6,
    "curved layered: bottom band rests on the bed"
  );
  check(
    Math.abs(band2Radial(cl) - (curveRadius(40, 90) + 1.2)) < 0.02,
    `curved layered: band 2 keeps its radial position (${band2Radial(cl).toFixed(3)}, expect ~${(curveRadius(40, 90) + 1.2).toFixed(3)})`
  );
  for (const m of cl.meshes) {
    const bad = countNonManifoldEdges(m.positions);
    check(bad === 0, `curved layered ${m.name}: manifold (${bad} bad edges)`);
  }
}

console.log("slider text input:");
{
  const P = (raw: string, min: number, max: number, step: number) =>
    parseSliderInput(raw, min, max, step);
  // a pasted unit is tolerated — the number is what matters
  check(P("12 mm", 0, 20, 0.5) === 12, "typed value ignores a unit suffix");
  check(P("12mm", 0, 20, 0.5) === 12, "typed value with a glued unit parses");
  check(P("150%", 5, 150, 5) === 150, "typed percent parses (and may reach max)");
  check(P(" 0.2 ", 0.08, 0.3, 0.04) === 0.2, "surrounding whitespace is ignored");
  // clamped into the slider's range, never outside the state the UI allows
  check(P("900", 32, 512, 8) === 512, "typed value above max clamps to max");
  check(P("-4", 0, 5, 0.25) === 0, "typed value below min clamps to min");
  check(P("0.31", 0.08, 0.3, 0.04) === 0.3, "typed value past the last step clamps to max");
  // snapped onto the slider's own grid (min + k*step), without float noise
  check(P("0.3", 0, 5, 0.25) === 0.25, "typed value snaps to the step grid");
  check(P("0.16", 0.08, 0.3, 0.04) === 0.16, "snapped value carries no float noise");
  check(P("0.4", 0, 5, 0.25) === 0.5, "typed value rounds to the nearer step");
  check(P("3", 1, 8, 1) === 3, "typed integer passes through");
  // junk reverts rather than zeroing the setting
  check(P("", 0, 5, 0.5) === null, "empty entry reverts");
  check(P("abc", 0, 5, 0.5) === null, "non-numeric entry reverts");
  check(P("--", 0, 5, 0.5) === null, "punctuation-only entry reverts");
  // commit rules: what a committed entry does to the value (null = leave it)
  const C = (
    raw: string,
    value: number,
    min: number,
    max: number,
    step: number,
    cancelled = false
  ) => resolveSliderCommit(raw, value, min, max, step, cancelled);
  check(C("0.6", 0.8, 0.4, 2, 0.2) === 0.6, "commit applies a typed value");
  check(C("0.8", 0.8, 0.4, 2, 0.2) === null, "commit of the same value is a no-op");
  check(C("0.6", 0.8, 0.4, 2, 0.2, true) === null, "Esc cancels the entry");
  check(C("", 0.8, 0.4, 2, 0.2) === null, "commit of an empty field is a no-op");
  check(C("abc", 0.8, 0.4, 2, 0.2) === null, "commit of junk is a no-op");
  check(C("0.31", 0.8, 0.08, 0.3, 0.04) === 0.3, "commit clamps and snaps");

  // display side
  check(
    stepDecimals(5) === 0 && stepDecimals(0.25) === 2 && stepDecimals(0.04) === 2,
    "step decimals are derived from the step"
  );
  check(
    formatSliderValue(0.30000000000000004, 0.2) === "0.3",
    "display hides float noise"
  );
  check(formatSliderValue(2, 0.5) === "2", "display drops trailing zeros");
  check(
    formatSliderValue(92.5, 5) === "92.5",
    "display shows the real value, not a snapped one"
  );
  // every pair of values in the app must survive the field: what it shows has
  // to parse back to the same number, or editing one field would silently
  // move a setting the user never touched
  const sliders: [number, number, number, number][] = [
    [4, 2, 16, 1], // number of colors
    [120, 32, 512, 8], // resolution
    [80, 5, 150, 5], // shape size (%)
    [80, 5, 100, 5], // custom crop (%)
    [1.5, 0, 5, 0.25], // border width
    [180, 0, 360, 10], // curvature
    [100, 40, 300, 5], // plate width
    [0.8, 0.4, 2, 0.2], // min thickness
    [5, 2, 12, 0.5], // plate depth
    [16, 4, 30, 1], // white layers (max)
    [0.2, 0.08, 0.3, 0.04], // print layer height
  ];
  check(
    sliders.every(
      ([v, mn, mx, st]) => P(formatSliderValue(v, st), mn, mx, st) === v
    ),
    "display → parse round trip is lossless for every slider"
  );
  // ... and so does a typed value on the step grid, clamped to the range
  const grid = (v: number, mn: number, mx: number, st: number) => {
    const k = Math.round((v - mn) / st);
    const onGrid = Number((mn + k * st).toFixed(6));
    return onGrid >= mn && onGrid <= mx && P(String(onGrid), mn, mx, st) === onGrid;
  };
  check(
    sliders.every(([, mn, mx, st]) => {
      let all = true;
      for (let v = mn; v <= mx + 1e-9; v += st) all = all && grid(v, mn, mx, st);
      return all;
    }),
    "every value on every slider's step grid round trips"
  );
}

console.log("terrain / geo:");
check(
  Math.abs(tileXToLng(lngToTileX(11.5, 10), 10) - 11.5) < 1e-9,
  "lng -> tileX -> lng round trip"
);
check(
  Math.abs(tileYToLat(latToTileY(46.5, 10), 10) - 46.5) < 1e-6,
  "lat -> tileY -> lat round trip"
);

const trSmall = bboxFromCenter({ lat: 46.5, lng: 7.9 }, 2000, 2000);
const trBig = bboxFromCenter({ lat: 46.5, lng: 7.9 }, 200000, 200000);
check(
  zoomForTargetPixels(trSmall, 160) > zoomForTargetPixels(trBig, 160),
  "smaller selection -> higher tile zoom"
);
check(
  zoomForTargetPixels(trSmall, 160) <= 15,
  "terrain zoom clamps to 15"
);

const trGs = groundSizeMeters(bboxFromCenter({ lat: 40, lng: -3 }, 10000, 5000));
check(
  Math.abs(trGs.widthM - 10000) < 60 && Math.abs(trGs.heightM - 5000) < 60,
  `bboxFromCenter keeps ground size (${trGs.widthM.toFixed(0)}x${trGs.heightM.toFixed(0)} m)`
);

const trRange = tileRangeForBbox(trSmall, zoomForTargetPixels(trSmall, 160));
check(trRange.nx >= 1 && trRange.ny >= 1, "tile range non-empty");

const trEnc = (e: number): [number, number, number] => {
  const v = e + 32768;
  return [
    Math.floor(v / 256),
    Math.floor(v % 256),
    Math.floor((v - Math.floor(v)) * 256),
  ];
};
const [trEr, trEg, trEb] = trEnc(1234.5);
check(
  Math.abs(decodeTerrarium(trEr, trEg, trEb) - 1234.5) < 1 / 128,
  `terrarium decode round trip (${decodeTerrarium(trEr, trEg, trEb)})`
);

const trRamp = new Float32Array(64);
for (let i = 0; i < 64; i++) trRamp[i] = i;
const trResampled = resampleBilinear(trRamp, 8, 8, 0, 0, 8, 8, 4, 4);
let trMono = true;
for (let i = 1; i < trResampled.length; i++)
  if (trResampled[i] < trResampled[i - 1]) trMono = false;
check(trResampled.length === 16 && trMono, "resample keeps a monotonic ramp");

const trNe = normFromElevations(new Float32Array([0, 50, 100]), 0, 100);
check(
  Math.abs(trNe[0]) < 1e-6 &&
    Math.abs(trNe[1] - 0.5) < 1e-6 &&
    Math.abs(trNe[2] - 1) < 1e-6,
  "normFromElevations scales 0..1"
);

const trGw = 16;
const trGh = 12;
const trN = trGw * trGh;
const trNorm = new Float32Array(trN);
for (let i = 0; i < trN; i++) trNorm[i] = (i % trGw) / (trGw - 1); // left->right ramp
const trOpts = {
  widthMm: 80,
  reliefMm: 20,
  baseMm: 2,
  layerHeight: 0,
  seaLevelNorm: 0,
  color: [150, 150, 150] as RGB,
  bands: 1,
  bandColors: [] as RGB[],
  frame: null,
};
const terrainSingle = buildTerrainFromHeights(trNorm, trGw, trGh, trOpts);
check(
  countNonManifoldEdges(terrainSingle.parts[0].positions) === 0,
  "terrain single part is manifold"
);
check(
  Math.abs(terrainSingle.bboxMm.z - 22) < 1e-6,
  `terrain height = base + relief (${terrainSingle.bboxMm.z})`
);
check(
  Math.abs(terrainSingle.bboxMm.x - 80) < 1e-6,
  `terrain width = 80 mm (${terrainSingle.bboxMm.x})`
);

const terrainSea = buildTerrainFromHeights(trNorm, trGw, trGh, {
  ...trOpts,
  seaLevelNorm: 0.5,
});
let trSeaMin = Infinity;
for (const v of terrainSea.norm) if (v < trSeaMin) trSeaMin = v;
check(
  Math.abs(trSeaMin - 0.5) < 1e-6,
  `sea level raises the floor to 0.5 (${trSeaMin})`
);

const terrainBanded = buildTerrainFromHeights(trNorm, trGw, trGh, {
  ...trOpts,
  bands: 3,
  bandColors: [
    [0, 0, 255],
    [0, 255, 0],
    [255, 0, 0],
  ] as RGB[],
});
let trBandBad = 0;
for (const p of terrainBanded.parts) trBandBad += countNonManifoldEdges(p.positions);
check(
  terrainBanded.parts.length === 3 && trBandBad === 0,
  `colour bands split into 3 manifold parts (${terrainBanded.parts.length}, ${trBandBad} bad)`
);
// Colour strata keep the relief: the band parts tile the single-colour solid
// (same volume to within the 1 µm band-plane snap, same crest height) instead
// of flattening into plateaus.
const trBandVol = terrainBanded.parts.reduce(
  (s, p) => s + signedVolume(p.positions),
  0
);
check(
  Math.abs(trBandVol - signedVolume(terrainSingle.parts[0].positions)) < 1e-3,
  `colour bands tile the single-colour solid (${trBandVol.toFixed(2)} mm3)`
);
check(
  Math.abs(terrainBanded.bboxMm.z - terrainSingle.bboxMm.z) < 1e-6,
  `colour bands keep the full crest height (${terrainBanded.bboxMm.z})`
);
const trBandZ = new Set<number>();
for (const p of terrainBanded.parts) {
  for (let i = 2; i < p.positions.length; i += 3) {
    trBandZ.add(Math.round(p.positions[i] * 1000));
  }
}
check(
  trBandZ.size >= trGw,
  `colour bands keep the per-cell relief detail (${trBandZ.size} distinct z)`
);

// The original terraced look stays available behind the opt-in toggle.
const terrainStepped = buildTerrainFromHeights(trNorm, trGw, trGh, {
  ...trOpts,
  bands: 3,
  stepped: true,
  bandColors: [
    [0, 0, 255],
    [0, 255, 0],
    [255, 0, 0],
  ] as RGB[],
});
let trSteppedBad = 0;
for (const p of terrainStepped.parts) {
  trSteppedBad += countNonManifoldEdges(p.positions);
}
const trSteppedZ = new Set<number>();
for (const p of terrainStepped.parts) {
  for (let i = 2; i < p.positions.length; i += 3) {
    trSteppedZ.add(Math.round(p.positions[i] * 1000));
  }
}
check(
  terrainStepped.parts.length === 3 &&
    trSteppedBad === 0 &&
    trSteppedZ.size === 4,
  `stepped plateaus stay opt-in (${terrainStepped.parts.length} parts, ${trSteppedZ.size} z levels, ${trSteppedBad} bad)`
);

const terrainFramed = buildTerrainFromHeights(trNorm, trGw, trGh, {
  ...trOpts,
  frame: { widthMm: 4, color: [60, 60, 60] as RGB },
});
const trFwCells = Math.max(1, Math.round(4 / (80 / trGw)));
check(
  terrainFramed.parts.length === 2,
  `base plate adds a part (${terrainFramed.parts.length})`
);
check(
  countNonManifoldEdges(terrainFramed.parts[0].positions) === 0,
  "framed relief is manifold"
);
check(
  countNonManifoldEdges(terrainFramed.parts[1].positions) === 0,
  "base plate is manifold"
);
check(
  Math.abs(terrainFramed.bboxMm.x - (80 + 2 * trFwCells * (80 / trGw))) < 1e-6,
  `base plate widens the footprint (${terrainFramed.bboxMm.x})`
);

// Colour bands with a base plate: the bands sit on the plate (zBase = baseMm)
// and still tile the framed single-colour relief volume.
const terrainBandedFramed = buildTerrainFromHeights(trNorm, trGw, trGh, {
  ...trOpts,
  bands: 3,
  bandColors: [
    [0, 0, 255],
    [0, 255, 0],
    [255, 0, 0],
  ] as RGB[],
  frame: { widthMm: 4, color: [60, 60, 60] as RGB },
});
let trBandedFramedBad = 0;
for (const p of terrainBandedFramed.parts) {
  trBandedFramedBad += countNonManifoldEdges(p.positions);
}
const trBandedFramedReliefVol = terrainBandedFramed.parts
  .slice(0, 3)
  .reduce((s, p) => s + signedVolume(p.positions), 0);
check(
  terrainBandedFramed.parts.length === 4 && trBandedFramedBad === 0,
  `colour bands + base plate: ${terrainBandedFramed.parts.length} manifold parts (${trBandedFramedBad} bad)`
);
check(
  Math.abs(
    trBandedFramedReliefVol - signedVolume(terrainFramed.parts[0].positions)
  ) < 1e-3,
  `framed colour bands tile the framed relief (${trBandedFramedReliefVol.toFixed(2)} mm3)`
);

// many distinct z values per cell: stresses the windowed cut iteration in
// emitStrips (a naive all-cuts scan would be O(cells * distinctZ)).
const tzGw = 40;
const tzGh = 30;
const tzNorm = new Float32Array(tzGw * tzGh);
for (let i = 0; i < tzNorm.length; i++) tzNorm[i] = i / (tzNorm.length - 1);
const tzTerrain = buildTerrainFromHeights(tzNorm, tzGw, tzGh, {
  ...trOpts,
  widthMm: 80,
  reliefMm: 20,
});
check(
  countNonManifoldEdges(tzTerrain.parts[0].positions) === 0,
  "many-distinct-z heightfield is manifold"
);
check(
  Math.abs(tzTerrain.bboxMm.z - 22) < 1e-6,
  `many-distinct-z heightfield height = base + relief (${tzTerrain.bboxMm.z})`
);

console.log("buildings:");
check(
  buildingHeight({ ring: [], heightM: 24 }, 3, 10) === 24,
  "building height: explicit height tag wins"
);
check(
  buildingHeight({ ring: [], levels: 5 }, 3, 10) === 15,
  "building height: levels x metresPerLevel"
);
check(
  buildingHeight({ ring: [] }, 3, 10) === 10,
  "building height: default fallback"
);

const bctx: BuildingContext = {
  west: 0,
  south: 0,
  east: 0.01,
  north: 0.01,
  widthMm: 100,
  heightMm: 100,
  metresToMm: 1,
  heightScale: 1,
  metresPerLevel: 3,
  defaultHeightM: 10,
  groundZ: () => 5,
};
const bfootprints: BuildingFootprint[] = [
  {
    ring: [
      [0.002, 0.002],
      [0.006, 0.002],
      [0.006, 0.006],
      [0.002, 0.006],
    ],
    heightM: 20,
  },
  {
    ring: [
      [0.007, 0.007],
      [0.009, 0.007],
      [0.009, 0.009],
    ],
    levels: 4,
  },
];
const bparts = buildBuildingParts(bfootprints, bctx, [130, 130, 135]);
check(bparts.length === 1, `buildings build one part (${bparts.length})`);
check(
  countNonManifoldEdges(bparts[0].positions) === 0,
  "buildings part is manifold"
);
check(
  Math.abs(bparts[0].z1 - 25) < 1e-6,
  `building top = ground + height (${bparts[0].z1})`
);
check(
  Math.abs(bparts[0].z0 - 4.4) < 1e-6,
  `building base sunk into the ground (${bparts[0].z0})`
);
const bdeg = buildBuildingParts(
  [
    {
      ring: [
        [0, 0],
        [0.001, 0.001],
        [0.002, 0.002],
      ],
    },
  ],
  bctx,
  [130, 130, 135]
);
check(bdeg.length === 0, "degenerate (collinear) footprint is skipped");

console.log("badge / coaster:");
// badge: shaped plate + raised text from synthetic masks
const bGw = 64;
const bGh = 32;
const badgePlateMask = new Uint8Array(bGw * bGh);
for (let y = 4; y < bGh - 4; y++)
  for (let x = 4; x < bGw - 4; x++) badgePlateMask[y * bGw + x] = 1;
const badgeTextMask = new Uint8Array(bGw * bGh);
for (let y = 12; y < bGh - 12; y++)
  for (let x = 16; x < bGw - 16; x++) badgeTextMask[y * bGw + x] = 1;
const badgeRes = buildBadgeFromMasks(
  badgePlateMask,
  badgeTextMask,
  bGw,
  bGh,
  0.5,
  {
    plateMm: 3,
    textMm: 1,
    textStyle: "raised",
    plateColor: [0, 0, 255] as RGB,
    textColor: [255, 255, 255] as RGB,
  }
);
check(
  badgeRes.parts.length === 2,
  `badge has plate + text parts (${badgeRes.parts.length})`
);
let badgeBad = 0;
for (const p of badgeRes.parts) badgeBad += countNonManifoldEdges(p.positions);
check(badgeBad === 0, `badge parts manifold (${badgeBad} bad edges)`);
check(
  Math.abs(badgeRes.bboxMm.z - 4) < 1e-6,
  `badge depth = plate + text (${badgeRes.bboxMm.z})`
);

// engraved: single plate-colour part, text recessed, plate depth unchanged
const badgeEngraved = buildBadgeFromMasks(
  badgePlateMask,
  badgeTextMask,
  bGw,
  bGh,
  0.5,
  {
    plateMm: 3,
    textMm: 1,
    textStyle: "engraved",
    plateColor: [0, 0, 255] as RGB,
    textColor: [255, 255, 255] as RGB,
  }
);
check(
  badgeEngraved.parts.length === 1,
  `engraved badge has one part (${badgeEngraved.parts.length})`
);
let engravedBad = 0;
for (const p of badgeEngraved.parts)
  engravedBad += countNonManifoldEdges(p.positions);
check(engravedBad === 0, `engraved badge part manifold (${engravedBad} bad edges)`);
check(
  Math.abs(badgeEngraved.bboxMm.z - 3) < 1e-6,
  `engraved badge depth = plate only (${badgeEngraved.bboxMm.z})`
);

// keyring hole placement: shapes whose top is concave (heart) or pointy (star)
// would otherwise get no hole at all — the disc lands in the notch / point.
const rGw = 40;
const rGh = 3;
const runsMask = new Uint8Array(rGw * rGh);
for (let x = 2; x <= 9; x++) runsMask[1 * rGw + x] = 1;
for (let x = 20; x <= 39; x++) runsMask[1 * rGw + x] = 1;
const rcLeft = runCentre(runsMask, rGw, rGh, 1, 0, 19);
check(Math.abs(rcLeft - 6) < 1e-6, `runCentre finds the left run (${rcLeft})`);
const rcWide = runCentre(runsMask, rGw, rGh, 1, 0, 39);
check(Math.abs(rcWide - 30) < 1e-6, `runCentre picks the widest run (${rcWide})`);

const solidMask = new Uint8Array(60 * 60).fill(1);
const solidHole = fitHole(solidMask, 60, 60, 30, 20, 8, 1);
check(
  Math.round(solidHole[0] - 0.5) === 30 && Math.round(solidHole[1] - 0.5) === 20,
  `fitHole keeps a position that already fits (${solidHole[0]},${solidHole[1]})`
);

const hGw = 120;
const hGh = 80;
const notchMask = new Uint8Array(hGw * hGh);
for (let y = 0; y < hGh; y++)
  for (let x = 0; x < hGw; x++) {
    const halfW = Math.min(58, 6 + y * 1.8);
    const gapPx = y < 24 ? (24 - y) * 1.2 : 0; // V notch at the top centre
    if (Math.abs(x - 60) < halfW && Math.abs(x - 60) >= gapPx)
      notchMask[y * hGw + x] = 1;
  }
const notchDist = chamferToZero(notchMask, hGw, hGh);
check(
  notchDist[13 * hGw + 60] === 0,
  "heart-like top centre has no material (a hole there would vanish)"
);
// old behaviour: punch at the top centre (4 mm inset, 5 mm hole @ 0.5 mm/px)
const naiveMask = notchMask.slice();
clearCircle(naiveMask, hGw, hGh, 60, 13, 5);
let naiveRemoved = 0;
for (let i = 0; i < naiveMask.length; i++) naiveRemoved += notchMask[i] - naiveMask[i];
// new behaviour: aim at the lobe, then slide down until the disc fits
const lobeX = runCentre(notchMask, hGw, hGh, 13, 0, 59);
check(lobeX !== 60, `heart-like hole aims at a lobe, not the notch (x ${lobeX})`);
const heartHole = fitHole(notchMask, hGw, hGh, lobeX, 13, 5, 1);
const fittedMask = notchMask.slice();
clearCircle(fittedMask, hGw, hGh, heartHole[0], heartHole[1], 5);
let fittedRemoved = 0;
for (let i = 0; i < fittedMask.length; i++)
  fittedRemoved += notchMask[i] - fittedMask[i];
const heartClearance =
  notchDist[
    Math.round(heartHole[1] - 0.5) * hGw + Math.round(heartHole[0] - 0.5)
  ];
check(
  naiveRemoved === 0 && fittedRemoved > 60,
  `heart-like hole removes material (${naiveRemoved} px before -> ${fittedRemoved} px now)`
);
check(
  heartClearance >= 5,
  `heart-like hole sits fully inside the material (clearance ${heartClearance.toFixed(1)} px)`
);


const cGw = 48;
const cGh = 48;
const coasterShapeMask = new Uint8Array(cGw * cGh);
for (let y = 0; y < cGh; y++)
  for (let x = 0; x < cGw; x++) {
    const dx = x - cGw / 2;
    const dy = y - cGh / 2;
    if (dx * dx + dy * dy <= (cGw / 2 - 1) ** 2)
      coasterShapeMask[y * cGw + x] = 1;
  }
const coasterGrid = new Uint8Array(cGw * cGh);
for (let i = 0; i < coasterGrid.length; i++)
  coasterGrid[i] = i % cGw < cGw / 2 ? 0 : 1;
const coasterImg = { data: new Uint8ClampedArray(cGw * cGh * 4).fill(200) };
const coasterOpts = {
  shape: "circle" as const,
  sizeMm: 100,
  baseMm: 3,
  rimMm: 2,
  cornerMm: 0,
  mode: "mosaic" as const,
  depthMm: 1,
  resolution: cGw,
  baseColor: [24, 24, 27] as RGB,
  palette: [
    [255, 0, 0],
    [0, 255, 0],
  ] as RGB[],
  reliefInvert: false,
};
const coasterRes = buildCoasterFromGrid(
  coasterGrid,
  coasterImg,
  coasterShapeMask,
  cGw,
  cGh,
  2,
  coasterOpts
);
check(
  coasterRes.parts.length === 3,
  `mosaic coaster = base + 2 colours (${coasterRes.parts.length})`
);
let coasterBad = 0;
for (const p of coasterRes.parts)
  coasterBad += countNonManifoldEdges(p.positions);
check(coasterBad === 0, `mosaic coaster parts manifold (${coasterBad} bad edges)`);

const reliefRes = buildCoasterFromGrid(
  coasterGrid,
  coasterImg,
  coasterShapeMask,
  cGw,
  cGh,
  2,
  { ...coasterOpts, mode: "relief", palette: [] }
);
check(
  reliefRes.parts.length === 1,
  `relief coaster is a single part (${reliefRes.parts.length})`
);
check(
  countNonManifoldEdges(reliefRes.parts[0].positions) === 0,
  "relief coaster is manifold"
);

// The mesher splits every wall at every distinct z in the part, so a
// continuous relief (one height per cell) explodes into millions of triangles
// and freezes the preview. Relief heights must stay snapped to a few steps.
const noisyImg = { data: new Uint8ClampedArray(cGw * cGh * 4) };
for (let i = 0; i < cGw * cGh; i++) {
  const v = (i * 37) % 256; // a different luminance in (almost) every cell
  noisyImg.data[i * 4] = v;
  noisyImg.data[i * 4 + 1] = v;
  noisyImg.data[i * 4 + 2] = v;
  noisyImg.data[i * 4 + 3] = 255;
}
const noisyRelief = buildCoasterFromGrid(
  coasterGrid,
  noisyImg,
  coasterShapeMask,
  cGw,
  cGh,
  2,
  { ...coasterOpts, mode: "relief", palette: [] }
);
const reliefLevels = new Set<number>();
for (const v of noisyRelief.relief!) reliefLevels.add(Math.round(v * 1e6) / 1e6);
check(
  reliefLevels.size <= RELIEF_LEVELS + 2,
  `relief snaps to few z levels (${reliefLevels.size})`
);
const reliefCells = coasterShapeMask.reduce((s, m) => s + m, 0);
const trisPerCell = noisyRelief.triangleCount / reliefCells;
check(
  trisPerCell < 60,
  `relief mesh stays small (${trisPerCell.toFixed(1)} triangles/cell, was 252 un-snapped)`
);

// ---- picture frame: a tray around the plate with an LED air gap ----
console.log("picture frame:");
const frameBase = {
  plateWidthMm: 100,
  plateHeightMm: 80,
  plateThicknessMm: 5,
  shapeType: "rectangle" as const,
  shapeCx: 0.5,
  shapeCy: 0.5,
  shapeSize: 1,
  clearanceMm: 0.3,
  borderMm: 10,
  ledgeMm: 3,
  gapMm: 12,
  revealMm: 1,
  curveDeg: 0,
  retain: "rebate" as const,
  lipMm: 0,
  lipOpenMm: 8,
  topStop: false,
  back: "panel" as const,
  backMm: 2,
  channelWidthMm: 10,
  channelDepthMm: 1.5,
  wireHoleMm: 0,
  resolution: 300,
  color: [24, 24, 27] as RGB,
};
const rectFrame = buildFrame(frameBase);
// Same tolerance as the plate suite: 4-way diagonal "saddles" (point contacts
// at sharp shape corners) are auto-repaired by slicers; holes / bad edges are
// the real defects.
const frameDefects = (p: number[]): number => {
  const { holes, bad } = analyzeEdges(p);
  return holes + bad;
};
check(
  frameDefects(rectFrame.parts[0].positions) === 0,
  "rectangular frame is watertight"
);
{
  const top = 2 + 12 + 5 + 1; // back + gap + plate + reveal
  check(
    Math.abs(rectFrame.depthMm - top) < 1e-6,
    `frame height = back+gap+plate+reveal (${rectFrame.depthMm})`
  );
  const tol = 3 * rectFrame.pixelSizeMm;
  check(
    Math.abs(rectFrame.bboxMm.x - (100 + 2 * 10)) < tol,
    `frame widens the footprint (${rectFrame.bboxMm.x.toFixed(1)} mm)`
  );
  check(
    Math.abs(rectFrame.bboxMm.y - (80 + 2 * 10)) < tol,
    `frame footprint height (${rectFrame.bboxMm.y.toFixed(1)} mm)`
  );
  check(
    Math.abs(rectFrame.heightAt(5, 45) - top) < 1e-6,
    `wall stands full height (${rectFrame.heightAt(5, 45)})`
  );
  check(
    Math.abs(rectFrame.heightAt(60, 45) - 2) < 1e-6,
    `cavity floor is the back panel (${rectFrame.heightAt(60, 45)})`
  );
}
let frameShapesBad = 0;
for (const s of FRAME_SHAPES) {
  const f = buildFrame({ ...frameBase, shapeType: s.type });
  frameShapesBad += frameDefects(f.parts[0].positions);
}
check(
  frameShapesBad === 0,
  `every frame shape is watertight (${frameShapesBad} defects)`
);
const openFrame = buildFrame({ ...frameBase, back: "open" });
check(
  openFrame.heightAt(60, 45) === 0,
  "open back leaves the cavity empty (rear LED access)"
);
const channelFrame = buildFrame({ ...frameBase, back: "channel" });
check(
  channelFrame.heightAt(60, 45) === 2 &&
    frameDefects(channelFrame.parts[0].positions) === 0,
  "LED-channel frame keeps the panel and stays watertight"
);
const holedFrame = buildFrame({ ...frameBase, wireHoleMm: 6 });
check(
  holedFrame.heightAt(holedFrame.widthMm / 2, holedFrame.heightMm / 2) === 0,
  "wire hole bores through the back panel"
);
check(
  frameDefects(holedFrame.parts[0].positions) === 0,
  "wire-holed frame is watertight"
);
// slide-in lip: the plate drops in from the top edge (the lip is open there)
const lipFrame = buildFrame({ ...frameBase, retain: "lip", lipMm: 2 });
check(
  lipFrame.parts.length === 2 &&
    lipFrame.parts.every((p) => frameDefects(p.positions) === 0),
  "slide-in lip adds a second watertight part"
);
{
  const lip = lipFrame.parts[1].positions;
  let yMax = -Infinity;
  let yMin = Infinity;
  for (let i = 1; i < lip.length; i += 3) {
    if (lip[i] > yMax) yMax = lip[i];
    if (lip[i] < yMin) yMin = lip[i];
  }
  // plate spans model Y 10..90 (10 mm border). The lip stops short of the top
  // edge (the 8 mm opening) but runs down to the bottom edge.
  check(
    yMax < 86,
    `slide-in lip leaves the top open (lip top ${yMax.toFixed(1)} mm)`
  );
  check(
    yMin < 12,
    `slide-in lip reaches the bottom edge (lip bottom ${yMin.toFixed(1)} mm)`
  );
}
const stopFrame = buildFrame({
  ...frameBase,
  retain: "lip",
  lipMm: 2,
  topStop: true,
});
check(
  stopFrame.parts.length === 2 &&
    stopFrame.parts.every((p) => frameDefects(p.positions) === 0),
  "top-stop tab keeps the lip watertight"
);
{
  let yMax = -Infinity;
  const lip = stopFrame.parts[1].positions;
  for (let i = 1; i < lip.length; i += 3) if (lip[i] > yMax) yMax = lip[i];
  check(
    yMax > 88,
    `top-stop tab reaches the plate's top edge (lip top ${yMax.toFixed(1)} mm)`
  );
}
const closedLip = buildFrame({ ...frameBase, retain: "lip", lipMm: 2, lipOpenMm: 0 });
{
  const lip = closedLip.parts[1].positions;
  let yMax = -Infinity;
  for (let i = 1; i < lip.length; i += 3) if (lip[i] > yMax) yMax = lip[i];
  check(
    yMax > 88 && closedLip.warnings.some((w) => /closed ring/.test(w)),
    "a 0 mm opening stays a closed ring and warns it cannot be inserted"
  );
}

// curved frames: bend with the plate so the rebate follows the arc
const curvedFrame = buildFrame({ ...frameBase, curveDeg: 180 });
check(
  frameDefects(curvedFrame.parts[0].positions) === 0,
  "180° curved frame is watertight"
);
{
  // vertices must sit in the plate's radial band: R - plateBottom .. R + plate
  // thickness + reveal, measured from the bend axis at (0, R).
  const R = 100 / ((180 * Math.PI) / 180);
  let rMin = Infinity;
  let rMax = -Infinity;
  const pos = curvedFrame.parts[0].positions;
  for (let i = 0; i < pos.length; i += 3) {
    const r = Math.hypot(pos[i], pos[i + 1] - R);
    if (r < rMin) rMin = r;
    if (r > rMax) rMax = r;
  }
  check(
    Math.abs(rMin - (R - 14)) < 0.6,
    `curved frame inner radius follows the plate (${rMin.toFixed(2)} vs ${(R - 14).toFixed(2)})`
  );
  check(
    Math.abs(rMax - (R + 6)) < 0.6,
    `curved frame outer radius (${rMax.toFixed(2)} vs ${(R + 6).toFixed(2)})`
  );
}
const curvedFull = buildFrame({ ...frameBase, curveDeg: 360 });
check(
  frameDefects(curvedFull.parts[0].positions) === 0,
  "full-cylinder frame is watertight"
);
{
  const R = 100 / ((359.5 * Math.PI) / 180);
  check(
    Math.abs(curvedFull.bboxMm.x - 2 * (R + 6)) < 1.5,
    `full-cylinder outer diameter (${curvedFull.bboxMm.x.toFixed(1)} vs ${(2 * (R + 6)).toFixed(1)})`
  );
  check(
    Math.abs(curvedFull.bboxMm.z - (80 + 2 * 10)) < 1,
    `bending keeps the frame height (${curvedFull.bboxMm.z.toFixed(1)})`
  );
}

// ---- box: a container whose lid is the Image → 3D plate ----
console.log("box:");
const boxBase = {
  plateWidthMm: 100,
  plateHeightMm: 80,
  plateThicknessMm: 5,
  shapeType: "rectangle" as const,
  shapeCx: 0.5,
  shapeCy: 0.5,
  shapeSize: 1,
  wallMm: 3,
  depthMm: 30,
  overhangMm: 1.5,
  clearanceMm: 0.3,
  plugDepthMm: 5,
  lid: "separate" as const,
  resolution: 220,
  color: [24, 24, 27] as RGB,
};
const rectBox = buildBox(boxBase);
const boxDefects = (p: number[]): number => {
  const { holes, bad } = analyzeEdges(p);
  return holes + bad;
};
check(
  rectBox.parts.length === 2 &&
    rectBox.parts.every((p) => boxDefects(p.positions) === 0),
  "box + separate lid are both watertight"
);
{
  check(
    Math.abs(rectBox.depthMm - (3 + 30)) < 1e-6,
    `box height = wall + depth (${rectBox.depthMm})`
  );
  check(
    rectBox.preview.length === rectBox.gw * rectBox.gh * 4,
    `2D preview matches the grid (${rectBox.gw}x${rectBox.gh})`
  );
  // wall corner stands full height; the cavity floor is just the wall
  check(
    Math.abs(rectBox.heightAt(1, 40) - 33) < 1e-6,
    `box wall stands full height (${rectBox.heightAt(1, 40)})`
  );
  check(
    Math.abs(rectBox.heightAt(50, 40) - 3) < 1e-6,
    `cavity floor is the wall thickness (${rectBox.heightAt(50, 40)})`
  );
  // lid height = plug + (plate thickness + wall)
  const lid = rectBox.parts[1].positions;
  let zMax = -Infinity;
  for (let i = 2; i < lid.length; i += 3) if (lid[i] > zMax) zMax = lid[i];
  check(
    Math.abs(zMax - (5 + 5 + 3)) < 1e-6,
    `lid height = plug + plate recess + wall (${zMax})`
  );
  // box + lid sit side by side in one footprint
  const tol = 4 * rectBox.pixelSizeMm;
  check(
    Math.abs(rectBox.bboxMm.x - (2 * 103 + 10)) < tol,
    `box + lid footprint width (${rectBox.bboxMm.x.toFixed(1)} mm)`
  );
  check(
    Math.abs(rectBox.bboxMm.z - 33) < 1e-6,
    `assembled footprint never exceeds the box height (${rectBox.bboxMm.z})`
  );
}
const noLidBox = buildBox({ ...boxBase, lid: "none" });
check(
  noLidBox.parts.length === 1 && boxDefects(noLidBox.parts[0].positions) === 0,
  "an open box (no lid) is a single watertight part"
);
let boxShapesBad = 0;
for (const s of BOX_SHAPES) {
  const b = buildBox({ ...boxBase, shapeType: s.type });
  boxShapesBad += b.parts.reduce((n, p) => n + boxDefects(p.positions), 0);
}
check(
  boxShapesBad === 0,
  `every box shape (box + lid) is watertight (${boxShapesBad} defects)`
);

// print-in-place hinged lid
const hingedBox = buildBox({ ...boxBase, lid: "hinged" });
check(
  hingedBox.parts.length === 2 &&
    hingedBox.parts.every((p) => boxDefects(p.positions) === 0),
  "hinged box (box + pin, lid + knuckles) parts are watertight"
);
{
  const box = hingedBox.parts[0].positions;
  let boxZ = -Infinity;
  for (let i = 2; i < box.length; i += 3) if (box[i] > boxZ) boxZ = box[i];
  check(
    boxZ > 33.5,
    `hinge pin rises above the box rim (${boxZ.toFixed(1)} mm)`
  );
  const lid = hingedBox.parts[1].positions;
  let lidZ = -Infinity;
  for (let i = 2; i < lid.length; i += 3) if (lid[i] > lidZ) lidZ = lid[i];
  check(
    lidZ > 60,
    `hinged lid prints standing open (top ${lidZ.toFixed(1)} mm)`
  );
}
let hingedShapesBad = 0;
for (const s of BOX_SHAPES) {
  const b = buildBox({ ...boxBase, lid: "hinged", shapeType: s.type });
  hingedShapesBad += b.parts.reduce((nn, p) => nn + boxDefects(p.positions), 0);
}
check(
  hingedShapesBad === 0,
  `every hinged shape is watertight (${hingedShapesBad} defects)`
);
{
  // the diamond's pin spans its flat top edge, not the whole bounding box
  const d = buildBox({ ...boxBase, lid: "hinged", shapeType: "diamond" });
  const bp = d.parts[0].positions;
  let xMin = Infinity;
  let xMax = -Infinity;
  for (let i = 0; i < bp.length; i += 3) {
    if (bp[i + 2] > 33.5) {
      // the pin sits above the rim
      if (bp[i] < xMin) xMin = bp[i];
      if (bp[i] > xMax) xMax = bp[i];
    }
  }
  check(
    xMax - xMin < d.bboxMm.x - 5,
    `diamond hinge pin spans the flat top edge, not the box (${(xMax - xMin).toFixed(1)} < ${d.bboxMm.x.toFixed(1)} mm)`
  );
}
{
  // a pointed top (triangle) can't take a flat hinge → separate lid + warning
  const t = buildBox({ ...boxBase, lid: "hinged", shapeType: "triangle" });
  check(
    t.warnings.some((w) => /flat top edge/.test(w)),
    "triangle (pointed top) falls back to a separate lid with a warning"
  );
}

// separate (assemble-after-printing) hinged lid — printed flat, no support
const sepHinge = buildBox({ ...boxBase, lid: "hinged-separate" });
check(
  sepHinge.parts.length === 2 &&
    sepHinge.parts.every((p) => boxDefects(p.positions) === 0),
  "separate hinged box (box + pin, lid + knuckles) parts are watertight"
);
{
  const box = sepHinge.parts[0].positions;
  let boxZ = -Infinity;
  for (let i = 2; i < box.length; i += 3) if (box[i] > boxZ) boxZ = box[i];
  check(
    boxZ > 33.5,
    `separate hinge pin stands proud of the rim (${boxZ.toFixed(1)} mm)`
  );
  const lid = sepHinge.parts[1].positions;
  let lidZ = -Infinity;
  for (let i = 2; i < lid.length; i += 3) if (lid[i] > lidZ) lidZ = lid[i];
  check(
    lidZ < 33,
    `separate hinged lid prints flat, not standing (top ${lidZ.toFixed(1)} mm)`
  );
  const tol = 4 * sepHinge.pixelSizeMm;
  check(
    Math.abs(sepHinge.bboxMm.x - (2 * 103 + 10)) < tol,
    `separate hinged lid prints beside the box (${sepHinge.bboxMm.x.toFixed(1)} mm wide)`
  );
}
let sepHingeShapesBad = 0;
for (const s of BOX_SHAPES) {
  const b = buildBox({ ...boxBase, lid: "hinged-separate", shapeType: s.type });
  sepHingeShapesBad += b.parts.reduce((nn, p) => nn + boxDefects(p.positions), 0);
}
check(
  sepHingeShapesBad === 0,
  `every separate-hinged shape is watertight (${sepHingeShapesBad} defects)`
);
{
  const t = buildBox({
    ...boxBase,
    lid: "hinged-separate",
    shapeType: "triangle",
  });
  check(
    t.warnings.some((w) => /flat top edge/.test(w)),
    "separate hinge on a pointed top falls back to a separate lid with a warning"
  );
}

// hinge solids must be wound outward — a flipped side wall renders "inside out"
{
  const pinVol = signedVolume(buildPinX(0, 0, 2, 0, 10));
  const webVol = signedVolume(buildWebX(0, 0, 2, 1, 0, 3));
  const knVol = signedVolume(
    buildKnuckleX(0, 0, 2, 4, 0, 5, (270 * Math.PI) / 180, (80 * Math.PI) / 180)
  );
  check(
    pinVol > 100 && webVol > 5.5 && knVol > 90,
    `hinge solids wind outward (pin ${pinVol.toFixed(1)}, web ${webVol.toFixed(
      1
    )}, knuckle ${knVol.toFixed(1)})`
  );
}

// plug chamfer: the plug's leading edge is chamfered at 45° (self-supporting
// when the lid is printed plug-down)
{
  const bedWidth = (r: ReturnType<typeof buildBox>): number => {
    const lid = r.parts[1].positions;
    let x0 = Infinity,
      x1 = -Infinity;
    for (let i = 0; i < lid.length; i += 3)
      if (lid[i + 2] < 0.05) {
        if (lid[i] < x0) x0 = lid[i];
        if (lid[i] > x1) x1 = lid[i];
      }
    return x1 - x0;
  };
  const square = buildBox({ ...boxBase, plugChamferMm: 0 });
  const cham = buildBox({ ...boxBase, plugChamferMm: boxBase.plugDepthMm });
  check(
    bedWidth(square) > 0 && bedWidth(cham) < bedWidth(square) - 5,
    `plug chamfer insets the bed footprint (${bedWidth(square).toFixed(
      1
    )} → ${bedWidth(cham).toFixed(1)} mm)`
  );
  check(
    cham.parts.every((p) => boxDefects(p.positions) === 0),
    "chamfered plug stays watertight"
  );
  // the chamfer is a smooth 45° surface, not a heightfield staircase: inside the
  // band there must be no axis-aligned vertical "riser" faces, only tilted ones
  {
    const lid = cham.parts[1].positions;
    let risers = 0;
    let sloped = 0;
    for (let t = 0; t + 8 < lid.length; t += 9) {
      const az = lid[t + 2],
        bz = lid[t + 5],
        cz2 = lid[t + 8];
      if (!(az > 0.1 && bz > 0.1 && cz2 > 0.1)) continue; // inside the band
      if (!(az < 4.5 && bz < 4.5 && cz2 < 4.5)) continue;
      const ax = lid[t],
        ay = lid[t + 1];
      const bx = lid[t + 3],
        by = lid[t + 4];
      const cx = lid[t + 6],
        cy = lid[t + 7];
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const nx = (by - ay) * (cz2 - az) - (bz - az) * (cy - ay);
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz2 - az);
      const nzc = Math.abs(nz) / (Math.hypot(nx, ny, nz) || 1);
      if (nzc < 0.2) risers++;
      else if (nzc > 0.4 && nzc < 0.95) sloped++;
    }
    check(
      risers === 0 && sloped > 0,
      `plug chamfer is smooth, not stepped (${risers} risers, ${sloped} 45° faces)`
    );
  }
}

// ---- drawer cabinet: open-front cabinet + N drawers printed beside it ----
console.log("drawers:");
const drawerBase = {
  cabinetWidthMm: 150,
  cabinetDepthMm: 150,
  cabinetHeightMm: 150,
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
  resolution: 260,
  color: [240, 200, 40] as RGB,
  drawerColor: [240, 240, 240] as RGB,
  frontColor: [245, 245, 250] as RGB,
  trayWallStyle: "solid" as const,
  hexMm: 10,
};
{
  const d = buildDrawers(drawerBase);
  const drawDefects = (p: number[]): number => {
    const { holes, bad } = analyzeEdges(p);
    return holes + bad;
  };
  check(
    d.parts.length === 1 + 2 * d.drawerCount,
    `parts = cabinet (with shelves) + N fronts + N trays (${d.parts.length})`
  );
  check(
    !d.parts.some((p) => p.name === "Shelves"),
    "the shelves are part of the cabinet, not a separate part"
  );

  // the second preview: the same drawers pushed home into the cabinet
  {
    const a = d.assembled.parts;
    const span = (p: number[], axis: number): [number, number] => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = axis; i < p.length; i += 3) {
        if (p[i] < lo) lo = p[i];
        if (p[i] > hi) hi = p[i];
      }
      return [lo, hi];
    };
    const fronts = a.filter((p) => p.name.startsWith("Front"));
    const trays = a.filter((p) => p.name.startsWith("Tray"));
    check(
      a.length === 1 + 2 * d.drawerCount &&
        a[0].name === "Cabinet" &&
        fronts.length === d.drawerCount &&
        trays.length === d.drawerCount,
      `assembled pose = cabinet + N fronts + N trays (${a.length})`
    );
    check(
      fronts.every((p) => {
        const [y0, y1] = span(p.positions, 1);
        return (
          Math.abs(y0) < 1e-6 && Math.abs(y1 - drawerBase.frontMm) < 1e-6
        );
      }),
      "assembled fronts fill the cube's front slab, flush with the front plane"
    );
    // the fronts cover the whole front: the bottom one starts at the cabinet's
    // floor, the top one ends at its roof, and only `gap` sits between them —
    // otherwise the shelves show through as banding
    const zRanges = fronts
      .map((p) => span(p.positions, 2))
      .sort((a, b) => a[0] - b[0]);
    const frontGaps = zRanges.slice(1).map((r, i) => r[0] - zRanges[i][1]);
    check(
      Math.abs(zRanges[0][0]) < 1e-6 &&
        Math.abs(
          zRanges[zRanges.length - 1][1] - drawerBase.cabinetHeightMm
        ) < 1e-6 &&
        frontGaps.every((g) => Math.abs(g - drawerBase.gapMm) < 1e-6),
      `fronts reach the cabinet's bottom and top, ${drawerBase.gapMm} mm apart (${frontGaps
        .map((g) => g.toFixed(2))
        .join(", ")} mm)`
    );
    // ...while the trays still fit inside their compartments
    check(
      trays.every((p, k) => {
        const compTop =
          drawerBase.floorMm +
          k * (d.compartmentHeightMm + drawerBase.shelfMm) +
          d.compartmentHeightMm;
        return span(p.positions, 2)[1] <= compTop + 1e-6;
      }),
      "assembled trays stay under their compartment's shelf"
    );
    const trayW =
      drawerBase.cabinetWidthMm -
      2 * drawerBase.wallMm -
      2 * drawerBase.fitClearanceMm;
    check(
      // a drawer pulls most of the way out, but stays engaged
      d.assembled.openMm > drawerBase.frontMm &&
        d.assembled.openMm <
          (drawerBase.cabinetDepthMm -
            drawerBase.wallMm -
            drawerBase.fitClearanceMm) *
            0.9,
      `the assembled preview can open the drawers (${d.assembled.openMm.toFixed(
        0
      )} mm of travel)`
    );
    check(
      trays.every((p) => {
        const [x0, x1] = span(p.positions, 0);
        const [y0, y1] = span(p.positions, 1);
        return (
          // the tenons reach back into the panel's groove …
          y0 > 1e-6 &&
          y0 < drawerBase.frontMm - 1e-6 &&
          // and the tray itself stays inside the cavity
          y1 <= drawerBase.cabinetDepthMm - drawerBase.wallMm + 1e-6 &&
          Math.abs(x0 - (drawerBase.cabinetWidthMm - trayW) / 2) < 1e-6 &&
          x1 <= drawerBase.cabinetWidthMm + 1e-6
        );
      }),
      "assembled trays sit behind the fronts, tenons in the grooves and centred"
    );
    check(
      trays.every(
        (p, k) =>
          Math.abs(
            span(p.positions, 2)[0] -
              (drawerBase.floorMm +
                k * (d.compartmentHeightMm + drawerBase.shelfMm))
          ) < 1e-6
      ),
      "assembled trays stack one per shelf, each on its compartment floor"
    );
    check(
      Math.abs(d.assembled.bboxMm.x - drawerBase.cabinetWidthMm) < 1e-6 &&
        Math.abs(d.assembled.bboxMm.y - drawerBase.cabinetDepthMm) < 1e-6 &&
        Math.abs(d.assembled.bboxMm.z - drawerBase.cabinetHeightMm) < 1e-6,
      `a closed chest is exactly the cube (${d.assembled.bboxMm.x.toFixed(1)} x ${d.assembled.bboxMm.y.toFixed(1)} x ${d.assembled.bboxMm.z.toFixed(1)} mm)`
    );
  }
  check(
    d.parts.every((p) => drawDefects(p.positions) === 0),
    "every drawer part is watertight"
  );
  check(
    d.parts.every((p) => p.positions.length > 0 && p.positions.length % 9 === 0),
    "drawer part positions are valid triangle soups"
  );
  check(
    d.parts
      .filter((p) => p.name.startsWith("Front") || p.name.startsWith("Tray"))
      .every((p) => countFlippedFaces(p.positions) === 0),
    "drawer fronts and trays are wound outward (no see-through groove floors)"
  );
  check(
    Math.abs(d.widthMm - 150) < 1e-6 && Math.abs(d.heightMm - 150) < 1e-6,
    `cabinet footprint matches the grid (${d.widthMm.toFixed(1)} x ${d.heightMm.toFixed(1)} mm)`
  );
  check(
    Math.abs(d.depthMm - 150) < 1e-6,
    `cabinet height (${d.depthMm} mm)`
  );
  check(
    Math.abs(d.compartmentHeightMm - (150 - 4 - 4 - 2 * 4) / 3) < 1e-6,
    `compartment height = interior / N (${d.compartmentHeightMm.toFixed(2)} mm)`
  );
  check(
    d.preview.length === d.gw * d.gh * 4,
    `2D preview matches the grid (${d.gw}x${d.gh})`
  );
  // wall corner stands full height; the cavity floor is the floor thickness
  check(
    Math.abs(d.heightAt(1, 75) - 150) < 1e-6,
    `wall stands full height (${d.heightAt(1, 75)})`
  );
  check(
    Math.abs(d.heightAt(75, 20) - 4) < 1e-6,
    `interior floor = floor thickness (${d.heightAt(75, 20)})`
  );
  // drawers print beside the cabinet, so the layout is wider than the cabinet
  check(
    d.bboxMm.x > d.widthMm + 20 && d.bboxMm.z <= d.depthMm + 1e-6,
    `layout places drawers beside the cabinet (bbox ${d.bboxMm.x.toFixed(
      0
    )} mm, height ${d.bboxMm.z.toFixed(1)} mm)`
  );

  // a single-drawer cabinet has no shelves part (cabinet + drawer)
  const one = buildDrawers({ ...drawerBase, drawerCount: 1 });
  check(
    one.parts.length === 3 &&
      one.parts.every((p) => drawDefects(p.positions) === 0),
    "1-drawer cabinet is 3 watertight parts (cabinet + front + tray)"
  );
  // with no welded shelves every part is a clean closed solid, so the cabinet's
  // winding can be checked too
  check(
    one.parts.every((p) => countFlippedFaces(p.positions) === 0),
    "1-drawer parts are wound outward (cabinet, front and tray)"
  );
  // a full sweep of drawer counts stays watertight (and outward-wound)
  let sweepBad = 0;
  let sweepFlip = 0;
  for (let nc = 1; nc <= 6; nc++) {
    const r = buildDrawers({ ...drawerBase, drawerCount: nc });
    sweepBad += r.parts.reduce((s, p) => s + drawDefects(p.positions), 0);
    sweepFlip += r.parts
      .filter((p) => p.name.startsWith("Front") || p.name.startsWith("Tray"))
      .reduce((s, p) => s + countFlippedFaces(p.positions), 0);
  }
  check(sweepBad === 0, `drawer counts 1..6 stay watertight (${sweepBad} defects)`);
  check(sweepFlip === 0, `drawer counts 1..6 wind every face outward (${sweepFlip})`);

  // the groove depth is derived from the panel thickness (and clamped), so the
  // see-through-floor degeneracy must not come back at any thickness
  let frontFlip = 0;
  for (const fm of [2, 3, 4, 5, 6, 8]) {
    const r = buildDrawers({ ...drawerBase, frontMm: fm });
    frontFlip += r.parts
      .filter((p) => p.name.startsWith("Front") || p.name.startsWith("Tray"))
      .reduce((s, p) => s + countFlippedFaces(p.positions), 0);
  }
  check(
    frontFlip === 0,
    `front thicknesses 2..8 mm wind every face outward (${frontFlip})`
  );

  // the chamfer shrinks the bed-level footprint (the bottom face is inset by c)
  const bedMinX = (p: number[]): number => {
    let m = Infinity;
    for (let i = 0; i < p.length; i += 3) if (p[i + 2] < 0.05 && p[i] < m) m = p[i];
    return m;
  };
  const square = buildDrawers({ ...drawerBase, chamferMm: 0 });
  const bevelled = buildDrawers({ ...drawerBase, chamferMm: 3 });
  check(
    Math.abs(bedMinX(square.parts[0].positions)) < 1e-6 &&
      Math.abs(bedMinX(bevelled.parts[0].positions) - 3) < 1e-6,
    `chamfer insets the bed-level footprint (${bedMinX(
      square.parts[0].positions
    ).toFixed(1)} → ${bedMinX(bevelled.parts[0].positions).toFixed(1)} mm)`
  );
  // the shell spans the cube from its front plane back, so its own front face is
  // the cube's chamfered cross-section (full width/height, corners cut by `c`) —
  // the flush drawer fronts carry the same cross-section and close it
  {
    const pos = d.parts[0].positions;
    const shellFront = drawerBase.cabinetDepthMm - drawerBase.frontMm;
    let fx0 = Infinity, fx1 = -Infinity, fy0 = Infinity, fy1 = -Infinity;
    for (let i = 0; i + 2 < pos.length; i += 3) {
      // print space is (x, z, D − y), so the shell's front face is at pz = D − front
      if (Math.abs(pos[i + 2] - shellFront) > 1e-6) continue;
      fx0 = Math.min(fx0, pos[i]);
      fx1 = Math.max(fx1, pos[i]);
      fy0 = Math.min(fy0, pos[i + 1]);
      fy1 = Math.max(fy1, pos[i + 1]);
    }
    check(
      Math.abs(fx0) < 1e-6 &&
        Math.abs(fx1 - drawerBase.cabinetWidthMm) < 1e-6 &&
        Math.abs(fy0) < 1e-6 &&
        Math.abs(fy1 - drawerBase.cabinetHeightMm) < 1e-6,
      `the cabinet's front face reaches the full cube width/height (${fx0.toFixed(
        0
      )}..${fx1.toFixed(0)} x ${fy0.toFixed(0)}..${fy1.toFixed(0)})`
    );
  }
  // ...and its chamfered cross-section is continuous with the fronts, so the
  // closed chest is a clean 45° chamfered cube: the four front-to-back corner
  // edges are cut by `c` across the whole depth, not ramped in behind the front
  // slab (the cabinet no longer fades its bevel to nothing at the front face)
  {
    const parts = d.assembled.parts.map((p) => p.positions);
    const leftAt = (y: number, z: number): number => {
      let m = Infinity;
      for (const pos of parts) {
        const t = rayHit(pos, [-50, y, z], [1, 0, 0]);
        if (t < Infinity) m = Math.min(m, -50 + t);
      }
      return m;
    };
    let worst = 0;
    for (let y = d.chamferMm; y <= 2 * drawerBase.frontMm; y += 0.5) {
      worst = Math.max(worst, Math.abs(leftAt(y, 0.5) - (d.chamferMm - 0.5)));
    }
    check(
      worst < 1e-6,
      `a closed chest is a clean 45° chamfered cube (corner off by ${worst.toFixed(
        3
      )} mm)`
    );
  }

  // ...and the cube's front chamfers come from the drawer fronts: the outermost
  // panels are cut back at their outer ends, the middle ones stay square
  {
    // panels are laid out unrotated: print y = thickness, print z = height
    const ends = (P: number[]) => {
      let yMin = Infinity;
      for (let i = 1; i < P.length; i += 3) yMin = Math.min(yMin, P[i]);
      let lo = Infinity, hi = -Infinity, loFront = Infinity, hiFront = -Infinity;
      for (let i = 0; i + 2 < P.length; i += 3) {
        const z = P[i + 2];
        lo = Math.min(lo, z);
        hi = Math.max(hi, z);
        if (Math.abs(P[i + 1] - yMin) < 1e-6) {
          loFront = Math.min(loFront, z); // its front face
          hiFront = Math.max(hiFront, z);
        }
      }
      return { lo, hi, loFront, hiFront };
    };
    const panel = (n: string) => d.parts.find((p) => p.name === n)!.positions;
    const top = ends(panel("Front 3"));
    const mid = ends(panel("Front 2"));
    const bot = ends(panel("Front 1"));
    check(
      top.hi - top.hiFront > 0.5 &&
        bot.loFront - bot.lo > 0.5 &&
        Math.abs(mid.hi - mid.hiFront) < 1e-6 &&
        Math.abs(mid.loFront - mid.lo) < 1e-6,
      `the outermost fronts carry the cube's end chamfers (top ${(
        top.hi - top.hiFront
      ).toFixed(1)}, bottom ${(bot.loFront - bot.lo).toFixed(1)} mm)`
    );
  }
  const panelW = (r: ReturnType<typeof buildDrawers>): number => {
    const p = r.parts.find((q) => q.name === "Front 1")!.positions;
    let x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < x0) x0 = p[i];
      if (p[i] > x1) x1 = p[i];
    }
    return x1 - x0;
  };
  check(
    Math.abs(panelW(bevelled) - 150) < 1e-6,
    `the flush drawer front spans the full cube width (${panelW(bevelled).toFixed(
      1
    )} mm)`
  );
  // a chamfer larger than the walls/roof is clamped with a warning
  const bigCh = buildDrawers({ ...drawerBase, chamferMm: 40 });
  check(
    bigCh.chamferMm < 40 && bigCh.warnings.some((w) => /Chamfer/.test(w)),
    `an over-large chamfer is clamped and warned (${bigCh.chamferMm.toFixed(1)} mm)`
  );
  {
    let chBad = 0;
    for (const cc of [0, 1, 2, 3]) {
      const r = buildDrawers({ ...drawerBase, chamferMm: cc });
      chBad += r.parts.reduce((s, p) => s + drawDefects(p.positions), 0);
    }
    check(chBad === 0, `chamfers 0..3 mm stay watertight (${chBad} defects)`);
  }

  // each shelf is two side rails with the middle open (not a full slab), welded
  // into the cabinet part
  {
    const cab = d.parts[0];
    let midVertices = 0;
    for (let i = 0; i < cab.positions.length; i += 3) {
      const x = cab.positions[i];
      if (
        x > drawerBase.wallMm + drawerBase.shelfRailMm + 1 &&
        x <
          drawerBase.cabinetWidthMm -
            drawerBase.wallMm -
            drawerBase.shelfRailMm -
            1
      ) {
        midVertices++;
      }
    }
    check(
      midVertices === 0,
      `shelf rails are side rails, not full slabs (${midVertices} mid-span vertices)`
    );
  }
  // the cube prints on its back: the back face on the bed and the opening up
  {
    const lying = buildDrawers({
      ...drawerBase,
      cabinetDepthMm: 60,
      cabinetHeightMm: 110,
    });
    const cab = lying.parts[0].positions;
    let z0 = Infinity,
      z1 = -Infinity,
      y1 = -Infinity;
    for (let i = 0; i < cab.length; i += 3) {
      if (cab[i + 2] < z0) z0 = cab[i + 2];
      if (cab[i + 2] > z1) z1 = cab[i + 2];
      if (cab[i + 1] > y1) y1 = cab[i + 1];
    }
    // the shell's front face is held `frontMm` back (the drawer fronts fill that
    // slab), so its own thickness is the cabinet depth minus the front panel
    check(
      Math.abs(z0) < 1e-6 &&
        Math.abs(z1 - (60 - drawerBase.frontMm)) < 1e-6 &&
        Math.abs(y1 - 110) < 1e-6,
      `cube lies on its back with the opening up (z ${z0.toFixed(0)}..${z1.toFixed(
        0
      )}, y up to ${y1.toFixed(0)})`
    );
    // ...and the opening really is on top: nothing spans the cavity up there
    let overCavity = 0;
    for (let i = 0; i < cab.length; i += 3) {
      if (
        cab[i + 2] > 59.5 &&
        cab[i] > 15 &&
        cab[i] < 135 &&
        cab[i + 1] > 15 &&
        cab[i + 1] < 95
      ) {
        overCavity++;
      }
    }
    check(
      overCavity === 0,
      `the opening faces up (${overCavity} verts over the cavity top)`
    );
  }

  // each drawer is a separate front + tray, joined by a dovetail cut into the
  // tray's exposed wall ends (the tray's front is open — the panel closes it)
  {
    const FOFF = 150 + 6; // front column
    const TOFF = 2 * 150 + 12; // tray column
    const front = d.parts.find((p) => p.name === "Front 1")!;
    const tray = d.parts.find((p) => p.name === "Tray 1")!;
    const xsAt = (P: number[], y: number): number[] => {
      const list: number[] = [];
      for (let i = 0; i < P.length; i += 3)
        if (Math.abs(P[i + 1] - y) < 1e-6) list.push(P[i]);
      return list;
    };
    // centres of adjacent x pairs (a trapezoid's two base corners)
    const centres = (v: number[]): number[] => {
      const s = [...new Set(v.map((x) => +x.toFixed(4)))].sort((a, b) => a - b);
      const c: number[] = [];
      for (let i = 0; i + 1 < s.length; i += 2) c.push((s[i] + s[i + 1]) / 2);
      return c;
    };
    // frontMm 5, chamfer 3 -> dovetail depth = clamp(min(2.5, 5 − 3 − 0.2), 1.2, 3)
    const dvDepth = Math.max(
      1.2,
      Math.min(
        3,
        Math.min(drawerBase.frontMm * 0.5, drawerBase.frontMm - 3 - 0.2)
      )
    );
    const gBase = xsAt(front.positions, drawerBase.frontMm - dvDepth).map((x) => x - FOFF);
    check(
      centres(gBase).length === 2,
      `the front carries two dovetail grooves (${centres(gBase).length} pairs)`
    );
    const tTip = xsAt(tray.positions, -dvDepth).map((x) => x - TOFF);
    let tMin = Infinity,
      tMax = -Infinity;
    for (let i = 0; i < tray.positions.length; i += 3) {
      if (tray.positions[i + 1] < tMin) tMin = tray.positions[i + 1];
      if (tray.positions[i + 1] > tMax) tMax = tray.positions[i + 1];
    }
    // the tray runs from the panel's back face into the cavity: opening depth
    // (D − wall − frontMm) minus the fit clearance, plus the tenon's reach
    const trayDepth =
      drawerBase.cabinetDepthMm -
      drawerBase.wallMm -
      drawerBase.frontMm -
      drawerBase.fitClearanceMm;
    check(
      centres(tTip).length === 2 && tMax - tMin > trayDepth + 1,
      `the tray's wall ends carry matching tenons (depth ${(tMax - tMin).toFixed(
        1
      )} > ${trayDepth.toFixed(1)} mm)`
    );
    // the grooves sit over the tenons (the tray is centred under the panel)
    const gc = centres(gBase);
    const tc = centres(tTip);
    const txo = 4.3; // (W − trayW) / 2
    check(
      gc.length === 2 &&
        tc.length === 2 &&
        gc.every((c, i) => Math.abs(c - tc[i] - txo) < 0.05),
      `the grooves line up with the tenons (front ${gc.join(",")} vs tray ${tc.join(",")})`
    );
    // the tray's front is open: nothing spans the opening above the floor
    let overOpening = 0;
    for (let i = 0; i < tray.positions.length; i += 3) {
      const x = tray.positions[i] - TOFF;
      const y = tray.positions[i + 1];
      const z = tray.positions[i + 2];
      if (Math.abs(y) < 1e-6 && x > 20 && x < 130 && z > 3.5) overOpening++;
    }
    check(
      overOpening === 0,
      `the tray's front is open (${overOpening} verts across the opening)`
    );
  }
  // hexagon-pattern tray walls add geometry but stay watertight
  {
    const hex = buildDrawers({
      ...drawerBase,
      trayWallStyle: "hex" as const,
      hexMm: 10,
    });
    const tris = (r: ReturnType<typeof buildDrawers>): number =>
      r.parts.reduce((s, p) => s + p.positions.length / 9, 0);
    check(
      tris(hex) > tris(d) + 100,
      `hex tray walls add geometry (${tris(d)} → ${tris(hex)} triangles)`
    );
    check(
      hex.parts.every((p) => drawDefects(p.positions) === 0),
      "hex-walled trays stay watertight"
    );
  }
}


console.log("exports:");
async function main() {
  // 3MF from the mosaic parts
  const parts = meshPartPositions(mosaic);
  const blob = await build3MF(parts);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const names = Object.keys(zip.files).sort();
  check(names.includes("[Content_Types].xml"), "3MF contains [Content_Types].xml");
  check(names.includes("_rels/.rels"), "3MF contains _rels/.rels");
  check(names.includes("3D/3dmodel.model"), "3MF contains 3D/3dmodel.model");
  const model = await zip.file("3D/3dmodel.model")!.async("string");
  check((model.match(/<object /g) || []).length === 5, "3MF has 5 objects (4 skins + base)");
  check((model.match(/<item /g) || []).length === 5, "3MF build has 5 items");
  check(
    (model.match(/<m:colorgroup /g) || []).length === 1,
    "3MF has 1 colorgroup"
  );
  check(
    (model.match(/<m:color /g) || []).length === 5,
    "3MF colorgroup has 5 colors"
  );
  check(
    (model.match(/pid="1" pindex=/g) || []).length === 5,
    "all 5 objects reference the colorgroup"
  );
  const triCount = (model.match(/<triangle /g) || []).length;
  const coloredTris = (model.match(/pid="1" p1="\d+"\/>/g) || []).length;
  check(
    triCount > 0 && triCount === coloredTris,
    `every triangle carries colorgroup pid/p1 (${coloredTris}/${triCount})`
  );
  check(model.includes('unit="millimeter"'), "3MF units are millimetres");
  check(/<m:color color="#[0-9A-F]{8}"/.test(model), "3MF colors are #RRGGBBAA");

  // Bambu Studio metadata: extruder mapping + filament colors
  check(
    names.includes("Metadata/model_settings.config"),
    "3MF contains Metadata/model_settings.config"
  );
  check(
    names.includes("Metadata/project_settings.config"),
    "3MF contains Metadata/project_settings.config"
  );
  const ms = await zip.file("Metadata/model_settings.config")!.async("string");
  check((ms.match(/<object /g) || []).length === 5, "model_settings has 5 objects");
  for (let e = 1; e <= 5; e++) {
    check(
      ms.includes(`key="extruder" value="${e}"`),
      `model_settings assigns extruder ${e}`
    );
  }
  const ps = JSON.parse(
    await zip.file("Metadata/project_settings.config")!.async("string")
  );
  check(
    Array.isArray(ps.filament_colour) && ps.filament_colour.length === 5,
    "project settings: 5 filament colours"
  );
  check(
    Array.isArray(ps.nozzle_diameter) &&
      ps.nozzle_diameter.length === 5 &&
      ps.nozzle_diameter.every((d: string) => d === "0.4"),
    "nozzle_diameter: 5 entries (Bambu config validity check)"
  );
  check(
    Array.isArray(ps.extruder_type) && ps.extruder_type.length === 5,
    "extruder_type: 5 entries matching nozzle_diameter size"
  );

  // lithophane 3MF = single part
  const lithoBlob = await build3MF(meshPartPositions(litho));
  const lithoZip = await JSZip.loadAsync(await lithoBlob.arrayBuffer());
  const lithoModel = await lithoZip.file("3D/3dmodel.model")!.async("string");
  check(
    (lithoModel.match(/<object /g) || []).length === 1,
    "lithophane 3MF has 1 object"
  );
  check(
    (lithoModel.match(/<m:color /g) || []).length === 1,
    "lithophane 3MF colorgroup has 1 color"
  );

  // CMYK 3MF = 4 ordered parts
  const cmykBlob = await build3MF(meshPartPositions(cmykProc));
  const cmykZip = await JSZip.loadAsync(await cmykBlob.arrayBuffer());
  const cmykModel = await cmykZip.file("3D/3dmodel.model")!.async("string");
  check(
    (cmykModel.match(/<object /g) || []).length === 4,
    "CMYK 3MF has 4 objects"
  );
  check(
    /Cyan/.test(cmykModel) && /Magenta/.test(cmykModel) && /Yellow/.test(cmykModel) && /White/.test(cmykModel),
    "CMYK 3MF part names present"
  );

  // binary STL layout
  const stl = buildSTL(parts[0].positions);
  const tris = parts[0].positions.length / 9;
  check(
    stl.byteLength === 84 + tris * 50,
    `binary STL size correct (${stl.byteLength})`
  );
  check(new DataView(stl).getUint32(80, true) === tris, "STL triangle count header");

  // STL zip with one file per part (skins + base)
  const zipBlob = await buildSTLZip(parts);
  const szip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
  check(
    Object.keys(szip.files).filter((n) => n.endsWith(".stl")).length === 5,
    "STL zip contains 5 files"
  );

  // variable count 3MF export (e.g. 6-part export)
  const p6 = autoPalette(collectPixels(data), 6);
  const mosaic6 = processImageData(quadImage, p6, 40, 5, "mosaic");
  const p6Parts = meshPartPositions(mosaic6);
  check(p6Parts.length === 7, "6-color positions length is 7 (6 skins + base)");
  const m6Blob = await build3MF(p6Parts);
  const m6Zip = await JSZip.loadAsync(await m6Blob.arrayBuffer());
  const m6Model = await m6Zip.file("3D/3dmodel.model")!.async("string");
  check(
    (m6Model.match(/<object /g) || []).length === 7,
    "6-color 3MF has 7 objects"
  );
  check(
    (m6Model.match(/<m:color /g) || []).length === 7,
    "6-color 3MF colorgroup has 7 colors"
  );
  check(
    m6Model.includes("<metadata name=\"Title\">7-color image print</metadata>"),
    "7-part 3MF metadata title is 7-color"
  );
  const m6ms = await m6Zip.file("Metadata/model_settings.config")!.async("string");
  check((m6ms.match(/<object /g) || []).length === 7, "7-part model_settings has 7 objects");
  const m6ps = JSON.parse(await m6Zip.file("Metadata/project_settings.config")!.async("string"));
  check(m6ps.filament_colour.length === 7, "7-part project settings has 7 filament colours");
  check(m6ps.nozzle_diameter.length === 7, "7-part project settings has 7 nozzle diameters");

  // terrain export: terrain + frame parts bundle into one 3MF
  const terrBlob = await build3MF(terrainFramed.parts);
  const terrZip = await JSZip.loadAsync(await terrBlob.arrayBuffer());
  const terrModel = await terrZip.file("3D/3dmodel.model")!.async("string");
  check(
    (terrModel.match(/<object /g) || []).length === 2,
    "terrain 3MF has 2 objects (terrain + frame)"
  );
  check(
    /Terrain/.test(terrModel) && /Base plate/.test(terrModel),
    "terrain 3MF part names present"
  );

  // frame export: body (+ lip) bundle into one 3MF
  const frameBlob = await build3MF(
    lipFrame.parts.map((p) => ({
      name: p.name,
      color: p.color,
      positions: p.positions,
    }))
  );
  const frameZip = await JSZip.loadAsync(await frameBlob.arrayBuffer());
  const frameModel = await frameZip.file("3D/3dmodel.model")!.async("string");
  check(
    (frameModel.match(/<object /g) || []).length === 2 &&
      /Frame body/.test(frameModel) &&
      /Frame lip/.test(frameModel),
    "lip frame 3MF has 2 objects (body + lip)"
  );

  // drawer cabinet export: N + 2 parts bundle into one 3MF
  const drawCab = buildDrawers(drawerBase);
  const drawBlob = await build3MF(
    drawCab.parts.map((p) => ({
      name: p.name,
      color: p.color,
      positions: p.positions,
    }))
  );
  const drawZip = await JSZip.loadAsync(await drawBlob.arrayBuffer());
  const drawModel = await drawZip.file("3D/3dmodel.model")!.async("string");
  check(
    (drawModel.match(/<object /g) || []).length === drawCab.parts.length &&
      /Front 1/.test(drawModel) &&
      /Tray 1/.test(drawModel) &&
      /Cabinet/.test(drawModel),
    `drawer 3MF has ${drawCab.parts.length} objects (cabinet + fronts + trays)`
  );


// ---- line art fill: enclosed areas become solid, counters stay open --------
{
  const FW = 30;
  const FH = 30;
  const grid = new Uint8Array(FW * FH).fill(EMPTY);
  const set = (x: number, y: number) => {
    grid[y * FW + x] = 0;
  };
  // a 1-cell outline with a 1-cell gap at the top of the outer ring
  for (let x = 4; x <= 25; x++) {
    set(x, 4);
    set(x, 25);
  }
  for (let y = 4; y <= 25; y++) {
    set(4, y);
    set(25, y);
  }
  grid[4 * FW + 14] = EMPTY;
  // the counter's ring (a letter-O hole)
  for (let x = 11; x <= 18; x++) {
    set(x, 11);
    set(x, 18);
  }
  for (let y = 11; y <= 18; y++) {
    set(11, y);
    set(18, y);
  }
  const art = { grid, gw: FW, gh: FH };
  check(isLineArtDesign(art), "a sparse outline on empty cells reads as line art");
  check(dominantDesignColour(art) === 0, "the dominant line-art colour is found");
  const filled = fillEnclosedDesign(art, 0, 1);
  const at = (x: number, y: number) => filled.design.grid[y * FW + x];
  check(
    filled.enclosedComponents === 2 && filled.filledComponents === 1,
    `the body is filled and the counter is not (${filled.filledComponents}/${filled.enclosedComponents})`
  );
  check(at(6, 15) === 0, "the enclosed body becomes solid");
  check(at(15, 15) === EMPTY, "the counter of the outline stays open");
  check(at(1, 1) === EMPTY, "the outside of the outline stays empty");
  check(
    at(14, 4) === 0,
    "a one-cell gap in the outline is closed before filling"
  );
  check(
    filled.addedCells > 0 && countDesignColours(filled.design, 1)[0] > 0,
    `the fill adds cells to the ink colour (${filled.addedCells})`
  );
  const blankFill = fillEnclosedDesign(
    { grid: new Uint8Array(16).fill(EMPTY), gw: 4, gh: 4 },
    0
  );
  check(
    blankFill.addedCells === 0 && blankFill.enclosedComponents === 0,
    "an empty design is left untouched by the fill"
  );
}

// ---- drawer decoration: an image inlaid into the faces ----
{
  const DW = 48;
  const DH = 48;
  const design = new Uint8Array(DW * DH).fill(EMPTY);
  const DEC_BLACK = 0;
  const DEC_RED = 1;
  const DEC_BLACK_PAL: RGB = [20, 20, 20];
  const DEC_RED_PAL: RGB = [200, 40, 40];
  for (let y = 10; y < 38; y++) {
    for (let x = 10; x < 38; x++) {
      if (x < 14 || x > 33 || y < 14 || y > 33) design[y * DW + x] = DEC_BLACK;
    }
  }
  for (let y = 26; y < 34; y++) for (let x = 26; x < 34; x++) design[y * DW + x] = DEC_RED;
  for (let y = 26; y < 34; y++) design[y * DW + 44] = DEC_BLACK; // a 1-cell line
  design[4 * DW + 4] = DEC_BLACK; // a speck — dropped as unprintable

  const decorBase = {
    design: { grid: design, gw: DW, gh: DH },
    palette: [DEC_BLACK_PAL, DEC_RED_PAL] as RGB[],
    inlay: [true, true],
    faces: ["front", "back", "left", "right", "top", "bottom"] as DecorFace[],
    recessMm: 1.2,
    proudMm: 0.4,
    clearanceMm: 0.15,
    sizePct: 0.8,
    offset: [0, 0] as [number, number],
    background: "face" as const,
    backgroundInlay: true,
  };
  const decorDrawers = buildDrawers({ ...drawerBase, decor: decorBase });
  let decorBad = 0;
  let decorFlip = 0;
  for (const p of [...decorDrawers.parts, ...decorDrawers.assembled.parts]) {
    const e = analyzeEdges(p.positions);
    decorBad += e.holes + e.bad;
    decorFlip += countFlippedFaces(p.positions);
  }
  check(
    decorBad === 0 && decorFlip === 0,
    `every decorated part is watertight and wound outward (${decorBad} defects, ${decorFlip} flipped)`
  );
  const decorNames = decorDrawers.parts.map((p) => p.name);
  check(
    decorNames.includes("Back decor 1") &&
      decorNames.includes("Back base") &&
      decorNames.some((n) => /^Front \d decor 1$/.test(n)),
    "the decoration prints one part per colour plus the background plate"
  );
  check(
    decorDrawers.decor?.faces.length === 6 && (decorDrawers.decor?.partCount ?? 0) > 6,
    `all six faces carry a recess (${decorDrawers.decor?.faces.length} faces, ${decorDrawers.decor?.partCount} parts)`
  );
  // every piece on a cabinet face stays inside that face's own flat rectangle
  // (it would catch a frame that is the wrong size, e.g. not reaching the rear
  // chamfer on the side faces)
  {
    const inside = (name: string, face: DecorFace): string | null => {
      const fr = shellFaceFrame(
        face,
        drawerBase.cabinetWidthMm,
        Math.max(drawerBase.wallMm + 1, drawerBase.cabinetDepthMm - drawerBase.frontMm),
        drawerBase.cabinetHeightMm,
        decorDrawers.chamferMm
      );
      for (const p of decorDrawers.assembled.parts.filter((q) => q.name.startsWith(name))) {
        for (let i = 0; i + 2 < p.positions.length; i += 3) {
          const dx = p.positions[i] - fr.plane.O[0];
          const dy = p.positions[i + 1] - fr.plane.O[1];
          const dz = p.positions[i + 2] - fr.plane.O[2];
          const u = dx * fr.plane.U[0] + dy * fr.plane.U[1] + dz * fr.plane.U[2];
          const v = dx * fr.plane.V[0] + dy * fr.plane.V[1] + dz * fr.plane.V[2];
          if (u < -1e-6 || u > fr.w + 1e-6 || v < -1e-6 || v > fr.h + 1e-6) {
            return `${name} u=${u.toFixed(1)} v=${v.toFixed(1)} of ${fr.w.toFixed(
              1
            )}×${fr.h.toFixed(1)}`;
          }
        }
      }
      return null;
    };
    const escaped =
      inside("Back ", "back") ??
      inside("Left ", "left") ??
      inside("Right ", "right") ??
      inside("Top ", "top") ??
      inside("Bottom ", "bottom");
    check(escaped === null, `cabinet-face inlays stay inside their own face (${escaped ?? "ok"})`);
  }

  // the recess is really there: probe the assembled cabinet's back face
  const deckShellD = Math.max(
    drawerBase.wallMm + 1,
    drawerBase.cabinetDepthMm - drawerBase.frontMm
  );
  const deckCab = decorDrawers.assembled.parts.find((p) => p.name === "Cabinet")!;
  const deckFace = shellFaceFrame(
    "back",
    drawerBase.cabinetWidthMm,
    deckShellD,
    drawerBase.cabinetHeightMm,
    decorDrawers.chamferMm
  );
  const deckFg = layoutFace(decorBase.design, deckFace.w, deckFace.h, 0.8, [0, 0]);
  const deckUnion = unionMask(colourMasks(deckFg, decorBase.palette, decorBase.inlay));
  let deckCell: [number, number] | null = null;
  for (let y = 1; y + 1 < deckFg.gh && !deckCell; y++) {
    for (let x = 1; x + 1 < deckFg.gw; x++) {
      const i = y * deckFg.gw + x;
      if (deckUnion[i] && deckUnion[i - 1] && deckUnion[i + 1]) {
        deckCell = [x, y];
        break;
      }
    }
  }
  const [dcellX, dcellY] = deckCell!;
  const deckAt = (cx: number, cy: number) =>
    planePoint(
      deckFace.plane,
      (cx + 0.5) * deckFg.pixelMm,
      (deckFg.gh - cy - 0.5) * deckFg.pixelMm,
      0
    );
  const deckOn = deckAt(dcellX, dcellY);
  const deckHit = rayHit(
    deckCab.positions,
    [deckOn[0], drawerBase.cabinetDepthMm + 10, deckOn[2]],
    [0, -1, 0]
  );
  check(
    Math.abs(drawerBase.cabinetDepthMm + 10 - deckHit - (drawerBase.cabinetDepthMm - 1.2)) < 1e-6,
    "the recess floor sits 1.2 mm inside the back face"
  );
  const deckOff = planePoint(deckFace.plane, 1, 1, 0);
  const deckOffHit = rayHit(
    deckCab.positions,
    [deckOff[0], drawerBase.cabinetDepthMm + 10, deckOff[2]],
    [0, -1, 0]
  );
  check(Math.abs(deckOffHit - 10) < 1e-6, "the rest of the back face stays flush with the cube");

  // the front's decoration is split per drawer: every piece lies inside its own
  // panel's front face, and is raised by the requested proud height (front
  // parts sit on the outer face, so a raised applique cannot catch on a shelf)
  let frontEscape = 0;
  let frontDepthBad = 0;
  let frontMin = Infinity;
  let frontMax = -Infinity;
  for (let n = 1; n <= 6; n++) {
    const d = buildDrawers({
      ...drawerBase,
      drawerCount: n,
      decor: { ...decorBase, faces: ["front"] },
    });
    const panels = d.assembled.parts.filter((p) => /^Front( \d+)?$/.test(p.name));
    for (const piece of d.assembled.parts.filter((p) => /decor/.test(p.name))) {
      const k = Number(/^Front (\d+)/.exec(piece.name)?.[1] ?? "1");
      const panel = panels[k - 1];
      let px0 = Infinity, px1 = -Infinity, pz0 = Infinity, pz1 = -Infinity;
      for (let i = 0; i + 2 < panel.positions.length; i += 3) {
        px0 = Math.min(px0, panel.positions[i]);
        px1 = Math.max(px1, panel.positions[i]);
        pz0 = Math.min(pz0, panel.positions[i + 2]);
        pz1 = Math.max(pz1, panel.positions[i + 2]);
      }
      for (let i = 0; i + 2 < piece.positions.length; i += 3) {
        const x = piece.positions[i];
        const y = piece.positions[i + 1];
        const z = piece.positions[i + 2];
        if (x < px0 - 1e-6 || x > px1 + 1e-6 || z < pz0 - 1e-6 || z > pz1 + 1e-6) {
          frontEscape++;
        }
        if (y > drawerBase.frontMm + 1e-6) frontDepthBad++;
        frontMin = Math.min(frontMin, y);
        frontMax = Math.max(frontMax, y);
      }
    }
  }
  check(
    frontEscape === 0,
    `front inlays never reach past their own drawer panel (1–6 drawers, ${frontEscape})`
  );
  check(
    frontDepthBad === 0 && Math.abs(frontMin + decorBase.proudMm) < 1e-6,
    `front inlays sit proud of the front face (y ${frontMin.toFixed(
      2
    )}..${frontMax.toFixed(2)} for ${decorBase.proudMm} mm proud)`
  );

  // a raised applique: recess 0 prints the parts straight onto the face, with no
  // base plate (it would be a rectangular decal) and no pocket in the panel
  {
    const raised = buildDrawers({
      ...drawerBase,
      decor: {
        ...decorBase,
        faces: ["front"],
        recessMm: 0,
        proudMm: 3.5,
        backgroundInlay: true,
      },
    });
    check(
      raised.decor?.recessMm === 0,
      "a raised applique cuts no recess into the face"
    );
    check(
      !raised.parts.some((p) => /^Front( \d+)? base$/.test(p.name)) &&
        !raised.parts.some((p) => p.name === "Back base"),
      "a raised applique prints no base plate"
    );
    let proudBad = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of raised.assembled.parts.filter((q) => /^Front( \d+)? decor/.test(q.name))) {
      for (let i = 0; i + 2 < p.positions.length; i += 3) {
        minY = Math.min(minY, p.positions[i + 1]);
        maxY = Math.max(maxY, p.positions[i + 1]);
      }
      const e = analyzeEdges(p.positions);
      proudBad += e.holes + e.bad;
    }
    check(
      proudBad === 0 && Math.abs(minY + 3.5) < 1e-6 && maxY < -0.049 && maxY > -0.051,
      `raised front parts are 3.5 mm proud and watertight (y ${minY.toFixed(
        2
      )}..${maxY.toFixed(2)})`
    );
  }

  // chamfers 0–3 mm keep every decorated part clean
  let decorSweep = 0;
  for (const ch of [0, 1.5, 3]) {
    const d = buildDrawers({ ...drawerBase, chamferMm: ch, decor: decorBase });
    for (const p of [...d.parts, ...d.assembled.parts]) {
      const e = analyzeEdges(p.positions);
      decorSweep += e.holes + e.bad;
    }
  }
  check(decorSweep === 0, `decorated chests stay watertight for chamfers 0–3 mm (${decorSweep})`);

  // an empty / transparent design adds nothing at all
  const blank = buildDrawers({
    ...drawerBase,
    decor: {
      ...decorBase,
      design: { grid: new Uint8Array(DW * DH).fill(EMPTY), gw: DW, gh: DH },
    },
  });
  check(
    blank.parts.length === buildDrawers(drawerBase).parts.length &&
      blank.decor === undefined,
    "a blank design leaves the chest untouched"
  );

  // orientation: the design must read exactly as the image does — the image's
  // top is the top of the face as seen from outside, its left the left — so an
  // upside-down or mirrored inlay fails here
  {
    const ON = 32;
    const onGrid = new Uint8Array(ON * ON).fill(EMPTY);
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) onGrid[y * ON + x] = 0; // the image's top-left
    }
    const od = buildDrawers({
      ...drawerBase,
      decor: {
        ...decorBase,
        faces: ["back"],
        design: { grid: onGrid, gw: ON, gh: ON },
        palette: [DEC_BLACK_PAL],
        inlay: [true],
      },
    });
    const onShellD = Math.max(
      drawerBase.wallMm + 1,
      drawerBase.cabinetDepthMm - drawerBase.frontMm
    );
    const onFrame = shellFaceFrame(
      "back",
      drawerBase.cabinetWidthMm,
      onShellD,
      drawerBase.cabinetHeightMm,
      od.chamferMm
    );
    // project the ink's part onto the face plane: u runs right, v up, seen from
    // outside the face
    const ink = od.assembled.parts.find((p) => p.name === "Back decor 1")!;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i + 2 < ink.positions.length; i += 3) {
      const dx = ink.positions[i] - onFrame.plane.O[0];
      const dy = ink.positions[i + 1] - onFrame.plane.O[1];
      const dz = ink.positions[i + 2] - onFrame.plane.O[2];
      const u = dx * onFrame.plane.U[0] + dy * onFrame.plane.U[1] + dz * onFrame.plane.U[2];
      const v = dx * onFrame.plane.V[0] + dy * onFrame.plane.V[1] + dz * onFrame.plane.V[2];
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    check(
      u1 < onFrame.w * 0.55 && u0 > onFrame.w * 0.05,
      `the image's top-left ink lands on the face's left (u ${u0.toFixed(0)}–${u1.toFixed(0)} of ${onFrame.w.toFixed(0)})`
    );
    check(
      v0 > onFrame.h * 0.45 && v1 < onFrame.h * 0.95,
      `the image's top-left ink lands on the face's top, not upside down (v ${v0.toFixed(0)}–${v1.toFixed(0)} of ${onFrame.h.toFixed(0)})`
    );

    // the same reading on every face: the image's top-left corner lands on the
    // upper-left of each face as seen from outside it
    const faceEscape: string[] = [];
    for (const face of ["front", "back", "left", "right", "top", "bottom"] as DecorFace[]) {
      const fd = buildDrawers({
        ...drawerBase,
        decor: {
          ...decorBase,
          faces: [face],
          design: { grid: onGrid, gw: ON, gh: ON },
          palette: [DEC_BLACK_PAL],
          inlay: [true],
        },
      });
      const fr = shellFaceFrame(
        face,
        drawerBase.cabinetWidthMm,
        onShellD,
        drawerBase.cabinetHeightMm,
        fd.chamferMm
      );
      // the front contributes one piece per drawer panel, the rest one each
      const pieces = fd.assembled.parts.filter((p) =>
        face === "front"
          ? /^Front( \d+)? decor/.test(p.name)
          : p.name === `${DECOR_FACE_LABELS[face]} decor 1`
      );
      if (pieces.length === 0) {
        faceEscape.push(`${face}: no part`);
        continue;
      }
      let fu0 = Infinity, fu1 = -Infinity, fv0 = Infinity, fv1 = -Infinity;
      for (const piece of pieces) {
        for (let i = 0; i + 2 < piece.positions.length; i += 3) {
          const dx = piece.positions[i] - fr.plane.O[0];
          const dy = piece.positions[i + 1] - fr.plane.O[1];
          const dz = piece.positions[i + 2] - fr.plane.O[2];
          const u = dx * fr.plane.U[0] + dy * fr.plane.U[1] + dz * fr.plane.U[2];
          const v = dx * fr.plane.V[0] + dy * fr.plane.V[1] + dz * fr.plane.V[2];
          fu0 = Math.min(fu0, u);
          fu1 = Math.max(fu1, u);
          fv0 = Math.min(fv0, v);
          fv1 = Math.max(fv1, v);
        }
      }
      if (
        !(fu1 < fr.w * 0.55 && fu0 > fr.w * 0.05) ||
        !(fv0 > fr.h * 0.45 && fv1 < fr.h * 0.95)
      ) {
        faceEscape.push(`${face}: u ${fu0.toFixed(0)}–${fu1.toFixed(0)} v ${fv0.toFixed(0)}–${fv1.toFixed(0)}`);
      }
    }
    check(
      faceEscape.length === 0,
      `the design reads upright and unmirrored on every face (${faceEscape.join("; ") || "ok"})`
    );
  }


  const deep = buildDrawers({
    ...drawerBase,
    decor: { ...decorBase, recessMm: 40, faces: ["back"] },
  });
  check(
    (deep.decor?.recessMm ?? 0) < 40 &&
      deep.warnings.some((w) => /deeper than the material/i.test(w)),
    "a recess deeper than the walls is clamped with a warning"
  );

}

// ---- smooth shape contours (contour snapping) ----------------------------
{
  const GW = 200;
  const GH = 200;
  const S = 0.5;
  const sil = makeShapeSilhouette(
    { type: "circle", cx: 0.5, cy: 0.5, size: 1 },
    GW,
    GH
  );
  const z0 = new Float32Array(GW * GH);
  const z1 = new Float32Array(GW * GH);
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (sil.inside(x + 0.5, y + 0.5)) {
        const i = y * GW + x;
        z1[i] = 4;
      }
    }
  }
  const snap = shapeContourSnapper(sil, [0]);
  const plain = buildSnappedHeightfieldGeometry(z0, z1, GW, GH, S, null);
  const snapped = buildSnappedHeightfieldGeometry(z0, z1, GW, GH, S, snap);

  // support function h(theta) = max over vertices of (v.u); constant for a
  // circle, so its RMS deviation measures outline smoothness.
  const supportRms = (V: number[]): number => {
    const cx = (GW * S) / 2;
    const cy = (GH * S) / 2;
    const hs: number[] = [];
    for (let t = 0; t < 360; t += 0.5) {
      const ux = Math.cos((t * Math.PI) / 180);
      const uy = Math.sin((t * Math.PI) / 180);
      let h = -Infinity;
      for (let i = 0; i < V.length; i += 3) {
        const p = (V[i] - cx) * ux + (V[i + 1] - cy) * uy;
        if (p > h) h = p;
      }
      hs.push(h);
    }
    const m = hs.reduce((a, b) => a + b, 0) / hs.length;
    return Math.sqrt(hs.reduce((a, b) => a + (b - m) ** 2, 0) / hs.length);
  };
  const rPlain = supportRms(plain);
  const rSnap = supportRms(snapped);
  check(
    rSnap < rPlain * 0.8 && rSnap < 0.15 * S,
    `contour snapping smooths the circle outline (RMS ${rSnap.toFixed(4)} vs plain ${rPlain.toFixed(4)} mm)`
  );
  check(
    analyzeEdges(snapped).holes === 0 && analyzeEdges(snapped).bad === 0,
    "contour-snapped mesh is watertight"
  );
}

// ---- box/frame wall is a clean cylinder, not a pixel sawtooth ------------
{
  const b = buildBox({ ...boxBase, shapeType: "circle", lid: "none", resolution: 240 });
  const P = b.parts[0].positions;
  const cx = (b.gw * b.pixelSizeMm) / 2;
  const cy = (b.gh * b.pixelSizeMm) / 2;
  let wall = 0;
  let saw = 0;
  for (let i = 0; i < P.length; i += 9) {
    const ax = P[i], ay = P[i + 1], az = P[i + 2];
    const bx = P[i + 3], by = P[i + 4], bz = P[i + 5];
    const qx = P[i + 6], qy = P[i + 7], qz = P[i + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = qx - ax, vy = qy - ay, vz = qz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (Math.abs(nz) > 0.3) continue; // not a vertical face
    const mx = (ax + bx + qx) / 3 - cx;
    const my = (ay + by + qy) / 3 - cy;
    const ml = Math.hypot(mx, my) || 1;
    const dot = (nx * mx + ny * my) / ml;
    if (dot < 0.7) continue; // inward / not part of the outer wall
    wall++;
    if (Math.acos(Math.max(-1, Math.min(1, dot))) > (15 * Math.PI) / 180) saw++;
  }

  check(
    wall > 500 && saw / wall < 0.03,
    `circle box wall is a clean cylinder (${saw}/${wall} facets > 15 deg off radial)`
  );
}

// ---- shared print checks, material metrics and printer profile ------------
console.log("print checks / metrics / profile:");
{
  // A single 10 mm cell extruded to 10 mm is a 10 × 10 × 10 cube.
  const cube = buildMaskExtrusion(new Uint8Array([1]), 1, 1, 10, 0, 10);
  const m = checkMesh(cube);
  check(m.triangles === 12, `cube has 12 triangles (got ${m.triangles})`);
  check(m.vertices === 8, `cube welds to 8 vertices (got ${m.vertices})`);
  check(
    m.boundaryEdges === 0 && m.nonManifoldEdges === 0,
    `cube is watertight (${m.boundaryEdges} boundary, ${m.nonManifoldEdges} non-manifold)`
  );
  check(
    m.windingMismatchEdges === 0,
    `cube is wound outward (${m.windingMismatchEdges} mismatches)`
  );
  check(
    Math.abs(m.volumeMm3 - 1000) < 1e-6,
    `cube volume = 1000 mm³ (got ${m.volumeMm3.toFixed(3)})`
  );
  check(
    Math.abs(m.bedContactMm2 - 100) < 1e-6,
    `cube bed contact = 100 mm² (got ${m.bedContactMm2.toFixed(2)})`
  );
  check(m.components === 1, `cube has 1 component (got ${m.components})`);
  check(
    m.componentsNotOnBed === 0,
    `cube touches the bed (${m.componentsNotOnBed} floating)`
  );
  check(
    m.overhang45Mm2 < 1e-6,
    `cube has no >45° overhangs (got ${m.overhang45Mm2.toFixed(2)} mm²)`
  );

  const broken = cube.slice(0, cube.length - 9);
  check(
    checkMesh(broken).boundaryEdges > 0,
    "a missing triangle is reported as an open boundary"
  );

  const flipped = cube.slice();
  for (let k = 0; k < 3; k++) {
    const tmp = flipped[k + 3];
    flipped[k + 3] = flipped[k + 6];
    flipped[k + 6] = tmp;
  }
  check(
    checkMesh(flipped).windingMismatchEdges > 0,
    "an inverted triangle is reported as a winding mismatch"
  );

  const uniformlyInverted: number[] = [];
  for (let i = 0; i + 8 < cube.length; i += 9) {
    uniformlyInverted.push(
      cube[i],
      cube[i + 1],
      cube[i + 2],
      cube[i + 6],
      cube[i + 7],
      cube[i + 8],
      cube[i + 3],
      cube[i + 4],
      cube[i + 5]
    );
  }
  const inv = checkMesh(uniformlyInverted);
  check(
    inv.volumeMm3 < -1e-6 && inv.windingMismatchEdges === 0,
    "a uniformly inside-out part is caught by its negative volume"
  );

  const shifted = cube.map((v, i) => (i % 3 === 0 ? v + 20 : v));
  const both = checkParts([
    { name: "a", positions: cube },
    { name: "b", positions: shifted },
  ]);
  check(both.parts.length === 2, "checkParts reports each part");
  check(
    Math.abs(both.total.volumeMm3 - 2000) < 1e-6,
    `two cubes = 2000 mm³ (got ${both.total.volumeMm3.toFixed(3)})`
  );
  check(
    Math.abs(both.total.bbox.maxX - both.total.bbox.minX - 30) < 1e-6,
    "checkParts unions the bounding boxes"
  );

  check(
    Math.abs(gramsForVolume(1000, "pla") - 1.24) < 1e-6,
    "1000 mm³ of PLA = 1.24 g"
  );
  const metres = filamentMetres(1000);
  check(
    Math.abs(metres - 0.4157) < 0.001,
    `1000 mm³ ≈ 0.416 m of 1.75 mm filament (got ${metres.toFixed(4)})`
  );

  const badProfile = normalizeProfile({
    bedXmm: -5,
    nozzleMm: 9,
    filamentSlots: 0,
    layerHeightMm: 0.001,
    material: "unobtainium",
  });
  check(badProfile.bedXmm === 50, "profile clamps a negative bed to 50 mm");
  check(badProfile.nozzleMm === 2, "profile clamps a 9 mm nozzle to 2 mm");
  check(badProfile.filamentSlots === 1, "profile clamps slots to at least 1");
  check(badProfile.layerHeightMm === 0.04, "profile clamps layer height");
  check(badProfile.material === DEFAULT_PROFILE.material, "profile rejects unknown materials");
  const partialProfile = normalizeProfile({ bedXmm: 256 });
  check(
    partialProfile.bedXmm === 256 &&
      partialProfile.bedYmm === DEFAULT_PROFILE.bedYmm &&
      partialProfile.nozzleMm === DEFAULT_PROFILE.nozzleMm,
    "a partial stored profile keeps defaults for missing fields"
  );

  const mosaic = {
    mode: "mosaic",
    layerHeight: 0.2,
    depthMm: 1,
    mosaic: {
      hasBase: true,
      baseTopMm: 0.8,
      topMm: 0.2,
      baseColor: [0, 0, 0],
    },
    grid: new Uint8Array([0, 1, 0, 1]),
    gw: 4,
    gh: 1,
  } as unknown as ProcessedImage;
  const purge = estimatePurge(mosaic, "pla", 100);
  check(
    purge !== null && purge.transitionsPerLayer === 3,
    `purge counts 3 colour transitions (got ${purge?.transitionsPerLayer})`
  );
  check(
    purge !== null && purge.layers === 1 && purge.purgeEvents === 3,
    "purge covers the 1 skin layer"
  );
  check(
    purge !== null && Math.abs(purge.purgeMm3 - 300) < 1e-6,
    "purge volume = transitions × flush"
  );

  const layered = {
    mode: "layered",
    layerHeight: 0.2,
    bands: [
      { z0: 0, z1: 1, layer0: 1, layer1: 5 },
      { z0: 1, z1: 2, layer0: 6, layer1: 10 },
      { z0: 2, z1: 3, layer0: 11, layer1: 15 },
    ],
    depthMm: 3,
    grid: new Uint8Array(0),
    gw: 0,
    gh: 0,
  } as unknown as ProcessedImage;
  const steps = buildSwapPlan(layered);
  check(
    steps.length === 2 && steps[0].zMm === 1 && steps[0].layer === 6,
    "layered swap plan follows the band boundaries"
  );

  const ps = JSON.parse(
    buildProjectSettingsJson(
      [{ name: "part", color: [10, 20, 30], positions: cube }],
      {
        ...DEFAULT_PROFILE,
        id: "test",
        name: "Test printer",
        nozzleMm: 0.6,
        layerHeightMm: 0.16,
        material: "petg",
      }
    )
  );
  check(
    ps.nozzle_diameter?.[0] === "0.6",
    "3MF metadata uses the profile nozzle"
  );
  check(
    ps.filament_type?.[0] === "PETG",
    "3MF metadata uses the profile material"
  );
  check(
    ps.layer_height === "0.16" && ps.printer_model === "Test printer",
    "3MF metadata carries layer height and printer"
  );
}

  // ---- Print time estimate (lib/printMetrics.ts) ----
  {
    const base = estimatePrintMinutes(1000, 0.2);
    check(base > 1.5 && base < 3, "1000 mm³ at 0.2 mm estimates ≈2 min");
    check(
      estimatePrintMinutes(1000, 0.12) > base,
      "thinner layers estimate slower"
    );
    check(estimatePrintMinutes(0, 0.2) === 0, "zero volume estimates 0 min");
    check(formatDuration(42.4) === "~42 min", "formatDuration shows minutes");
    check(
      formatDuration(125) === "~2 h 5 min",
      "formatDuration shows hours + minutes"
    );
    check(formatDuration(120) === "~2 h", "formatDuration shows whole hours");
    check(formatDuration(0) === "–", "formatDuration handles zero");
  }
  {
    const card = buildPrintCard({
      title: "Test",
      profile: DEFAULT_PROFILE,
      check: checkParts([]),
      swapPlan: [],
      purge: null,
    });
    check(
      card.includes("Est. time:") && card.includes("(rough"),
      "print card includes the rough print-time estimate"
    );
  }

  // ---- Settings validation (lib/stateSchema.ts) ----
  {
    check(num(10, 20)(5, 15) === 10, "num clamps below the minimum");
    check(num(10, 20)(25, 15) === 20, "num clamps above the maximum");
    check(num(10, 20)("12.5", 15) === 12.5, "num accepts a numeric string");
    check(num(10, 20)(NaN, 15) === 15, "num falls back on NaN");
    check(num(10, 20)(Infinity, 15) === 15, "num falls back on Infinity");
    check(num(10, 20)(undefined, 15) === 15, "num falls back on undefined");
    check(int(1, 4)(2.6, 1) === 3, "int rounds");
    check(int(1, 4)(9, 1) === 4, "int clamps and rounds");
    check(
      bool(true, false) === true && bool("yes", false) === false,
      "bool only accepts booleans"
    );
    check(str(3)("abcdef", "") === "abc", "str truncates");
    check(str(3)(42, "d") === "d", "str falls back on non-strings");
    check(nullableStr(2)(null, "x") === null, "nullableStr accepts null");
    check(nullableStr(2)("abcd", null) === "ab", "nullableStr truncates");
    check(
      oneOf(["a", "b"] as const)("b", "a") === "b",
      "oneOf accepts a listed value"
    );
    check(
      oneOf(["a", "b"] as const)("z", "a") === "a",
      "oneOf rejects an unknown value"
    );
    const faces = oneOfList(["front", "back"] as const, 2);
    check(
      JSON.stringify(faces(["back", "back", "x", "front", "front"], [])) ===
        JSON.stringify(["back", "front"]),
      "oneOfList drops invalid/duplicate entries and caps the length"
    );
    check(
      JSON.stringify(boolList(3)([true, "x", true, true], [])) ===
        JSON.stringify([true, false, true]),
      "boolList coerces per index and caps the length"
    );
    check(
      JSON.stringify(rgb()([300, -5, 12.6], [0, 0, 0])) === "[255,0,13]",
      "rgb clamps and rounds"
    );
    check(
      JSON.stringify(rgb()("red", [1, 2, 3])) === "[1,2,3]",
      "rgb falls back on invalid input"
    );
    check(
      JSON.stringify(rgbList(2)([[1, 2, 3], "bad", [4, 5, 6], [7, 8, 9]], [])) ===
        "[[1,2,3],[4,5,6]]",
      "rgbList drops invalid entries and caps the length"
    );

    const schema = { a: num(0, 1), b: oneOf(["x", "y"] as const) };
    const defaults = { a: 0.5, b: "x" as "x" | "y" };
    const fixed = normalizeSettings({ a: 9, b: "q", extra: 1 }, defaults, schema);
    check(
      fixed.a === 1 && fixed.b === "x",
      "normalizeSettings clamps and replaces invalid fields"
    );
    check(!("extra" in fixed), "normalizeSettings drops unknown keys");
    const fromNull = normalizeSettings(null, defaults, schema);
    check(
      fromNull.a === 0.5 && fromNull.b === "x",
      "normalizeSettings falls back on non-object input"
    );
    const fromArray = normalizeSettings([1, 2], defaults, schema);
    check(
      fromArray.a === 0.5 && fromArray.b === "x",
      "normalizeSettings ignores array input"
    );
  }

  // ---- Tool settings normalizers (lib/toolSettings.ts) ----
  {
    // Shared link with an unknown shape type: used to throw inside the build.
    const badShape = normalizeImageSettings({
      shapeType: "bogus",
      resolution: 999999,
      widthMm: -5,
    });
    check(
      badShape.shapeType === "rectangle",
      "image: unknown shapeType falls back to rectangle"
    );
    check(
      badShape.resolution === 512,
      "image: resolution is clamped to the slider maximum"
    );
    check(
      badShape.widthMm === 40,
      "image: width is clamped to the slider minimum"
    );
    check(
      normalizeImageSettings({ shapeType: "heart" }).shapeType === "heart",
      "image: a valid shapeType is kept"
    );
    check(
      normalizeImageSettings({ depthMm: 3, mosaicTopMm: 9 }).mosaicTopMm === 3,
      "image: the mosaic skin never exceeds the plate thickness"
    );
    const layers = normalizeImageSettings({
      whiteMinLayers: 6,
      whiteMaxLayers: 4,
    });
    check(
      layers.whiteMaxLayers === 6,
      "image: the white-layer range never inverts"
    );
    check(
      JSON.stringify(normalizeImageSettings(null)) ===
        JSON.stringify(DEFAULT_IMAGE_SETTINGS),
      "image: null settings give the defaults"
    );
    check(
      normalizeImageSettings({ curveDeg: 720 }).curveDeg === 360 &&
        normalizeImageSettings({ mode: "bogus" }).mode === "mosaic",
      "image: curve and mode are clamped/validated"
    );

    // Shared link with resolution=100000: used to allocate a huge export grid.
    check(
      normalizeTerrainCfg(
        { resolution: 100000 },
        DEFAULT_TERRAIN_CFG
      ).resolution === 320,
      "terrain: resolution is capped at 320 px"
    );
    check(
      normalizeTerrainCfg({ bands: 99 }, DEFAULT_TERRAIN_CFG).bands === 6,
      "terrain: colour bands are capped at 6"
    );
    const bands = normalizeTerrainCfg(
      { bandColors: "nope" },
      DEFAULT_TERRAIN_CFG
    ).bandColors;
    check(
      bands.length === DEFAULT_TERRAIN_CFG.bandColors.length &&
        JSON.stringify(bands[0]) === JSON.stringify(DEFAULT_TERRAIN_CFG.bandColors[0]),
      "terrain: invalid band colours fall back to the default list"
    );
    check(
      normalizeTerrainCfg({ source: "wat" }, DEFAULT_TERRAIN_CFG).source ===
        DEFAULT_TERRAIN_CFG.source,
      "terrain: unknown source falls back"
    );
  }

  // ---- Remaining tool normalizers + URL state versioning ----
  {
    const badge = normalizeBadgeCfg(
      { shape: "nope", widthMm: 9999 },
      DEFAULT_BADGE_CFG
    );
    check(
      badge.shape === DEFAULT_BADGE_CFG.shape && badge.widthMm === 120,
      "badge: shape and width are validated"
    );
    const box = normalizeBoxCfg(
      { shapeType: "bogus", lid: "nope" },
      DEFAULT_BOX_CFG
    );
    check(
      box.shapeType === DEFAULT_BOX_CFG.shapeType &&
        box.lid === DEFAULT_BOX_CFG.lid,
      "box: shapeType and lid are validated"
    );
    check(
      normalizeFrameCfg({ shapeType: "shamrock" }, DEFAULT_FRAME_CFG)
        .shapeType === DEFAULT_FRAME_CFG.shapeType,
      "frame: a shape the frame cannot build falls back to rectangle"
    );
    const drawers = normalizeDrawersCfg(
      {
        decorFaces: ["front", "nope", "front"],
        drawerCount: 99,
        decorBackground: [10, 20, 30],
      },
      DEFAULT_DRAWERS_CFG
    );
    check(
      JSON.stringify(drawers.decorFaces) === '["front"]' &&
        drawers.drawerCount === 8 &&
        JSON.stringify(drawers.decorBackground) === "[10,20,30]",
      "drawers: faces, count and decor background are validated"
    );
    check(
      normalizeCoasterCfg({ shape: "sphere" }, DEFAULT_COASTER_CFG).shape ===
        DEFAULT_COASTER_CFG.shape,
      "coaster: unknown shape falls back"
    );
    const text = normalizeTextCfg(
      { fontIdx: 999, widthMm: 1 },
      DEFAULT_TEXT_CFG
    );
    check(
      text.fontIdx === 7 && text.widthMm === 40,
      "text: font index and width are clamped"
    );
    check(
      normalizeTextLine(42, "Hello") === "Hello",
      "text line: non-string falls back"
    );
    check(
      normalizeTextLine("x".repeat(900), "").length === MAX_TEXT_CHARS,
      "text line: length is capped"
    );

    const entry = {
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
      align: "center" as const,
      align2: "center" as const,
    };
    const many = normalizeLabelEntries(
      Array.from({ length: MAX_LABEL_ENTRIES + 40 }, (_, i) => ({
        ...entry,
        id: 5,
        textTop: "L" + i,
      })),
      [entry]
    );
    check(
      many.length === MAX_LABEL_ENTRIES,
      "labels: the list is capped"
    );
    check(
      many.every((e, i) => e.id === i + 1),
      "labels: ids are renumbered uniquely"
    );
    const mixed = normalizeLabelEntries(
      [null, 3, "x", { textTop: "ok", align: "diagonal" }],
      [entry]
    );
    check(
      mixed.length === 1 &&
        mixed[0].textTop === "ok" &&
        mixed[0].align === "center" &&
        mixed[0].id === 1,
      "labels: invalid entries are dropped and bad fields fall back"
    );
    check(
      JSON.stringify(normalizeLabelEntries("nope", [entry])) ===
        JSON.stringify([entry]),
      "labels: non-array input yields the fallback list"
    );

    // Every tool's defaults must already satisfy its own schema: normalising
    // them is a no-op (catches a default moved outside its slider range).
    const stable: [string, string, string][] = [
      ["image", JSON.stringify(normalizeImageSettings(DEFAULT_IMAGE_SETTINGS)), JSON.stringify(DEFAULT_IMAGE_SETTINGS)],
      ["badge", JSON.stringify(normalizeBadgeCfg({}, DEFAULT_BADGE_CFG)), JSON.stringify(DEFAULT_BADGE_CFG)],
      ["box", JSON.stringify(normalizeBoxCfg({}, DEFAULT_BOX_CFG)), JSON.stringify(DEFAULT_BOX_CFG)],
      ["frame", JSON.stringify(normalizeFrameCfg({}, DEFAULT_FRAME_CFG)), JSON.stringify(DEFAULT_FRAME_CFG)],
      ["drawers", JSON.stringify(normalizeDrawersCfg({}, DEFAULT_DRAWERS_CFG)), JSON.stringify(DEFAULT_DRAWERS_CFG)],
      ["coaster", JSON.stringify(normalizeCoasterCfg({}, DEFAULT_COASTER_CFG)), JSON.stringify(DEFAULT_COASTER_CFG)],
      ["text", JSON.stringify(normalizeTextCfg({}, DEFAULT_TEXT_CFG)), JSON.stringify(DEFAULT_TEXT_CFG)],
      ["terrain", JSON.stringify(normalizeTerrainCfg({}, DEFAULT_TERRAIN_CFG)), JSON.stringify(DEFAULT_TERRAIN_CFG)],
      ["label", JSON.stringify(normalizeLabelSettings({}, DEFAULT_LABEL_SETTINGS)), JSON.stringify(DEFAULT_LABEL_SETTINGS)],
    ];
    for (const [name, got, want] of stable) {
      check(got === want, `${name}: defaults pass their own schema unchanged`);
    }
  }

  // ---- Shareable URL settings (lib/urlState.ts) ----
  {
    const loc = { search: "", href: "https://example.com/app/box/?x=1#frag" };
    (globalThis as unknown as { window: unknown }).window = {
      location: loc,
      history: {
        state: null,
        replaceState: (_s: unknown, _t: string, href: string) => {
          const u = new URL(href);
          loc.href = href;
          loc.search = u.search;
        },
      },
    };
    const enc = encodeState({ a: 1, b: "hello", u: "\u2192" });
    check(!/[+/=]/.test(enc), "URL state encoding is base64url (no + / =)");
    loc.search = "?box=" + enc;
    const dec = decodeState<{ a: number; b: string; u: string }>("box");
    check(
      !!dec && dec.a === 1 && dec.b === "hello" && dec.u === "\u2192",
      "URL state round-trips JSON including unicode"
    );
    check(decodeState("missing") === null, "missing URL state decodes to null");
    check(
      decodeState<{ a: number }>("box")?.a === 1,
      "URL state decodes by parameter name"
    );
    const shared = shareUrl("box", { a: 2 });
    check(
      shared.includes("x=1") &&
        shared.includes("#frag") &&
        shared.includes("box="),
      "share URL keeps other query params and the hash"
    );
    syncUrlState("box", { a: 3 });
    check(
      loc.search.includes("x=1") &&
        decodeState<{ a: number }>("box")?.a === 3,
      "syncUrlState replaces the parameter in place"
    );
    syncUrlState("box", null, false);
    check(
      loc.search === "?x=1",
      "syncUrlState(…, false) removes only the settings parameter"
    );

    // Versioned envelope: encodeState wraps the payload; older bare payloads
    // still decode; oversized / malformed parameters are ignored.
    loc.search = "?box=" + enc;
    const envelope = JSON.parse(
      Buffer.from(enc, "base64url").toString("utf8")
    ) as { v: number; d: unknown };
    check(
      envelope.v === 1 && !!envelope.d,
      "URL state is wrapped in a versioned envelope"
    );
    const legacy = Buffer.from(JSON.stringify({ a: 7 })).toString("base64url");
    loc.search = "?box=" + legacy;
    check(
      decodeState<{ a: number }>("box")?.a === 7,
      "URL state without an envelope (older links) still decodes"
    );
    loc.search = "?box=" + "A".repeat(MAX_STATE_CHARS + 1);
    check(decodeState("box") === null, "oversized URL state is ignored");
    loc.search = "?box=" + "!!!not-base64!!!";
    check(decodeState("box") === null, "malformed URL state decodes to null");
  }

  console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
