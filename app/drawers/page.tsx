"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolNav from "@/components/ToolNav";
import SettingsSidebar from "@/components/SettingsSidebar";
import {
  Card,
  SectionHeading,
  ResetButton,
  CopyLinkButton,
} from "@/components/Inputs";
import { useStoredState } from "@/components/useStoredState";
import DrawersControls, {
  type DrawersControlValues,
} from "@/components/DrawersControls";
import { LoadingOverlay, Spinner } from "@/components/Spinner";
import PrintSummary from "@/components/PrintSummary";
import { build3MF, buildSTL, buildSTLZip } from "@/lib/exporters";
import type { DrawersJobResult } from "@/lib/geometryJobs";
import { runGeometryTask, isCancelled } from "@/lib/geometryRunner";
import type { DecorDesign, DecorInput } from "@/lib/decor";
import {
  countDesignColours,
  dominantDesignColour,
  fillEnclosedDesign,
  isLineArtDesign,
  resampleGrid,
} from "@/lib/decor";
import { detectDesignPalette, designFromPixels, readDesignPixels } from "@/lib/decorRaster";
import type { DesignPixels } from "@/lib/decorRaster";
import type { RGB } from "@/lib/quantize";
import { safeFileBase, saveBlob } from "@/lib/download";
import { checkImagePixels } from "@/lib/uploadGuard";
import { saveToolImage } from "@/lib/projectStore";
import { useStoredToolImage } from "@/components/useStoredToolImage";
import {
  DEFAULT_DRAWERS_CFG as DEFAULT_CFG,
  normalizeDrawersCfg,
} from "@/lib/toolSettings";
import { emitToast } from "@/lib/toast";
import { SAMPLE_IMAGE_NAME, sampleImageDataUrl } from "@/lib/sampleImage";

const PreviewGeneric = dynamic(() => import("@/components/PreviewGeneric"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
      Loading 3D preview…
    </div>
  ),
});

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return v;
}

/** 2D top-down footprint preview: cabinet walls, cavity floor and the opening. */
function DrawersPreview2D({
  preview,
  gw,
  gh,
}: {
  preview: Uint8ClampedArray;
  gw: number;
  gh: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = gw;
    canvas.height = gh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(gw, gh);
    img.data.set(preview);
    ctx.putImageData(img, 0, 0);
  }, [preview, gw, gh]);
  return (
    <canvas
      ref={ref}
      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 [image-rendering:pixelated]"
    />
  );
}


export default function DrawersPage() {
  const [cfg, setCfg, resetCfg, shareCfg] = useStoredState<DrawersControlValues>(
    "drawers.cfg",
    DEFAULT_CFG,
    "drawers",
    normalizeDrawersCfg
  );
  const patch = useCallback(
    (p: Partial<DrawersControlValues>) => setCfg((c) => ({ ...c, ...p })),
    [setCfg]
  );

  const [fitNonce, setFitNonce] = useState(0);
  const [assembledFitNonce, setAssembledFitNonce] = useState(0);
  const [drawersOpen, setDrawersOpen] = useState(false);
  const [busy, setBusy] = useState<"3mf" | "stl" | null>(null);
  const [result, setResult] = useState<DrawersJobResult | null>(null);
  const [processing, setProcessing] = useState(false);
  const [showLoading, setShowLoading] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  /** Build progress (0..1) reported by the geometry worker. */
  const [buildProgress, setBuildProgress] = useState(0);

  // ---- decoration: the uploaded image, its palette and its design grid ----
  const [decorImage, setDecorImage] = useState<HTMLImageElement | null>(null);
  const [decorName, setDecorName] = useState<string | null>(null);
  const [decorError, setDecorError] = useState<string | null>(null);
  const [decorPalette, setDecorPalette] = useState<RGB[]>([]);
  /** The palette the *design grid* was mapped with (never edited by a swatch). */
  const [decorMapPalette, setDecorMapPalette] = useState<RGB[]>([]);
  const [decorCounts, setDecorCounts] = useState<number[]>([]);
  const [decorLineArt, setDecorLineArt] = useState(false);
  const [decorDetectNonce, setDecorDetectNonce] = useState(0);
  /** The image whose layout defaults were last applied (one auto-set per drop). */
  const decorAutoFor = useRef<DesignPixels | null>(null);

  const debCfg = useDebouncedValue(cfg, 160);
  const debDecorRes = useDebouncedValue(cfg.decorResolution, 160);

  // Restore the last uploaded decoration from IndexedDB.
  const { touch: touchDecorRestore } = useStoredToolImage(
    "drawers-decor",
    (img, name, url) => {
      setDecorImage(img);
      setDecorName(name);
      setDecorError(null);
      URL.revokeObjectURL(url);
    }
  );

  const onDecorFile = useCallback(
    (file: File) => {
      touchDecorRestore();
      setDecorError(null);
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const problem = checkImagePixels(file.name, img);
        if (problem) {
          URL.revokeObjectURL(url);
          setDecorError(problem);
          return;
        }
        const name = file.name.replace(/\.[^.]+$/, "") || "image";
        setDecorImage(img);
        setDecorName(name);
        URL.revokeObjectURL(url);
        void saveToolImage("drawers-decor", name, file);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setDecorError(`Couldn’t read “${file.name}” — try a PNG, JPG or WebP image.`);
      };
      img.src = url;
    },
    [touchDecorRestore]
  );

  const onDecorSample = useCallback(() => {
    const url = sampleImageDataUrl();
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      setDecorImage(img);
      setDecorName(SAMPLE_IMAGE_NAME);
      setDecorError(null);
    };
    img.src = url;
  }, []);

  const removeDecor = useCallback(() => {
    setDecorImage(null);
    setDecorName(null);
    setDecorError(null);
    setDecorPalette([]);
    setDecorMapPalette([]);
    setDecorCounts([]);
    setDecorLineArt(false);
    decorAutoFor.current = null;
  }, []);

  // colours are detected once per image (and colour count), so editing a swatch
  // or nudging the design resolution does not throw the palette away. The grid
  // is at 192 cells so the line-art fill (which needs ~128 to close a hairline)
  // and the pixel counts it shows match the filled geometry.
  const decorDetect = useMemo(
    () => (decorImage ? readDesignPixels(decorImage, 192) : null),
    [decorImage]
  );
  useEffect(() => {
    if (!decorDetect) {
      setDecorLineArt(false);
      return;
    }
    const { palette, counts: rawCounts } = detectDesignPalette(
      decorDetect,
      cfg.decorColorCount
    );
    if (palette.length === 0) {
      setDecorPalette([]);
      setDecorMapPalette([]);
      setDecorCounts([]);
      setDecorLineArt(false);
      return;
    }
    const raw = designFromPixels(decorDetect, palette);
    const dominant = dominantDesignColour(raw);
    const fillable = fillEnclosedDesign(raw, dominant);
    // A sparse ink on a transparent background with enclosed regions is line
    // art: the enclosed areas are the design. Solid photos stay a normal inlay.
    const lineArt = isLineArtDesign(raw) && fillable.filledComponents > 0;
    const counts = lineArt
      ? countDesignColours(fillable.design, palette.length)
      : rawCounts;
    setDecorPalette(palette);
    setDecorMapPalette(palette);
    setDecorCounts(counts);
    setDecorLineArt(lineArt);
    let commonest = -1;
    let best = -1;
    counts.forEach((n, i) => {
      if (n > best) {
        best = n;
        commonest = i;
      }
    });
    // In a line drawing the face is the (transparent) background, so the ink is
    // the inlay. In a normal image the commonest colour is the face.
    const inlay = palette.map((_, i) =>
      lineArt
        ? (counts[i] ?? 0) > 0
        : (counts[i] ?? 0) > 0 && i !== commonest
    );
    // Layout defaults follow the image once, on a new upload: line art becomes a
    // raised applique, other images stay a recessed inlay. Changing the colour
    // count or re-detecting must not throw the user's tweaks away.
    const fresh = decorAutoFor.current !== decorDetect;
    decorAutoFor.current = decorDetect;
    setCfg((c) => {
      if (!fresh) return { ...c, decorInlay: inlay };
      return {
        ...c,
        decorInlay: inlay,
        decorFill: lineArt,
        ...(lineArt
          ? {
              decorRecessMm: 0,
              decorProudMm: 3.5,
              decorSizePct: 0.9,
              decorResolution: Math.max(c.decorResolution, 192),
              decorBackgroundInlay: false,
              // the fronts are the decorated face, so they take the cabinet's
              // colour (the reference's yellow chest has yellow fronts)
              frontColor: c.color,
            }
          : {
              decorRecessMm: 1.2,
              decorProudMm: 0,
              decorSizePct: 0.8,
              decorBackgroundInlay: true,
            }),
      };
    });
  }, [decorDetect, cfg.decorColorCount, decorDetectNonce, setCfg]);

  const decorDesign = useMemo((): DecorDesign | null => {
    if (!decorImage || decorMapPalette.length === 0) return null;
    // Filling needs the outline closed: at the default 128-cell grid a hairline
    // is ~1.5 cells wide, while at 96 it can have gaps. If the user asked for a
    // coarser print grid, the *filled* design is resampled back down.
    const rasterRes = cfg.decorFill ? Math.max(debDecorRes, 128) : debDecorRes;
    const raw = designFromPixels(readDesignPixels(decorImage, rasterRes), decorMapPalette);
    if (!cfg.decorFill) return raw;
    let design = fillEnclosedDesign(raw, dominantDesignColour(raw)).design;
    const longest = Math.max(design.gw, design.gh);
    // Only downsample when the fill had to be computed above the requested grid
    // (it needs ~128 cells to close a hairline); the one-cell rounding of the
    // normal read is not worth resampling.
    if (longest > 0 && debDecorRes + 1 < longest) {
      const s = debDecorRes / longest;
      const tw = Math.max(1, Math.round(design.gw * s));
      const th = Math.max(1, Math.round(design.gh * s));
      design = { grid: resampleGrid(design, tw, th), gw: tw, gh: th };
    }
    return design;
  }, [decorImage, debDecorRes, decorMapPalette, cfg.decorFill]);

  const decor = useMemo((): DecorInput | undefined => {
    if (!decorDesign || cfg.decorFaces.length === 0) return undefined;
    return {
      design: decorDesign,
      palette: decorPalette,
      inlay: decorPalette.map((_, i) => cfg.decorInlay[i] === true),
      faces: cfg.decorFaces,
      recessMm: cfg.decorRecessMm,
      proudMm: cfg.decorProudMm,
      clearanceMm: cfg.decorClearanceMm,
      sizePct: cfg.decorSizePct,
      offset: [0, 0],
      background: cfg.decorBackground,
      backgroundInlay: cfg.decorBackgroundInlay,
    };
  }, [
    decorDesign,
    decorPalette,
    cfg.decorFaces,
    cfg.decorInlay,
    cfg.decorRecessMm,
    cfg.decorProudMm,
    cfg.decorClearanceMm,
    cfg.decorSizePct,
    cfg.decorBackground,
    cfg.decorBackgroundInlay,
  ]);

  useEffect(() => {
    setProcessing(true);
    setBuildProgress(0);
    const showTimer = setTimeout(() => setShowLoading(true), 250);
    let live = true;
    // Build in the Web Worker (with a progress readout) so the page stays
    // responsive; changing a setting cancels the previous build.
    const task = runGeometryTask<"drawers">(
      {
        kind: "drawers",
        args: {
          cabinetWidthMm: debCfg.cabinetWidthMm,
          cabinetDepthMm: debCfg.cabinetDepthMm,
          cabinetHeightMm: debCfg.cabinetHeightMm,
          wallMm: debCfg.wallMm,
          floorMm: debCfg.floorMm,
          roofMm: debCfg.roofMm,
          shelfMm: debCfg.shelfMm,
          shelfRailMm: debCfg.shelfRailMm,
          drawerCount: debCfg.drawerCount,
          trayWallMm: debCfg.trayWallMm,
          trayFloorMm: debCfg.trayFloorMm,
          frontMm: debCfg.frontMm,
          chamferMm: debCfg.chamferMm,
          fitClearanceMm: debCfg.fitClearanceMm,
          gapMm: debCfg.gapMm,
          resolution: debCfg.resolution,
          color: debCfg.color,
          drawerColor: debCfg.drawerColor,
          frontColor: debCfg.frontColor,
          trayWallStyle: debCfg.trayWallStyle,
          hexMm: debCfg.hexMm,
          decor,
        },
      },
      (f) => {
        if (live) setBuildProgress(f);
      }
    );
    task.promise
      .then((r) => {
        if (!live) return;
        setResult(r);
        setFitNonce((n) => n + 1);
        setAssembledFitNonce((n) => n + 1);
        setBuildError(null);
      })
      .catch((e) => {
        if (!live || isCancelled(e)) return;
        console.error(e);
        setResult(null);
        setBuildError(
          "Couldn’t build the drawers with these settings — try smaller drawers, thinner walls or a lower resolution."
        );
      })
      .finally(() => {
        if (!live) return;
        clearTimeout(showTimer);
        setProcessing(false);
        setShowLoading(false);
      });
    return () => {
      live = false;
      clearTimeout(showTimer);
      task.cancel();
    };
  }, [debCfg, decor]);

  const parts = useMemo(
    () =>
      (result?.parts ?? [])
        .filter((p) => p.positions.length > 0)
        .map((p) => ({
          name: p.name,
          color: p.color,
          positions: p.positions,
        })),
    [result]
  );

  const assembledParts = useMemo(
    () =>
      (result?.assembled.parts ?? [])
        .filter((p) => p.positions.length > 0)
        .map((p) => ({
          name: p.name,
          color: p.color,
          positions: p.positions,
        })),
    [result]
  );

  // the assembled preview can animate the drawers out; PreviewGeneric applies
  // this as a per-frame mesh translation, so it costs no geometry work
  const assembledMotion = useMemo(
    () => ({
      open: drawersOpen,
      offset: [0, -(result?.assembled.openMm ?? 0), 0] as [
        number,
        number,
        number,
      ],
      durationMs: 900,
      match: (name: string) => /^(Front|Tray)/.test(name),
    }),
    [drawersOpen, result]
  );

  const fileBase = useMemo(
    () =>
      `drawers-${Math.round(cfg.cabinetWidthMm)}x${Math.round(
        cfg.cabinetDepthMm
      )}x${Math.round(cfg.cabinetHeightMm)}-${cfg.drawerCount}drawer${
        decorName ? `-${safeFileBase(decorName, "decor")}` : ""
      }`,
    [
      cfg.cabinetWidthMm,
      cfg.cabinetDepthMm,
      cfg.cabinetHeightMm,
      cfg.drawerCount,
      decorName,
    ]
  );

  const download3MF = useCallback(async () => {
    if (parts.length === 0 || busy) return;
    setBusy("3mf");
    try {
      saveBlob(await build3MF(parts), `${fileBase}.3mf`);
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
      if (parts.length === 1) {
        saveBlob(new Blob([buildSTL(parts[0].positions)]), `${fileBase}.stl`);
      } else {
        saveBlob(await buildSTLZip(parts), `${fileBase}-stl.zip`);
      }
    } catch (e) {
      console.error(e);
      emitToast("Couldn't build the STL — try again or lower the resolution.");
    } finally {
      setBusy(null);
    }
  }, [parts, busy, fileBase]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <header className="mb-8">
          <ToolNav active="/drawers" />
          <h1 className="text-3xl font-bold tracking-tight">
            Drawers <span className="text-zinc-500">→</span> 3D Print
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
            Build a freestanding chest of drawers: an open-front cabinet divided
            into compartments by side-rail shelves, plus matching drawer fronts
            and trays (joined by a dovetail) printed beside it. Tune the size,
            wall thickness and fit, then export 3MF / STL for Bambu Studio or
            PrusaSlicer.
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <SettingsSidebar>
            <Card>
              <div className="mb-3 flex items-center justify-between gap-3">
                <SectionHeading>Drawer cabinet settings</SectionHeading>
                <div className="flex items-center gap-3">
                  {processing && <Spinner label="Updating…" />}
                  <CopyLinkButton getUrl={shareCfg} />
                  <ResetButton onClick={resetCfg} />
                </div>
              </div>
              <DrawersControls
                v={cfg}
                onChange={patch}
                decor={{
                  fileName: decorName,
                  error: decorError,
                  onFile: onDecorFile,
                  onSample: onDecorSample,
                  onRemove: removeDecor,
                  palette: decorPalette,
                  counts: decorCounts,
                  lineArt: decorLineArt,
                  onPalette: (i, color) =>
                    setDecorPalette((p) => {
                      const next = [...p];
                      next[i] = color;
                      return next;
                    }),
                  onInlay: (i, on) =>
                    setCfg((c) => {
                      const next = [...c.decorInlay];
                      next[i] = on;
                      return { ...c, decorInlay: next };
                    }),
                  onAutoPalette: () => setDecorDetectNonce((n) => n + 1),
                }}
              />
            </Card>
          </SettingsSidebar>

          <section>
            {result && parts.length > 0 ? (
              <>
                <div className="space-y-6">
                  <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50">
                    <div className="border-b border-zinc-800 px-4 py-2">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                        Footprint (2D)
                      </h3>
                    </div>
                    <div className="flex items-center justify-center bg-zinc-950 p-2">
                      <div className="w-full max-w-md">
                        <DrawersPreview2D
                          preview={result.preview}
                          gw={result.gw}
                          gh={result.gh}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50">
                    <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                        3D preview — as printed
                      </h3>
                    </div>
                    <div className="relative h-96 bg-zinc-950">
                      <PreviewGeneric
                        parts={result.parts}
                        bboxMm={result.bboxMm}
                        centerMm={result.centerMm}
                        fitNonce={fitNonce}
                      />
                      {showLoading && (
                        <LoadingOverlay
                          title={`Building…${buildProgress > 0 ? ` ${Math.round(buildProgress * 100)}%` : ""}`}
                        />
                      )}
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50">
                    <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                        3D preview — assembled
                      </h3>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setDrawersOpen((o) => !o)}
                          className="text-xs text-zinc-500 hover:text-zinc-300"
                        >
                          {drawersOpen ? "Close drawers" : "Open drawers"}
                        </button>
                      </div>
                    </div>
                    <div className="relative h-96 bg-zinc-950">
                      <PreviewGeneric
                        parts={assembledParts}
                        bboxMm={result.assembled.bboxMm}
                        centerMm={result.assembled.centerMm}
                        fitNonce={assembledFitNonce}
                        motion={assembledMotion}
                      />
                      {showLoading && (
                        <LoadingOverlay
                          title={`Building…${buildProgress > 0 ? ` ${Math.round(buildProgress * 100)}%` : ""}`}
                        />
                      )}
                    </div>
                  </div>
                </div>

                <PrintSummary parts={parts} title="Drawer cabinet" />

                {result.warnings.length > 0 && (
                  <div className="mt-4 space-y-2">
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


                <div className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                  <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-xs tabular-nums text-zinc-400">
                    <span>
                      Cabinet: {result.widthMm.toFixed(0)} x{" "}
                      {result.heightMm.toFixed(0)} x {result.depthMm.toFixed(0)}{" "}
                      mm
                    </span>
                    <span>
                      Compartments: {result.drawerCount} x{" "}
                      {result.compartmentHeightMm.toFixed(1)} mm
                    </span>
                    <span>
                      Triangles:{" "}
                      {Math.round(result.triangleCount).toLocaleString()}
                    </span>
                    <span>Parts: {parts.length}</span>
                  </div>
                  <p className="mb-4 max-w-2xl text-xs leading-relaxed text-zinc-500">
                    The first view is the print layout: the cube on its back with
                    the opening facing up (so nothing bridges the cavity) and the
                    drawers beside it. The second is the same chest assembled — use
                    <span className="text-zinc-400"> Open drawers </span>
                    to slide every drawer out and back, or drag to orbit it. Each
                    front drops onto its compartment&apos;s tenons with the tray slid
                    in behind. Import as one object and assign an extruder to each
                    part; the slicer unions the cabinet (with its shelves), fronts
                    and trays into one printable assembly.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={download3MF}
                      disabled={busy !== null || processing}
                      className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === "3mf"
                        ? "Building 3MF…"
                        : processing
                          ? "Updating model…"
                          : `Download 3MF (${parts.length} part${parts.length > 1 ? "s" : ""})`}
                    </button>
                    <button
                      type="button"
                      onClick={downloadSTLs}
                      disabled={busy !== null || processing}
                      className="rounded-lg border border-zinc-700 bg-zinc-800/60 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === "stl"
                        ? "Building STL…"
                        : processing
                          ? "Updating model…"
                          : parts.length > 1
                            ? `Download STL zip (${parts.length} files)`
                            : "Download STL"}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex h-96 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/50 px-6 text-center text-sm text-zinc-500">
                {buildError ? (
                  <span role="alert" className="text-amber-300">
                    {buildError}
                  </span>
                ) : (
                  "Building…"
                )}
              </div>
            )}
          </section>
        </div>

        <footer className="mt-10 text-center text-xs text-zinc-400">
          Runs entirely in your browser — nothing leaves your device.
        </footer>
      </div>
    </main>
  );
}

