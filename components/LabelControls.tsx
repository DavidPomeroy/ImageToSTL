"use client";

import { Slider, Swatch } from "@/components/TextControls";
import type { RGB } from "@/lib/quantize";

export interface LabelSettings {
  widthMm: number;
  heightMm: number;
  plateMm: number;
  textMm: number;
  textStyle: "raised" | "engraved";
  /** Inset from the left / right edges for the text rows (mm). */
  marginXMm: number;
  /** Inset from the top / bottom edges for the text rows (mm). */
  marginYMm: number;
  plateColor: RGB;
  textColor: RGB;
}

export default function LabelControls({
  v,
  onChange,
}: {
  v: LabelSettings;
  onChange: (patch: Partial<LabelSettings>) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(["raised", "engraved"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onChange({ textStyle: s })}
            aria-pressed={v.textStyle === s}
            className={`flex-1 rounded-lg border px-3 py-2 text-sm capitalize transition-colors ${
              v.textStyle === s
                ? "border-emerald-500/40 bg-emerald-500/15 font-medium text-emerald-300"
                : "border-zinc-800 text-zinc-400 hover:bg-zinc-900"
            }`}
          >
            {s}
          </button>
        ))}
      </div>
      <p className="-mt-1 text-xs leading-relaxed text-zinc-500">
        {v.textStyle === "raised"
          ? "Raised text is extruded on top of the plate (two colours)."
          : "Engraved text is recessed into the plate — prints in one filament."}
      </p>

      <Slider label="Label width" value={v.widthMm} min={20} max={200} step={0.1} unit=" mm" onChange={(widthMm) => onChange({ widthMm })} />
      <Slider label="Label height" value={v.heightMm} min={10} max={200} step={0.1} unit=" mm" onChange={(heightMm) => onChange({ heightMm })} />
      <Slider label="Label thickness" value={v.plateMm} min={1} max={8} step={0.2} unit=" mm" onChange={(plateMm) => onChange({ plateMm })} />
      <Slider
        label={v.textStyle === "raised" ? "Text thickness" : "Engrave depth"}
        value={v.textMm}
        min={0.2}
        max={v.textStyle === "raised" ? 4 : Math.max(0.5, v.plateMm - 0.4)}
        step={0.1}
        unit=" mm"
        onChange={(textMm) => onChange({ textMm })}
      />
      <Slider label="Text margin (left / right)" value={v.marginXMm} min={1} max={15} step={0.5} unit=" mm" onChange={(marginXMm) => onChange({ marginXMm })} />
      <Slider label="Text margin (top / bottom)" value={v.marginYMm} min={1} max={15} step={0.5} unit=" mm" onChange={(marginYMm) => onChange({ marginYMm })} />

      <div className="space-y-2">
        <Swatch label="Label colour" color={v.plateColor} onChange={(plateColor) => onChange({ plateColor })} />
        {v.textStyle === "raised" && (
          <Swatch label="Text colour" color={v.textColor} onChange={(textColor) => onChange({ textColor })} />
        )}
      </div>
    </div>
  );
}
