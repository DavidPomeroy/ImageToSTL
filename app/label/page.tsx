"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import ToolNav from "@/components/ToolNav";
import SettingsSidebar from "@/components/SettingsSidebar";
import {
  SectionHeading,
  ResetButton,
  CopyLinkButton,
} from "@/components/Inputs";
import { useStoredState } from "@/components/useStoredState";
import { encodeState } from "@/lib/urlState";
import LabelControls, { type LabelSettings } from "@/components/LabelControls";
import { LoadingOverlay } from "@/components/Spinner";
import PrintSummary from "@/components/PrintSummary";
import { TEXT_FONTS, useFontsReady, useResolvedFontFamilies } from "@/components/TextControls";
import { build3MF, buildSTLZip } from "@/lib/exporters";
import {
  buildLabel,
  MAX_TEXT_SCALE,
  MIN_TEXT_SCALE,
  type LabelAlign,
  type LabelResult,
} from "@/lib/label";
import { modelBounds } from "@/lib/bounds";
import { countNonManifoldEdges } from "@/lib/meshCheck";
import { saveBlob } from "@/lib/download";
import {
  DEFAULT_LABEL_SETTINGS as DEFAULT_SETTINGS,
  LABEL_ENTRY_DEFAULTS,
  MAX_LABEL_ENTRIES,
  normalizeLabelEntries,
  normalizeLabelSettings,
  type LabelEntry,
} from "@/lib/toolSettings";
import { emitToast } from "@/lib/toast";
import { loadUploadedFont } from "@/lib/loadFont";

const PreviewGeneric = dynamic(() => import("@/components/PreviewGeneric"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
      Loading 3D preview…
    </div>
  ),
});

interface AggResult {
  parts: { name: string; color: [number, number, number]; positions: number[] }[];
  perLabel: LabelResult[];
  cols: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  triangleCount: number;
  bboxMm: { x: number; y: number; z: number };
  centerMm: { x: number; y: number };
  warnings: string[];
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return v;
}

function resolveFamily(
  entry: LabelEntry,
  customFamily: string | null,
  resolved: Record<string, string>
) {
  const opt = TEXT_FONTS[entry.fontIdx] ?? TEXT_FONTS[0];
  if (opt.family === "__custom__")
    return customFamily ? `"${customFamily}", cursive` : "cursive";
  if (opt.cssVar) return `${resolved[opt.cssVar] ?? "cursive"}, cursive`;
  return opt.family;
}

function countBadEdges(positions: number[]): number {
  return countNonManifoldEdges(positions);
}
function offsetPositions(positions: number[], dx: number, dy: number) {
  const out = positions.slice();
  for (let i = 0; i < out.length; i += 3) {
    out[i] += dx;
    out[i + 1] += dy;
  }
  return out;
}

const DEFAULT_ENTRY: LabelEntry = { ...LABEL_ENTRY_DEFAULTS };

function AlignPicker({
  value,
  onChange,
}: {
  value: LabelAlign;
  onChange: (a: LabelAlign) => void;
}) {
  return (
    <div>
      <span className="mb-1 block text-xs text-zinc-400">Alignment</span>
      <div className="flex gap-1">
        {(["left", "center", "right"] as const).map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => onChange(a)}
            className={`flex-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
              value === a
                ? "border-emerald-500/40 bg-emerald-500/15 font-medium text-emerald-300"
                : "border-zinc-800 text-zinc-400 hover:bg-zinc-900"
            }`}
          >
            {a === "left" ? "Left" : a === "center" ? "Centre" : "Right"}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function LabelPage() {
  const [settings, setSettings, resetSettings] = useStoredState<LabelSettings>(
    "label.settings",
    DEFAULT_SETTINGS,
    "label",
    normalizeLabelSettings
  );
  const [entries, setEntries] = useStoredState<LabelEntry[]>(
    "label.entries",
    () => [DEFAULT_ENTRY],
    "labels",
    normalizeLabelEntries
  );
  const patchSettings = useCallback(
    (p: Partial<LabelSettings>) => setSettings((c) => ({ ...c, ...p })),
    [setSettings]
  );

  const getShareUrl = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("label", encodeState(settings));
    url.searchParams.set("labels", encodeState(entries));
    return url.href;
  }, [settings, entries]);

  const [customFamily, setCustomFamily] = useState<string | null>(null);
  const [fontLoading, setFontLoading] = useState(false);
  const [fitNonce, setFitNonce] = useState(0);
  const [busy, setBusy] = useState<"3mf" | "stl" | null>(null);
  const [result, setResult] = useState<AggResult | null>(null);
  const [processing, setProcessing] = useState(false);
  const [showLoading, setShowLoading] = useState(false);
  const [badEdges, setBadEdges] = useState(0);
  const [buildError, setBuildError] = useState<string | null>(null);

  // Settings and text entry both rebuild after ~250ms.
  const debSettings = useDebouncedValue(settings, 250);
  const debEntries = useDebouncedValue(entries, 250);

  const fontVars = useMemo(
    () =>
      debEntries.map(
        (e) => (TEXT_FONTS[e.fontIdx] ?? TEXT_FONTS[0]).cssVar
      ),
    [debEntries]
  );
  const fontsLoaded = useFontsReady(fontVars);
  const resolvedFamilies = useResolvedFontFamilies(fontVars);
  const fontsReady =
    fontsLoaded &&
    fontVars.every((v) => !v || !!resolvedFamilies[v]);
  // Rebuild.
  useEffect(() => {
    if (!fontsReady || fontLoading) return;
    if (debEntries.length === 0) {
      setResult(null);
      setBadEdges(0);
      return;
    }
    setProcessing(true);
    const id = setTimeout(() => setShowLoading(true), 300);
    const t = setTimeout(() => {
      try {
        const cols = Math.max(1, Math.ceil(Math.sqrt(debEntries.length)));
        const gapMm = 2;
        const allPlate: number[] = [];
        const allText: number[] = [];
        const perLabel: LabelResult[] = [];
        let maxDepth = 0;
        const warnings: string[] = [];
        for (let idx = 0; idx < debEntries.length; idx++) {
          const entry = debEntries[idx];
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const r = buildLabel(
            {
              textTop: entry.textTop,
              textBottom: entry.textBottom,
              textTop2: entry.textTop2,
              textBottom2: entry.textBottom2,
              fontFamily: resolveFamily(entry, customFamily, resolvedFamilies),
              bold: entry.bold,
              italic: entry.italic,
              widthMm: debSettings.widthMm,
              heightMm: debSettings.heightMm,
              plateMm: debSettings.plateMm,
              textMm: debSettings.textMm,
              textStyle: debSettings.textStyle,
              textScale: entry.textScale,
              singleFontSize: entry.singleFontSize,
              marginXMm: debSettings.marginXMm,
              marginYMm: debSettings.marginYMm,
              align: entry.align,
              align2: entry.align2,
              pixelMm: 0.12,
            },
            debSettings.plateColor,
            debSettings.textColor
          );
          const dx = col * (r.widthMm + gapMm);
          const dy = row * (r.heightMm + gapMm);
          for (const p of r.parts) {
            const translated = offsetPositions(p.positions, dx, dy);
            if (p.name === "Label") {
              for (const v of translated) allPlate.push(v);
            } else {
              for (const v of translated) allText.push(v);
            }
          }
          perLabel.push(r);
          maxDepth = Math.max(maxDepth, r.depthMm);
          for (const w of r.warnings) warnings.push(`Label ${idx + 1}: ${w}`);
        }
        const parts: AggResult["parts"] = [];
        if (allPlate.length)
          parts.push({
            name: "Labels",
            color: debSettings.plateColor,
            positions: allPlate,
          });
        if (debSettings.textStyle === "raised" && allText.length)
          parts.push({
            name: "Text",
            color: debSettings.textColor,
            positions: allText,
          });
        let badEdges = 0;
        for (const p of parts) badEdges += countBadEdges(p.positions);
        if (badEdges > 0) {
          console.warn("Label non-manifold edges:", badEdges);
          warnings.push(
            `${badEdges.toLocaleString()} non-manifold mesh edge(s) — see the print check below before exporting.`
          );
        }
        setBadEdges(badEdges);
        const { bboxMm, centerMm } = modelBounds(parts);
        const triangleCount =
          parts.reduce((s, p) => s + p.positions.length, 0) / 9;
        const totalW = cols * (perLabel[0].widthMm + gapMm) - gapMm;
        const totalH =
          Math.ceil(debEntries.length / cols) * (perLabel[0].heightMm + gapMm) -
          gapMm;
        setResult({
          parts,
          perLabel,
          cols,
          widthMm: totalW,
          heightMm: totalH,
          depthMm: maxDepth,
          triangleCount,
          bboxMm,
          centerMm,
          warnings,
        });
        setBuildError(null);
      } catch (e) {
        console.error(e);
        setResult(null);
        setBuildError(
          "Couldn’t build the labels with these settings — try shorter text, a smaller text size or a thicker label."
        );
      } finally {
        setProcessing(false);
        setShowLoading(false);
        clearTimeout(id);
      }
    }, 40);
    return () => {
      clearTimeout(t);
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debSettings, debEntries, fontsReady, fontLoading, customFamily]);

  const onUploadFont = useCallback((file: File) => {
    setFontLoading(true);
    void (async () => {
      try {
        const name = await loadUploadedFont(file);
        if (!name) return;
        setCustomFamily(name);
        setFitNonce((n) => n + 1);
      } finally {
        setFontLoading(false);
      }
    })();
  }, []);

  const addEntry = useCallback(() => {
    setEntries((es) => {
      // Keep the list within the cap enforced by normalizeLabelEntries, so
      // nothing the user adds is dropped on the next reload.
      if (es.length >= MAX_LABEL_ENTRIES) return es;
      // New labels copy the font/size settings of the last label (text starts blank).
      const last = es[es.length - 1] ?? DEFAULT_ENTRY;
      const nextId = es.reduce((max, e) => Math.max(max, e.id), 0) + 1;
      return [
        ...es,
        {
          id: nextId,
          textTop: "",
          textBottom: "",
          textTop2: "",
          textBottom2: "",
          fontIdx: last.fontIdx,
          bold: last.bold,
          italic: last.italic,
          textScale: last.textScale,
          singleFontSize: last.singleFontSize,
          align: last.align,
          align2: last.align2,
        },
      ];
    });
  }, [setEntries]);

  const removeEntry = useCallback((id: number) => {
    setEntries((es) => (es.length > 1 ? es.filter((e) => e.id !== id) : es));
  }, [setEntries]);

  const updateEntry = useCallback((id: number, patch: Partial<LabelEntry>) => {
    setEntries((es) => es.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }, [setEntries]);

  const parts = useMemo(
    () =>
      (result?.parts ?? []).map((p) => ({
        name: p.name,
        color: p.color,
        positions: p.positions,
      })),
    [result]
  );

  const fileBase = useMemo(() => {
    const t = (entries[0]?.textTop.trim().split("\n")[0] ||
      entries[0]?.textBottom.trim().split("\n")[0] ||
      "label")
      .toLowerCase()
      .replace(/[^a-z0-9-_()#]+/gi, "_")
      .slice(0, 40);
    return t || "label";
  }, [entries]);

  const download3MF = useCallback(async () => {
    if (parts.length === 0 || busy) return;
    setBusy("3mf");
    try {
      saveBlob(await build3MF(parts), `${fileBase}-labels.3mf`);
    } catch (e) {
      console.error(e);
      emitToast("Couldn't build the 3MF — try again or lower the resolution.");
    } finally {
      setBusy(null);
    }
  }, [parts, busy, fileBase]);

  const downloadSTLs = useCallback(async () => {
    if (parts.length === 0 || busy) return;
    setBusy("stl");
    try {
      saveBlob(await buildSTLZip(parts), `${fileBase}-labels-stl.zip`);
    } catch (e) {
      console.error(e);
      emitToast("Couldn't build the STL — try again or lower the resolution.");
    } finally {
      setBusy(null);
    }
  }, [parts, busy, fileBase]);

  const preview2d = useMemo(() => {
    if (typeof document === "undefined" || !result) return null;
    const { perLabel, cols } = result;
    const rows = Math.ceil(perLabel.length / cols);
    const gapMm = 2;
    const pixelMm = 0.12;
    const gapPx = Math.round(gapMm / pixelMm);
    const gw = perLabel[0]?.gw ?? 16;
    const gh = perLabel[0]?.gh ?? 16;
    const totalGw = cols * (gw + gapPx) - gapPx;
    const totalGh = rows * (gh + gapPx) - gapPx;
    const scale = Math.min(1, 480 / totalGw);
    const w = Math.max(1, Math.round(totalGw * scale));
    const h = Math.max(1, Math.round(totalGh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        img.data[o] = 24;
        img.data[o + 1] = 24;
        img.data[o + 2] = 27;
        img.data[o + 3] = 255;
      }
    for (let idx = 0; idx < perLabel.length; idx++) {
      const r = perLabel[idx];
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const ox = col * (gw + gapPx);
      const oy = row * (gh + gapPx);
      for (let yy = 0; yy < gh; yy++) {
        for (let xx = 0; xx < gw; xx++) {
          const i = yy * gw + xx;
          const c =
            r.textMask[i] && r.plateMask[i]
              ? debSettings.textStyle === "raised"
                ? debSettings.textColor
                : [
                    Math.round(debSettings.plateColor[0] * 0.45),
                    Math.round(debSettings.plateColor[1] * 0.45),
                    Math.round(debSettings.plateColor[2] * 0.45),
                  ]
              : r.plateMask[i]
                ? debSettings.plateColor
                : null;
          if (!c) continue;
          const px = Math.floor((ox + xx) * scale);
          const py = Math.floor((oy + yy) * scale);
          if (px >= w || py >= h) continue;
          const o = (py * w + px) * 4;
          img.data[o] = c[0];
          img.data[o + 1] = c[1];
          img.data[o + 2] = c[2];
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL();
  }, [result, debSettings.plateColor, debSettings.textColor, debSettings.textStyle]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <header className="mb-8">
          <ToolNav active="/label" />
          <h1 className="text-3xl font-bold tracking-tight">
            Label <span className="text-zinc-500">→</span> 3D
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
            A flat rectangular label (or square) with top and bottom rows of
            text — plus a second overlapping set so left / right pairs line up.
            Make several at once.{" "}
            {debSettings.textStyle === "raised"
              ? "Two colours, exported as one 3MF (or an STL zip)."
              : "Single colour, exported as one 3MF (or an STL)."}{" "}
            Everything runs locally in your browser.
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
          <SettingsSidebar>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <SectionHeading>Label settings</SectionHeading>
                <div className="flex items-center gap-2">
                  <CopyLinkButton getUrl={getShareUrl} />
                  <ResetButton onClick={resetSettings} />
                </div>
              </div>
              <LabelControls v={settings} onChange={patchSettings} />
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="mb-3 flex items-center justify-between">
                <SectionHeading>
                  Labels ({entries.length})
                </SectionHeading>
                <button
                  type="button"
                  onClick={addEntry}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                >
                  + Add label
                </button>
              </div>

              <div className="mb-3">
                <label className="block cursor-pointer rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-center text-xs text-zinc-400 transition-colors hover:border-emerald-500/50 hover:text-zinc-200">
                  {fontLoading
                    ? "Loading font…"
                    : customFamily
                      ? `Custom font loaded: ${customFamily} (click to replace)`
                      : "Upload TTF / OTF (click)"}
                  <input
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onUploadFont(f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              <div className="space-y-4">

                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3"
                  >
                    <div className="mb-2 space-y-2">
                      <span className="block text-xs font-medium text-zinc-300">
                        Text set 1
                      </span>
                      <textarea
                        value={entry.textTop}
                        onChange={(e) =>
                          updateEntry(entry.id, { textTop: e.target.value })
                        }
                        placeholder="Top text (optional)"
                        rows={2}
                        className="w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200"
                      />
                      <textarea
                        value={entry.textBottom}
                        onChange={(e) =>
                          updateEntry(entry.id, { textBottom: e.target.value })
                        }
                        placeholder="Bottom text (optional)"
                        rows={2}
                        className="w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200"
                      />
                      <AlignPicker
                        value={entry.align}
                        onChange={(align) => updateEntry(entry.id, { align })}
                      />
                    </div>

                    <div className="mb-2 space-y-2">
                      <span className="block text-xs font-medium text-zinc-300">
                        Text set 2{" "}
                        <span className="font-normal text-zinc-500">
                          (overlaps set 1)
                        </span>
                      </span>
                      <textarea
                        value={entry.textTop2}
                        onChange={(e) =>
                          updateEntry(entry.id, { textTop2: e.target.value })
                        }
                        placeholder="Top text (optional)"
                        rows={2}
                        className="w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200"
                      />
                      <textarea
                        value={entry.textBottom2}
                        onChange={(e) =>
                          updateEntry(entry.id, { textBottom2: e.target.value })
                        }
                        placeholder="Bottom text (optional)"
                        rows={2}
                        className="w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200"
                      />
                      <AlignPicker
                        value={entry.align2}
                        onChange={(align2) => updateEntry(entry.id, { align2 })}
                      />
                    </div>

                    <div className="mb-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeEntry(entry.id)}
                        className="rounded-lg border border-zinc-700 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                        title="Remove label"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={entry.fontIdx}
                        onChange={(e) =>
                          updateEntry(entry.id, { fontIdx: Number(e.target.value) })
                        }
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-200"
                      >
                        {TEXT_FONTS.map((f, i) => (
                          <option key={f.label} value={i}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-3 text-xs text-zinc-300">
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={entry.bold}
                            onChange={(e) =>
                              updateEntry(entry.id, { bold: e.target.checked })
                            }
                            className="accent-emerald-500"
                          />
                          Bold
                        </label>
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={entry.italic}
                            onChange={(e) =>
                              updateEntry(entry.id, { italic: e.target.checked })
                            }
                            className="accent-emerald-500"
                          />
                          Italic
                        </label>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center gap-2 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={entry.singleFontSize}
                        onChange={(e) =>
                          updateEntry(entry.id, { singleFontSize: e.target.checked })
                        }
                        className="accent-emerald-500"
                      />
                      Use one font size for all texts
                    </div>

                    <div className="mt-2">
                      <label className="mb-1 block text-xs text-zinc-400">
                        Text size: {entry.textScale.toFixed(2)}×
                      </label>
                      <input
                        type="range"
                        min={MIN_TEXT_SCALE}
                        max={MAX_TEXT_SCALE}
                        step={0.05}
                        value={entry.textScale}
                        onChange={(e) =>
                          updateEntry(entry.id, { textScale: Number(e.target.value) })
                        }
                        className="w-full accent-emerald-500"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </SettingsSidebar>

          <section className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50">
              <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                  2D preview
                </h3>
              </div>
              <div className="flex items-center justify-center bg-zinc-950 p-4">
                {preview2d ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview2d}
                    alt="label preview"
                    className="max-h-72 rounded border border-zinc-800"
                  />
                ) : (
                  <div className="flex h-48 items-center justify-center px-6 text-center text-sm text-zinc-500">
                    {fontLoading || !fontsReady ? (
                      "Loading font…"
                    ) : buildError ? (
                      <span role="alert" className="text-amber-300">
                        {buildError}
                      </span>
                    ) : (
                      "Building…"
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50">
              <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                  3D preview
                </h3>
              </div>
              <div className="relative h-96 bg-zinc-950">
                {result && (
                  <PreviewGeneric
                    parts={parts}
                    bboxMm={result.bboxMm}
                    centerMm={result.centerMm}
                    fitNonce={fitNonce}
                  />
                )}
                {showLoading && <LoadingOverlay title="Building…" />}
                {!result && (
                  <div className="flex h-full items-center justify-center px-6 text-center text-sm text-zinc-500">
                    {fontLoading || !fontsReady ? (
                      "Loading font…"
                    ) : buildError ? (
                      <span role="alert" className="text-amber-300">
                        {buildError}
                      </span>
                    ) : (
                      "Building…"
                    )}
                  </div>
                )}
              </div>
            </div>

            <PrintSummary parts={parts} title="Labels" />

            {result && result.warnings.length > 0 && (
              <div className="space-y-2">
                {result.warnings.map((w, i) => (
                  <p
                    key={i}
                    className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs leading-relaxed text-amber-300/90"
                  >
                    {w}
                  </p>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-xs tabular-nums text-zinc-400">
                <span>
                  Size: {result?.widthMm.toFixed(0) ?? "–"} x{" "}
                  {result?.heightMm.toFixed(0) ?? "–"} x{" "}
                  {result?.depthMm.toFixed(1) ?? "–"} mm
                </span>
                <span>
                  Triangles:{" "}
                  {result ? Math.round(result.triangleCount).toLocaleString() : "–"}
                </span>
                <span>Labels: {entries.length}</span>
                <span>Non-manifold edges: {badEdges}</span>
              </div>
              <p className="mb-4 max-w-2xl text-xs leading-relaxed text-zinc-500">
                {debSettings.textStyle === "raised"
                  ? "Print the labels in the label colour, swap (or use a second extruder) for the raised text. Import the 3MF as one object with multiple parts and assign an extruder to each colour."
                  : "Single-colour print — slice with the engraved side up."}
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={download3MF}
                  disabled={busy !== null || processing || !result}
                  className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === "3mf"
                    ? "Building 3MF…"
                    : processing
                      ? "Updating model…"
                      : debSettings.textStyle === "raised"
                        ? "Download 3MF (2 colour parts)"
                        : "Download 3MF"}
                </button>
                <button
                  type="button"
                  onClick={downloadSTLs}
                  disabled={busy !== null || processing || !result}
                  className="rounded-lg border border-zinc-700 bg-zinc-800/60 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === "stl"
                    ? "Building STL…"
                    : processing
                      ? "Updating model…"
                      : "Download STL zip"}
                </button>
              </div>
            </div>
          </section>
        </div>

        <footer className="mt-10 text-center text-xs text-zinc-400">
          Runs entirely in your browser — uploaded fonts never leave your device.
        </footer>
      </div>
    </main>
  );
}

