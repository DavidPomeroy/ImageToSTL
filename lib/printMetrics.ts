// Print-facing metrics: material mass, filament length, colour swaps and a
// purge estimate. These are deliberately estimates, not slicer output — the
// app has no toolpath — but they are stable, unit-tested and good enough to
// compare settings before exporting.

import { EMPTY } from "./quantize";
import type { ProcessedImage } from "./pipeline";
import type { PartsCheck } from "./meshCheck";
import {
  materialById,
  type Material,
  type MaterialId,
  type PrintProfile,
} from "./printProfile";

export function gramsForVolume(
  volumeMm3: number,
  material: MaterialId | Material
): number {
  const m = typeof material === "string" ? materialById(material) : material;
  return (volumeMm3 / 1000) * m.density;
}

/** Filament length in metres for a solid volume (default 1.75 mm filament). */
export function filamentMetres(
  volumeMm3: number,
  diameterMm = 1.75
): number {
  const r = diameterMm / 2;
  const area = Math.PI * r * r;
  return volumeMm3 / area / 1000;
}

export function formatGrams(g: number): string {
  if (!Number.isFinite(g)) return "–";
  if (g < 1) return `${g.toFixed(2)} g`;
  if (g < 100) return `${g.toFixed(1)} g`;
  return `${Math.round(g)} g`;
}

export function formatMetres(m: number): string {
  if (!Number.isFinite(m)) return "–";
  if (m < 1) return `${(m * 100).toFixed(0)} cm`;
  return `${m.toFixed(2)} m`;
}

/**
 * Rough FDM print-time estimate in minutes from solid volume and layer height.
 * Assumes a 0.4 mm line width at ~100 mm/s, so volumetric flow scales with
 * layer height (≈8 mm³/s at 0.2 mm layers). Ignores purge, travel and
 * retractions — good for comparing settings, not a slicer substitute.
 */
export function estimatePrintMinutes(
  volumeMm3: number,
  layerHeightMm: number
): number {
  if (volumeMm3 <= 0) return 0;
  const lh = layerHeightMm > 0 ? layerHeightMm : 0.2;
  const flow = Math.max(1.5, 40 * lh);
  return volumeMm3 / flow / 60;
}

/** Coarse duration text: "~42 min", "~2 h 5 min", "~2 h". */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "–";
  if (minutes < 60) return `~${Math.max(1, Math.round(minutes))} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m === 0 ? `~${h} h` : `~${h} h ${m} min`;
}

export interface SwapStep {
  /** Swap at this Z height (mm). */
  zMm: number;
  /** 1-based print layer of the swap. */
  layer: number;
  from?: string;
  to?: string;
  note?: string;
}

/**
 * The filament-swap plan for a processed plate.
 *
 * Layered plates swap once per band; mosaic plates with a base slab swap once
 * from the base to the colour skin (the skin's colours must all be available
 * side by side); lithophane has no swaps; CMYK needs all four channels loaded
 * and is handled by the slicer's AMS/MMU.
 */
export function buildSwapPlan(processed: ProcessedImage): SwapStep[] {
  const lh = processed.layerHeight > 0 ? processed.layerHeight : 0.2;
  if (processed.mode === "layered") {
    return processed.bands.slice(1).map((b, i) => ({
      zMm: b.z0,
      layer: b.layer0,
      from: `Filament ${i + 1}`,
      to: `Filament ${i + 2}`,
    }));
  }
  if (processed.mode === "mosaic" && processed.mosaic?.hasBase) {
    const z = processed.mosaic.baseTopMm;
    return [
      {
        zMm: z,
        layer: Math.max(1, Math.round(z / lh) + 1),
        from: "Base colour",
        to: "Colour skin",
        note: "All skin colours must be loaded together — a mid-layer manual swap cannot fill side-by-side regions.",
      },
    ];
  }
  return [];
}

export function swapPlanNote(processed: ProcessedImage): string {
  if (processed.mode === "cmyk") {
    return "CMYK lithophane: load Cyan, Magenta, Yellow and White. The slicer swaps automatically; there are no manual swap heights.";
  }
  if (processed.mode === "lithophane") {
    return "Single filament — no swaps. Slice at the same layer height the thickness steps were snapped to.";
  }
  if (processed.mode === "mosaic" && !processed.mosaic?.hasBase) {
    return "Full-height colour columns — every colour must be available together; there is no base swap.";
  }
  return "";
}

/** Multiline text for the copy button / print card. */
export function formatSwapPlan(
  steps: SwapStep[],
  processed?: ProcessedImage
): string {
  const lines: string[] = [];
  if (processed) {
    lines.push(`Slice at ${processed.layerHeight.toFixed(2)} mm layer height.`);
  }
  if (steps.length === 0) {
    lines.push("No filament swaps.");
  } else {
    for (const s of steps) {
      lines.push(
        `z = ${s.zMm.toFixed(2)} mm · layer ${s.layer}${s.from ? ` · ${s.from} → ${s.to}` : ""}${
          s.note ? `\n  ${s.note}` : ""
        }`
      );
    }
  }
  if (processed) {
    const note = swapPlanNote(processed);
    if (note) lines.push("", note);
  }
  return lines.join("\n");
}

export interface PurgeEstimate {
  /** Horizontal colour runs counted across the plate per layer. */
  colourRuns: number;
  /** Colour-to-colour transitions per layer. */
  transitionsPerLayer: number;
  /** Number of skin layers the estimate covers. */
  layers: number;
  /** Approximate number of extruder swaps. */
  purgeEvents: number;
  purgeMm3: number;
  purgeGrams: number;
}

/**
 * Heuristic purge estimate for a mosaic plate.
 *
 * A slicer changes filament when the current layer's colour region changes.
 * Counting horizontal runs per row approximates that (the real toolpath may
 * snake differently). It is intentionally a ballpark — useful for spotting a
 * dithered 16-colour mosaic that will spend more time purging than printing.
 */
export function estimatePurge(
  processed: ProcessedImage,
  material: MaterialId | Material,
  flushMm3: number
): PurgeEstimate | null {
  if (processed.mode !== "mosaic" || flushMm3 <= 0) return null;
  const lh = processed.layerHeight > 0 ? processed.layerHeight : 0.2;
  const totalLayers = Math.max(1, Math.round(processed.depthMm / lh));
  const baseLayers = processed.mosaic?.hasBase
    ? Math.round(processed.mosaic.baseTopMm / lh)
    : 0;
  const layers = Math.max(1, totalLayers - baseLayers);

  let colourRuns = 0;
  let transitionsPerLayer = 0;
  for (let y = 0; y < processed.gh; y++) {
    let prev = -1;
    let runs = 0;
    for (let x = 0; x < processed.gw; x++) {
      const g = processed.grid[y * processed.gw + x];
      if (g === EMPTY) {
        prev = -1;
        continue;
      }
      if (prev < 0 || g !== prev) runs++;
      prev = g;
    }
    if (runs > 1) transitionsPerLayer += runs - 1;
    colourRuns += runs;
  }

  const purgeEvents = transitionsPerLayer * layers;
  const purgeMm3 = purgeEvents * flushMm3;
  return {
    colourRuns,
    transitionsPerLayer,
    layers,
    purgeEvents,
    purgeMm3,
    purgeGrams: gramsForVolume(purgeMm3, material),
  };
}


export interface PrintCardInput {
  title: string;
  profile: PrintProfile;
  check: PartsCheck;
  swapPlan: SwapStep[];
  purge: PurgeEstimate | null;
  processed?: ProcessedImage;
  notes?: string[];
}

/** Human-readable print card (download as .txt / copy into a note). */
export function buildPrintCard(input: PrintCardInput): string {
  const { title, profile, check, swapPlan, purge, processed, notes } = input;
  const material = materialById(profile.material);
  const b = check.total.bbox;
  const w = b.maxX - b.minX;
  const d = b.maxY - b.minY;
  const h = b.maxZ - b.minZ;
  const grams = gramsForVolume(check.total.volumeMm3, material);
  const metres = filamentMetres(check.total.volumeMm3);
  const lines: string[] = [];

  lines.push(`${title} — print card`);
  lines.push("Generated by Image → 3D Print (all processing is local).");
  lines.push("");
  lines.push(`Printer:       ${profile.name}`);
  lines.push(
    `Bed:           ${profile.bedXmm} × ${profile.bedYmm} × ${profile.bedZmm} mm`
  );
  lines.push(
    `Nozzle:        ${profile.nozzleMm.toFixed(2)} mm · layer ${profile.layerHeightMm.toFixed(2)} mm`
  );
  lines.push(
    `Material:      ${material.label} (${material.density.toFixed(2)} g/cm³)`
  );
  lines.push(`Filament slots:${String(profile.filamentSlots).padStart(2)}`);
  lines.push("");
  lines.push(
    `Model size:    ${w.toFixed(1)} × ${d.toFixed(1)} × ${h.toFixed(1)} mm`
  );
  lines.push(`Volume:        ${(check.total.volumeMm3 / 1000).toFixed(2)} cm³`);
  lines.push(
    `Material:      ${formatGrams(grams)} (${formatMetres(metres)} of 1.75 mm filament)`
  );
  lines.push(`Parts:         ${check.parts.length}`);
  lines.push(
    `Est. time:     ${formatDuration(
      estimatePrintMinutes(
        check.total.volumeMm3,
        processed?.layerHeight ?? profile.layerHeightMm
      )
    )} (rough — excludes purge/travel)`
  );
  for (const p of check.parts) {
    const pg = gramsForVolume(p.volumeMm3, material);
    lines.push(`  · ${p.name}: ${formatGrams(pg)}`);
  }

  lines.push("");
  lines.push("Filament swaps");
  lines.push(formatSwapPlan(swapPlan, processed));

  if (purge) {
    lines.push("");
    lines.push("Purge estimate (mosaic)");
    lines.push(
      `  ~${Math.round(purge.purgeEvents)} colour changes × ${profile.flushMm3} mm³ ≈ ${formatGrams(
        purge.purgeGrams
      )}`
    );
  }

  const issues: string[] = [];
  if (check.total.boundaryEdges > 0)
    issues.push(`${check.total.boundaryEdges} open/boundary edges`);
  if (check.total.nonManifoldEdges > 0)
    issues.push(`${check.total.nonManifoldEdges} non-manifold edges`);
  if (check.total.windingMismatchEdges > 0)
    issues.push(`${check.total.windingMismatchEdges} winding mismatches`);
  if (check.total.degenerateTriangles > 0)
    issues.push(`${check.total.degenerateTriangles} degenerate triangles`);
  if (issues.length > 0) {
    lines.push("");
    lines.push("Mesh checks");
    for (const issue of issues) lines.push(`  ! ${issue}`);
  }

  if (notes && notes.length > 0) {
    lines.push("");
    lines.push("Notes");
    for (const note of notes) lines.push(`  · ${note}`);
  }

  lines.push("");
  lines.push("Estimates only — confirm time and purge in your slicer.");
  return lines.join("\n");
}

