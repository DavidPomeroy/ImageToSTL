"use client";

import { useEffect, useState } from "react";
import {
  MATERIALS,
  PRINTER_PRESETS,
  type PrintProfile,
} from "@/lib/printProfile";
import { usePrintProfile } from "./ProfileProvider";

function Num({
  label,
  value,
  suffix,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  suffix: string;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  // Keep a local draft so clearing the field to type a new value does not get
  // clamped to the minimum on the first keystroke.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(value);
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-zinc-400">{label}</span>
      <span className="flex items-baseline gap-1">
        <input
          type="number"
          value={text}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            setDraft(e.target.value);
            if (e.target.value !== "") {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChange(n);
            }
          }}
          onBlur={() => {
            const raw = draft;
            setDraft(null);
            if (raw !== null && raw.trim() !== "") {
              const n = Number(raw);
              if (Number.isFinite(n)) onChange(n);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm tabular-nums text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
        />
        <span className="w-6 shrink-0 text-xs text-zinc-500">{suffix}</span>
      </span>
    </label>
  );
}

export default function ProfileDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { profile, setProfile, resetProfile } = usePrintProfile();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const patch = (p: Partial<PrintProfile>) =>
    setProfile({ ...profile, ...p, id: "custom" });
  const knownPreset = PRINTER_PRESETS.some((p) => p.id === profile.id);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 id="profile-title" className="text-base font-semibold text-zinc-100">
              Printer &amp; material
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Drives the bed-fit check, nozzle warnings, material estimate and
              the exported 3MF metadata. Saved in this browser only.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close printer settings"
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            ✕
          </button>
        </div>

        <label className="mb-4 block">
          <span className="mb-1 block text-xs text-zinc-400">Preset</span>
          <select
            value={knownPreset ? profile.id : "custom"}
            onChange={(e) => {
              const preset = PRINTER_PRESETS.find((p) => p.id === e.target.value);
              if (preset) setProfile({ ...preset });
            }}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-2 text-sm text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
          >
            {PRINTER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </label>

        <div className="grid grid-cols-3 gap-3">
          <Num
            label="Bed X"
            value={profile.bedXmm}
            suffix="mm"
            min={50}
            max={1000}
            onChange={(bedXmm) => patch({ bedXmm })}
          />
          <Num
            label="Bed Y"
            value={profile.bedYmm}
            suffix="mm"
            min={50}
            max={1000}
            onChange={(bedYmm) => patch({ bedYmm })}
          />
          <Num
            label="Bed Z"
            value={profile.bedZmm}
            suffix="mm"
            min={50}
            max={1000}
            onChange={(bedZmm) => patch({ bedZmm })}
          />
          <Num
            label="Nozzle"
            value={profile.nozzleMm}
            suffix="mm"
            min={0.1}
            max={2}
            step={0.1}
            onChange={(nozzleMm) => patch({ nozzleMm })}
          />
          <Num
            label="Layer height"
            value={profile.layerHeightMm}
            suffix="mm"
            min={0.04}
            max={1}
            step={0.04}
            onChange={(layerHeightMm) => patch({ layerHeightMm })}
          />
          <Num
            label="Filament slots"
            value={profile.filamentSlots}
            suffix="/ AMS"
            min={1}
            max={16}
            onChange={(filamentSlots) => patch({ filamentSlots })}
          />
        </div>

        <label className="mt-4 block">
          <span className="mb-1 block text-xs text-zinc-400">Material</span>
          <select
            value={profile.material}
            onChange={(e) =>
              patch({ material: e.target.value as PrintProfile["material"] })
            }
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-2 text-sm text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
          >
            {MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} · {m.density.toFixed(2)} g/cm³
              </option>
            ))}
          </select>
        </label>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <Num
            label="Fit clearance"
            value={profile.clearanceMm}
            suffix="mm"
            min={0}
            max={1.5}
            step={0.05}
            onChange={(clearanceMm) => patch({ clearanceMm })}
          />
          <Num
            label="Flush per swap"
            value={profile.flushMm3}
            suffix="mm³"
            min={0}
            max={2000}
            step={10}
            onChange={(flushMm3) => patch({ flushMm3 })}
          />
        </div>

        <p className="mt-4 rounded-lg border border-zinc-700/60 bg-zinc-950/60 px-3 py-2 text-xs leading-relaxed text-zinc-500">
          Material and purge figures are estimates. Set <em>Flush per swap</em> to
          your slicer&apos;s flush volume, or 0 on a single-extruder printer to
          hide the purge total.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={resetProfile}
            className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            Reset to generic
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

