"use client";

import { useMemo, useState } from "react";
import { saveText, safeFileBase } from "@/lib/download";
import { checkParts } from "@/lib/meshCheck";
import {
  buildPrintCard,
  buildSwapPlan,
  estimatePrintMinutes,
  estimatePurge,
  filamentMetres,
  formatDuration,
  formatGrams,
  formatMetres,
  formatSwapPlan,
  gramsForVolume,
  swapPlanNote,
  type SwapStep,
} from "@/lib/printMetrics";
import { materialById } from "@/lib/printProfile";
import type { ProcessedImage } from "@/lib/pipeline";
import { rgbToHex, type RGB } from "@/lib/quantize";
import { usePrintProfile } from "./ProfileProvider";

interface SummaryPart {
  name: string;
  color?: RGB;
  positions: number[];
}

interface Issue {
  severity: "warn" | "info";
  text: string;
  /** Optional one-click fix shown next to the message. */
  action?: { label: string; run: () => void };
}

/**
 * Print-facing summary for any tool: material mass, filament length, bed fit,
 * mesh defects and the swap plan. Runs once per model change (memoized).
 */
export default function PrintSummary({
  parts,
  processed,
  swapPlan,
  title = "3D print",
  notes,
  className = "mt-4",
}: {
  parts: SummaryPart[];
  /** Image → 3D data, adds swap/purge/skin checks. */
  processed?: ProcessedImage | null;
  /** Explicit swap plan (defaults to `buildSwapPlan(processed)`). */
  swapPlan?: SwapStep[];
  /** Used for the downloaded print card. */
  title?: string;
  notes?: string[];
  className?: string;
}) {
  const { profile, setProfile } = usePrintProfile();
  const [copied, setCopied] = useState(false);

  const check = useMemo(
    () => checkParts(parts.filter((p) => p.positions.length > 0)),
    [parts]
  );
  const plan = useMemo(
    () => swapPlan ?? (processed ? buildSwapPlan(processed) : []),
    [swapPlan, processed]
  );
  const purge = useMemo(
    () =>
      processed
        ? estimatePurge(processed, profile.material, profile.flushMm3)
        : null,
    [processed, profile.material, profile.flushMm3]
  );

  const material = materialById(profile.material);
  const grams = gramsForVolume(check.total.volumeMm3, material);
  const metres = filamentMetres(check.total.volumeMm3);
  const printMinutes = estimatePrintMinutes(
    check.total.volumeMm3,
    processed?.layerHeight ?? profile.layerHeightMm
  );
  const b = check.total.bbox;
  const w = b.maxX - b.minX;
  const d = b.maxY - b.minY;
  const h = b.maxZ - b.minZ;
  const overBedX = w > profile.bedXmm + 1e-6;
  const overBedY = d > profile.bedYmm + 1e-6;
  const overBedZ = h > profile.bedZmm + 1e-6;
  const overBed = overBedX || overBedY;

  const issues: Issue[] = [];
  if (check.total.boundaryEdges > 0) {
    issues.push({
      severity: "warn",
      text: `${check.total.boundaryEdges.toLocaleString()} open/boundary edges — the mesh may not be watertight.`,
    });
  }
  if (check.total.nonManifoldEdges > 0) {
    issues.push({
      severity: "warn",
      text: `${check.total.nonManifoldEdges.toLocaleString()} non-manifold edges — the slicer may ask to repair the model.`,
    });
  }
  if (check.total.windingMismatchEdges > 0) {
    issues.push({
      severity: "warn",
      text: `${check.total.windingMismatchEdges.toLocaleString()} edges have inconsistent winding — a face may be inside-out.`,
    });
  }
  if (check.total.volumeMm3 < -1e-6) {
    issues.push({
      severity: "warn",
      text: "The mesh volume is negative — the part is uniformly inside-out. Flip its face winding before slicing.",
    });
  }
  if (check.total.degenerateTriangles > 0) {
    issues.push({
      severity: "info",
      text: `${check.total.degenerateTriangles.toLocaleString()} zero-area triangles (harmless, usually ignored by the slicer).`,
    });
  }
  if (overBedX || overBedY) {
    issues.push({
      severity: "warn",
      text: `Footprint ${w.toFixed(1)} × ${d.toFixed(1)} mm exceeds the ${profile.bedXmm} × ${profile.bedYmm} mm bed.`,
    });
  }
  if (overBedZ) {
    issues.push({
      severity: "warn",
      text: `Height ${h.toFixed(1)} mm exceeds the ${profile.bedZmm} mm Z travel.`,
    });
  }
  if (check.total.bedContactMm2 > 0 && check.total.bedContactMm2 < 25) {
    issues.push({
      severity: "info",
      text: `Only ${check.total.bedContactMm2.toFixed(0)} mm² touches the bed — add a brim for adhesion.`,
    });
  }
  if (check.total.overhang45Mm2 > 100) {
    issues.push({
      severity: "info",
      text: `${check.total.overhang45Mm2.toFixed(0)} mm² of >45° overhangs in this orientation — check supports/bridging.`,
    });
  }
  if (check.total.saddleEdges > 0) {
    issues.push({
      severity: "info",
      text: `${check.total.saddleEdges.toLocaleString()} 4-way point contacts (tolerated; slicers repair them).`,
    });
  }
  if (check.total.truncated) {
    issues.push({
      severity: "info",
      text: "Topology checks skipped: the model is above 400k triangles. Volume and bed fit are still exact.",
    });
  }
  if (processed) {
    if (
      processed.mode === "mosaic" &&
      processed.mosaic?.hasBase &&
      processed.mosaic.topMm / processed.layerHeight < 4 - 1e-6
    ) {
      issues.push({
        severity: "info",
        text: `The colour skin is only ${Math.max(
          1,
          Math.round(processed.mosaic.topMm / processed.layerHeight)
        )} layer(s) — 4+ layers hide the base colour better.`,
      });
    }
    if (
      processed.mode === "lithophane" &&
      processed.minThicknessMm !== undefined &&
      processed.minThicknessMm < 0.8
    ) {
      issues.push({
        severity: "info",
        text: `Minimum lithophane thickness is ${processed.minThicknessMm.toFixed(
          1
        )} mm — 0.8 mm or more is more robust.`,
      });
    }
    if (processed.mode === "mosaic") {
      const colours = Math.max(
        0,
        processed.meshes.length - (processed.mosaic?.hasBase ? 1 : 0)
      );
      if (colours > profile.filamentSlots) {
        issues.push({
          severity: "warn",
          text: `${colours} colours are needed side by side, but the profile has ${profile.filamentSlots} slot(s). Mosaic mode cannot swap mid-layer — use a larger AMS/MMU or Layered mode.`,
        });
      }
    }
    if (Math.abs(processed.layerHeight - profile.layerHeightMm) > 1e-6) {
      const snapped = processed.layerHeight;
      issues.push({
        severity: "warn",
        text: `Bands were snapped to ${snapped.toFixed(
          2
        )} mm but the printer profile says ${profile.layerHeightMm.toFixed(
          2
        )} mm — slice at ${snapped.toFixed(2)} mm or align the profile.`,
        action: {
          label: `Use ${snapped.toFixed(2)} mm in profile`,
          run: () =>
            setProfile({ ...profile, layerHeightMm: snapped, id: "custom" }),
        },
      });
    }
  }

  const warnings = issues.filter((i) => i.severity === "warn");
  const infos = issues.filter((i) => i.severity === "info");

  if (parts.length === 0) return null;

  const planText = formatSwapPlan(plan, processed ?? undefined);
  const cardText = buildPrintCard({
    title,
    profile,
    check,
    swapPlan: plan,
    purge,
    processed: processed ?? undefined,
    notes,
  });

  const copyPlan = async () => {
    try {
      await navigator.clipboard.writeText(planText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard can be blocked; the print card still has the plan */
    }
  };

  return (
    <section
      className={`${className} rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
            Print check
          </h3>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
              warnings.length > 0
                ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
            }`}
          >
            {warnings.length > 0
              ? `${warnings.length} warning${warnings.length === 1 ? "" : "s"}`
              : "All clear"}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {(processed || plan.length > 0) && (
            <button
              type="button"
              onClick={copyPlan}
              className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:bg-zinc-800"
            >
              {copied ? "Copied" : "Copy swap plan"}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              saveText(
                cardText,
                `${safeFileBase(title, "print")}-print-card.txt`
              )
            }
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:bg-zinc-800"
          >
            Print card
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs tabular-nums sm:grid-cols-5">
        <div>
          <dt className="text-zinc-500">Material</dt>
          <dd className="text-zinc-200">
            {formatGrams(grams)}{" "}
            <span className="text-zinc-500">({formatMetres(metres)})</span>
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">Size</dt>
          <dd className="text-zinc-200">
            {w.toFixed(1)} × {d.toFixed(1)} × {h.toFixed(1)} mm
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">Bed</dt>
          <dd className={overBed || overBedZ ? "text-amber-300" : "text-emerald-300"}>
            {overBed || overBedZ
              ? `Exceeds ${profile.bedXmm} × ${profile.bedYmm} × ${profile.bedZmm}`
              : `Fits ${profile.bedXmm} × ${profile.bedYmm} × ${profile.bedZmm}`}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">Parts</dt>
          <dd className="text-zinc-200">{check.parts.length}</dd>
        </div>
        <div>
          <dt
            className="text-zinc-500"
            title="Rough estimate from volume and print layer height — ignores purge, travel and retractions."
          >
            Est. time
          </dt>
          <dd className="text-zinc-200">{formatDuration(printMinutes)}</dd>
        </div>
      </dl>

      {purge && purge.purgeEvents > 0 && (
        <p className="mt-2 text-xs tabular-nums text-zinc-500">
          Purge estimate: ~{purge.purgeEvents.toLocaleString()} colour changes
          across {purge.layers} skin layer{purge.layers === 1 ? "" : "s"} ≈{" "}
          {formatGrams(purge.purgeGrams)} at {profile.flushMm3} mm³ per swap.
        </p>
      )}

      {processed && swapPlanNote(processed) && (
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          {swapPlanNote(processed)}
        </p>
      )}

      {warnings.length > 0 && (
        <ul className="mt-3 space-y-1">
          {warnings.map((issue, i) => (
            <li
              key={i}
              className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-1.5 text-xs leading-relaxed text-amber-300/90"
            >
              {issue.text}
              {issue.action && (
                <button
                  type="button"
                  onClick={() => issue.action?.run()}
                  className="ml-2 rounded border border-amber-400/40 px-2 py-0.5 text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-400/10"
                >
                  {issue.action.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {infos.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-zinc-400 transition-colors hover:text-zinc-200">
            Notes ({infos.length})
          </summary>
          <ul className="mt-1.5 space-y-1">
            {infos.map((issue, i) => (
              <li
                key={i}
                className="rounded-lg border border-zinc-700/50 bg-zinc-950/40 px-3 py-1.5 text-xs leading-relaxed text-zinc-400"
              >
                {issue.text}
              </li>
            ))}
          </ul>
        </details>
      )}


      <details className="mt-3">
        <summary className="cursor-pointer text-xs text-zinc-400 transition-colors hover:text-zinc-200">
          Per-part material and mesh checks
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="text-zinc-500">
                <th className="py-1 pr-3 font-medium">Part</th>
                <th className="py-1 pr-3 font-medium">Material</th>
                <th className="py-1 pr-3 font-medium">Triangles</th>
                <th className="py-1 font-medium">Defects</th>
              </tr>
            </thead>
            <tbody>
              {check.parts.map((p) => {
                const insideOut = p.volumeMm3 < -1e-6;
                const defects =
                  p.boundaryEdges +
                  p.nonManifoldEdges +
                  p.windingMismatchEdges +
                  (insideOut ? 1 : 0);
                const part = parts.find((x) => x.name === p.name);
                return (
                  <tr key={p.name} className="border-t border-zinc-800/60">
                    <td className="py-1 pr-3 text-zinc-300">
                      <span className="inline-flex items-center gap-1.5">
                        {part?.color && (
                          <span
                            aria-hidden
                            className="h-2.5 w-2.5 rounded-sm border border-zinc-600"
                            style={{ backgroundColor: rgbToHex(part.color) }}
                          />
                        )}
                        {p.name}
                      </span>
                    </td>
                    <td className="py-1 pr-3 text-zinc-400">
                      {formatGrams(gramsForVolume(p.volumeMm3, material))}
                    </td>
                    <td className="py-1 pr-3 text-zinc-500">
                      {p.triangles.toLocaleString()}
                    </td>
                    <td
                      className={
                        defects > 0 ? "py-1 text-amber-300" : "py-1 text-emerald-400"
                      }
                    >
                      {insideOut ? "inside-out" : defects > 0 ? defects.toLocaleString() : "ok"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {plan.length > 0 && (
          <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs leading-relaxed text-zinc-400">
            {planText}
          </pre>
        )}
      </details>
    </section>
  );
}

