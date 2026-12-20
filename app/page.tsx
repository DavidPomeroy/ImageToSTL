"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import Dropzone from "@/components/Dropzone";
import Controls from "@/components/Controls";
import ToolNav from "@/components/ToolNav";
import {
  Card,
  SectionHeading,
  ResetButton,
  CopyLinkButton,
} from "@/components/Inputs";
import PaletteEditor from "@/components/PaletteEditor";
import Preview2D from "@/components/Preview2D";
import PrintSummary from "@/components/PrintSummary";
import { usePrintProfile } from "@/components/ProfileProvider";
import { LoadingOverlay, Spinner } from "@/components/Spinner";
import {
  downscaleImageData,
  meshPartPositions,
  processImageData,
  type PrintMode,
  type ProcessedImage,
} from "@/lib/pipeline";
import { autoPalette, collectPixels, type RGB } from "@/lib/quantize";
import { customRectBounds, type ShapeType } from "@/lib/shapes";
import { curveRadius } from "@/lib/curve";
import { build3MF, buildSTL, buildSTLZip } from "@/lib/exporters";
import { saveFramePrefill, FRAME_SHAPE_TYPES } from "@/lib/framePrefill";
import { saveBoxPrefill, BOX_SHAPE_TYPES } from "@/lib/boxPrefill";
import { saveBlob } from "@/lib/download";
import { decodeState, shareUrl, syncUrlState } from "@/lib/urlState";

const Preview3D = dynamic(() => import("@/components/Preview3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
      Loading 3D preview…
    </div>
  ),
});

const IMAGE_SETTINGS_KEY = "i2stl.image.settings";
const PRINT_MODES: readonly PrintMode[] = ["mosaic", "layered", "lithophane", "cmyk"];
function isPrintMode(v: unknown): v is PrintMode {
  return (PRINT_MODES as readonly string[]).includes(v as string);
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return v;
}

export default function Home() {
  const router = useRouter();
  const { profile } = usePrintProfile();
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageName, setImageName] = useState("image");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [mode, setMode] = useState<PrintMode>("mosaic");
  const [colorCount, setColorCount] = useState(4);
  const [resolution, setResolution] = useState(120);
  const [widthMm, setWidthMm] = useState(100);
  const [depthMm, setDepthMm] = useState(5);
  const [layerHeight, setLayerHeight] = useState(0.2);
  const [minThickness, setMinThickness] = useState(0.8);
  const [colorLayers, setColorLayers] = useState(4);
  const [whiteMinLayers, setWhiteMinLayers] = useState(2);
  const [whiteMaxLayers, setWhiteMaxLayers] = useState(16);
  const [mosaicTopMm, setMosaicTopMm] = useState(0.8);
  const [mosaicBaseColor, setMosaicBaseColor] = useState<RGB>([24, 24, 27]);
  const [palette, setPalette] = useState<RGB[]>([]);
  const [fitNonce, setFitNonce] = useState(0);
  const [smooth, setSmooth] = useState(false);
  const [shapeType, setShapeType] = useState<ShapeType>("rectangle");
  const [shapeCx, setShapeCx] = useState(0.5);
  const [shapeCy, setShapeCy] = useState(0.5);
  const [shapeSize, setShapeSize] = useState(1);
  const [shapeCropW, setShapeCropW] = useState(0.8);
  const [shapeCropH, setShapeCropH] = useState(0.8);
  const [borderMm, setBorderMm] = useState(0);
  const [curveDeg, setCurveDeg] = useState(0);
  const [busy, setBusy] = useState<"3mf" | "stl" | null>(null);
  /** Set when an uploaded file cannot be decoded as an image. */
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Regenerating the plate after a settings change is heavy (quantization +
  // mesh building), so it is computed asynchronously with a loading indicator
  // instead of synchronously freezing the UI during render.
  const [processed, setProcessed] = useState<ProcessedImage | null>(null);
  const [exportParts, setExportParts] = useState<
    ReturnType<typeof meshPartPositions>
  >([]);
  /** True from the moment settings change until the new model is ready. */
  const [processing, setProcessing] = useState(false);
  /** The overlay/spinner only appears if processing outlasts a short grace
   *  period, so snappy recalculations don't flash a loading state. */
  const [showLoading, setShowLoading] = useState(false);
  const processingRun = useRef(0);

  const debouncedResolution = useDebouncedValue(resolution, 150);
  const shapePos = useMemo(() => ({ cx: shapeCx, cy: shapeCy }), [shapeCx, shapeCy]);
  const debouncedShapePos = useDebouncedValue(shapePos, 120);

  // ---- Persist the plate settings across reloads (localStorage) ----
  // The snapshot is restored once after mount and saved whenever it changes;
  // the uploaded image and palette are rebuilt from the file itself.
  const settingsSnapshot = useMemo(
    () => ({
      mode, colorCount, resolution, widthMm, depthMm, layerHeight,
      minThickness, colorLayers, whiteMinLayers, whiteMaxLayers,
      mosaicTopMm, mosaicBaseColor, smooth, shapeType, shapeCx, shapeCy,
      shapeSize, shapeCropW, shapeCropH, borderMm, curveDeg,
    }),
    [
      mode, colorCount, resolution, widthMm, depthMm, layerHeight,
      minThickness, colorLayers, whiteMinLayers, whiteMaxLayers,
      mosaicTopMm, mosaicBaseColor, smooth, shapeType, shapeCx, shapeCy,
      shapeSize, shapeCropW, shapeCropH, borderMm, curveDeg,
    ]
  );
  const [settingsHydrated, setSettingsHydrated] = useState(false);

  useEffect(() => {
    try {
      const fromUrl = decodeState<Record<string, unknown>>("image");
      const raw = fromUrl
        ? null
        : window.localStorage.getItem(IMAGE_SETTINGS_KEY);
      const stored =
        fromUrl ??
        (raw ? (JSON.parse(raw) as Record<string, unknown>) : null);
      if (stored) {
        const s = stored;
        if (isPrintMode(s.mode)) setMode(s.mode);
        const setNum = (key: string, set: (v: number) => void) => {
          const v = s[key];
          if (typeof v === "number" && Number.isFinite(v)) set(v);
        };
        setNum("colorCount", setColorCount);
        setNum("resolution", setResolution);
        setNum("widthMm", setWidthMm);
        setNum("depthMm", setDepthMm);
        setNum("layerHeight", setLayerHeight);
        setNum("minThickness", setMinThickness);
        setNum("colorLayers", setColorLayers);
        setNum("whiteMinLayers", setWhiteMinLayers);
        setNum("whiteMaxLayers", setWhiteMaxLayers);
        setNum("mosaicTopMm", setMosaicTopMm);
        setNum("shapeSize", setShapeSize);
        setNum("shapeCx", setShapeCx);
        setNum("shapeCy", setShapeCy);
        setNum("shapeCropW", setShapeCropW);
        setNum("shapeCropH", setShapeCropH);
        setNum("borderMm", setBorderMm);
        setNum("curveDeg", setCurveDeg);
        if (typeof s.smooth === "boolean") setSmooth(s.smooth);
        if (typeof s.shapeType === "string") {
          setShapeType(s.shapeType as ShapeType);
        }
        if (
          Array.isArray(s.mosaicBaseColor) &&
          s.mosaicBaseColor.length === 3 &&
          s.mosaicBaseColor.every((v) => typeof v === "number")
        ) {
          setMosaicBaseColor(s.mosaicBaseColor as RGB);
        }
      }
    } catch {
      /* ignore unreadable stored settings */
    }
    setSettingsHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Serialized snapshot last seen, so plain visits don't rewrite the URL. */
  const lastSnapshot = useRef<string | null>(null);
  useEffect(() => {
    if (!settingsHydrated) return;
    const next = JSON.stringify(settingsSnapshot);
    try {
      window.localStorage.setItem(IMAGE_SETTINGS_KEY, next);
    } catch {
      /* storage may be unavailable */
    }
    if (lastSnapshot.current !== null && lastSnapshot.current !== next) {
      syncUrlState("image", settingsSnapshot);
    }
    lastSnapshot.current = next;
  }, [settingsHydrated, settingsSnapshot]);

  const getShareUrl = useCallback(
    () => shareUrl("image", settingsSnapshot),
    [settingsSnapshot]
  );

  const resetSettings = useCallback(() => {
    setMode("mosaic");
    setColorCount(4);
    setResolution(120);
    setWidthMm(100);
    setDepthMm(5);
    setLayerHeight(0.2);
    setMinThickness(0.8);
    setColorLayers(4);
    setWhiteMinLayers(2);
    setWhiteMaxLayers(16);
    setMosaicTopMm(0.8);
    setMosaicBaseColor([24, 24, 27]);
    setSmooth(false);
    setShapeType("rectangle");
    setShapeCx(0.5);
    setShapeCy(0.5);
    setShapeSize(1);
    setShapeCropW(0.8);
    setShapeCropH(0.8);
    setBorderMm(0);
    setCurveDeg(0);
  }, []);

  const onFile = useCallback((file: File) => {
    setUploadError(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setImageName(file.name.replace(/\.[^.]+$/, "") || "image");
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setFitNonce((n) => n + 1);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setUploadError(
        `Couldn’t read “${file.name}” — try a PNG, JPG or WebP image.`
      );
    };
    img.src = url;
  }, []);

  // Generate a small flat-colour test picture so the pipeline can be tried
  // without hunting for a file.
  const loadSample = useCallback(() => {
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 320;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const sky = ctx.createLinearGradient(0, 0, 0, 320);
    sky.addColorStop(0, "#f97316");
    sky.addColorStop(0.55, "#fbbf24");
    sky.addColorStop(0.56, "#0ea5e9");
    sky.addColorStop(1, "#1e3a8a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 480, 320);
    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.arc(340, 120, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#312e81";
    ctx.beginPath();
    ctx.moveTo(0, 250);
    ctx.lineTo(120, 170);
    ctx.lineTo(210, 235);
    ctx.lineTo(320, 140);
    ctx.lineTo(480, 260);
    ctx.lineTo(480, 320);
    ctx.lineTo(0, 320);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#1e1b4b";
    ctx.beginPath();
    ctx.moveTo(0, 300);
    ctx.lineTo(150, 240);
    ctx.lineTo(300, 300);
    ctx.lineTo(480, 250);
    ctx.lineTo(480, 320);
    ctx.lineTo(0, 320);
    ctx.closePath();
    ctx.fill();
    const url = c.toDataURL("image/png");
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setImageName("sample");
      setUploadError(null);
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setFitNonce((n) => n + 1);
    };
    img.src = url;
  }, []);

  const imageData = useMemo(
    () => (image ? downscaleImageData(image, debouncedResolution) : null),
    [image, debouncedResolution]
  );

  // auto-detect palette colors whenever the (downscaled) image or target color count changes
  useEffect(() => {
    if (!imageData) return;
    setPalette(autoPalette(collectPixels(imageData.data), colorCount));
  }, [imageData, colorCount]);

  const regeneratePalette = useCallback(() => {
    if (imageData) setPalette(autoPalette(collectPixels(imageData.data), colorCount));
  }, [imageData, colorCount]);

  useEffect(() => {
    if (
      !imageData ||
      !(mode === "lithophane" || mode === "cmyk" || palette.length > 0)
    ) {
      setProcessed(null);
      setExportParts([]);
      setProcessing(false);
      setShowLoading(false);
      return;
    }
    // Cancel any in-flight run: stale results are discarded via the run id.
    const runId = ++processingRun.current;
    setProcessing(true);

    // Show the loading indicator only if the regeneration is still running
    // after a short grace period (avoids spinner flashing on fast recalcs).
    const spinnerTimer = setTimeout(() => {
      if (processingRun.current === runId) setShowLoading(true);
    }, 120);

    // Give the browser a moment to paint the spinner (and coalesce rapid
    // slider changes) before the heavy synchronous work blocks the thread.
    const workTimer = setTimeout(() => {
      if (processingRun.current !== runId) return;
      requestAnimationFrame(() => {
        if (processingRun.current !== runId) return;
        const p = processImageData(
          imageData,
          palette,
          widthMm,
          depthMm,
          mode,
          layerHeight,
          minThickness,
          {
            colorLayers,
            whiteMinLayers,
            whiteMaxLayers,
          },
          smooth,
          {
            shape:
              shapeType === "rectangle"
                ? undefined
                : {
                    type: shapeType,
                    cx: debouncedShapePos.cx,
                    cy: debouncedShapePos.cy,
                    size: shapeSize,
                    w: shapeCropW,
                    h: shapeCropH,
                  },
            borderMm,
          },
          curveDeg,
          mode === "mosaic"
            ? { topMm: mosaicTopMm, baseColor: mosaicBaseColor }
            : undefined
        );
        if (processingRun.current !== runId) return;
        setExportParts(
          meshPartPositions(p).filter((part) => part.positions.length > 0)
        );
        setProcessed(p);
        setProcessing(false);
        setShowLoading(false);
      });
    }, 150);

    return () => {
      clearTimeout(spinnerTimer);
      clearTimeout(workTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    imageData,
    palette,
    widthMm,
    depthMm,
    mode,
    layerHeight,
    minThickness,
    colorLayers,
    whiteMinLayers,
    whiteMaxLayers,
    smooth,
    shapeType,
    debouncedShapePos,
    shapeSize,
    shapeCropW,
    shapeCropH,
    borderMm,
    curveDeg,
    mosaicTopMm,
    mosaicBaseColor,
  ]);
  const hasGeometry = exportParts.length > 0;
  const fileBase =
    mode === "cmyk"
      ? `${imageName}-cmyk-lithophane`
      : mode === "lithophane"
        ? `${imageName}-lithophane`
        : `${imageName}-${palette.length}color-${mode}`;

  const download3MF = useCallback(async () => {
    if (!hasGeometry) return;
    setBusy("3mf");
    try {
      saveBlob(await build3MF(exportParts), `${fileBase}.3mf`);
    } finally {
      setBusy(null);
    }
  }, [exportParts, hasGeometry, fileBase]);

  const downloadSTLs = useCallback(async () => {
    if (!hasGeometry) return;
    setBusy("stl");
    try {
      if (mode === "lithophane") {
        saveBlob(
          new Blob([buildSTL(exportParts[0].positions)]),
          `${fileBase}.stl`
        );
      } else {
        saveBlob(
          await buildSTLZip(exportParts),
          `${fileBase}-stls.zip`
        );
      }
    } finally {
      setBusy(null);
    }
  }, [exportParts, hasGeometry, fileBase]);

  const counts = processed ? processed.meshes.map((m) => m.pixelCount) : [];
  const pixelArea = processed ? processed.pixelSizeMm ** 2 : 0;
  const swapBands = processed ? processed.bands.slice(1) : [];

  // "Copy settings to Frame → 3D": stash the plate's outline, size and curvature
  // and open the frame tool, which picks them up and builds a matching frame.
  const copyToFrame = useCallback(() => {
    const height = processed
      ? processed.heightMm
      : image
        ? (widthMm * image.naturalHeight) / image.naturalWidth
        : widthMm;
    saveFramePrefill({
      shapeType: FRAME_SHAPE_TYPES.includes(shapeType) ? shapeType : "rectangle",
      shapeCx,
      shapeCy,
      shapeSize,
      plateWidthMm: widthMm,
      plateHeightMm: Math.max(5, Math.round(height * 10) / 10),
      plateThicknessMm: processed ? processed.depthMm : depthMm,
      curveDeg,
    });
    router.push("/frame");
  }, [
    processed,
    image,
    widthMm,
    depthMm,
    shapeType,
    shapeCx,
    shapeCy,
    shapeSize,
    curveDeg,
    router,
  ]);

  // "Copy settings to Box → 3D": stash the plate's outline and size and open the
  // box tool, which builds a matching box whose lid receives this plate.
  const copyToBox = useCallback(() => {
    const height = processed
      ? processed.heightMm
      : image
        ? (widthMm * image.naturalHeight) / image.naturalWidth
        : widthMm;
    saveBoxPrefill({
      shapeType: BOX_SHAPE_TYPES.includes(shapeType) ? shapeType : "rectangle",
      shapeCx,
      shapeCy,
      shapeSize,
      plateWidthMm: widthMm,
      plateHeightMm: Math.max(5, Math.round(height * 10) / 10),
      plateThicknessMm: processed ? processed.depthMm : depthMm,
      curveDeg,
    });
    router.push("/box");
  }, [
    processed,
    image,
    widthMm,
    depthMm,
    shapeType,
    shapeCx,
    shapeCy,
    shapeSize,
    curveDeg,
    router,
  ]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <header className="mb-8">
          <ToolNav active="/" />
          <h1 className="text-3xl font-bold tracking-tight">
            Image <span className="text-zinc-500">→</span> Multi-Color 3D Print
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
            Upload an image and turn it into a multi-colour 3D-printable
            plate (2–16 filaments, 5&nbsp;mm deep by default) — flat
            multi-material mosaic, HueForge-style layered relief,
            single-filament lithophane, or full-colour CMYK lithophane. Exports
            as 3MF or STL, ready for Bambu Studio or PrusaSlicer. Everything
            runs locally in your browser.
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="space-y-6">
            <Card>
              <SectionHeading className="mb-3">
                1 · Upload image
              </SectionHeading>
              <Dropzone
                onFile={onFile}
                fileName={image ? imageName : null}
                error={uploadError}
              />
            </Card>

            <Card>
              <div className="mb-3 flex items-center justify-between gap-3">
                <SectionHeading>2 · Print settings</SectionHeading>
                <div className="flex items-center gap-3">
                  {processing && <Spinner label="Updating…" />}
                  <CopyLinkButton getUrl={getShareUrl} />
                  <ResetButton onClick={resetSettings} />
                </div>
              </div>
              <Controls
                mode={mode}
                colorCount={colorCount}
                resolution={resolution}
                widthMm={widthMm}
                depthMm={depthMm}
                layerHeight={layerHeight}
                minThickness={minThickness}
                colorLayers={colorLayers}
                whiteMinLayers={whiteMinLayers}
                whiteMaxLayers={whiteMaxLayers}
                mosaicTopMm={mosaicTopMm}
                mosaicBaseColor={mosaicBaseColor}
                smooth={smooth}
                shapeType={shapeType}
                shapeSize={shapeSize}
                shapeCropW={shapeCropW}
                shapeCropH={shapeCropH}
                borderMm={borderMm}
                curveDeg={curveDeg}
                onMode={setMode}
                onColorCount={setColorCount}
                onResolution={setResolution}
                onWidthMm={setWidthMm}
                onDepthMm={(v) => {
                  setDepthMm(v);
                  // Total thickness can never be less than the top color skin.
                  setMosaicTopMm((t) => Math.min(t, v));
                }}
                onLayerHeight={setLayerHeight}
                onMinThickness={setMinThickness}
                onColorLayers={setColorLayers}
                onWhiteMinLayers={setWhiteMinLayers}
                onWhiteMaxLayers={setWhiteMaxLayers}
                onMosaicTopMm={(v) =>
                  // Clamp: skin can never exceed the total thickness.
                  setMosaicTopMm(Math.min(v, depthMm))
                }
                onMosaicBaseColor={setMosaicBaseColor}
                onSmooth={setSmooth}
                onShapeType={setShapeType}
                onShapeSize={setShapeSize}
                onShapeCropW={setShapeCropW}
                onShapeCropH={setShapeCropH}
                onBorderMm={setBorderMm}
                onCurveDeg={setCurveDeg}
              />
            </Card>

            {processed && (mode === "mosaic" || mode === "layered") && (
              <Card>
                <SectionHeading className="mb-3">
                  {mode === "layered"
                    ? "3 · Filament stack (bottom → top)"
                    : "3 · Filament colors"}
                </SectionHeading>
                <PaletteEditor
                  palette={palette}
                  counts={counts}
                  pixelArea={pixelArea}
                  bands={processed.bands}
                  stacked={mode === "layered"}
                  onChange={(i, c) =>
                    setPalette((p) => {
                      const n = [...p];
                      n[i] = c;
                      return n;
                    })
                  }
                  onAuto={regeneratePalette}
                />
              </Card>
            )}

            {processed && mode === "cmyk" && (
              <Card>
                <SectionHeading className="mb-3">
                  3 · Filaments (print order)
                </SectionHeading>
                <ul className="space-y-2">
                  {[
                    ["Cyan", "#00aeef", "color layer · bottom"],
                    ["Magenta", "#ec008c", "color layer"],
                    ["Yellow", "#fff200", "color layer"],
                    ["White", "#f5f5f0", "lithophane relief · top"],
                  ].map(([name, hex, role]) => (
                    <li
                      key={name}
                      className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2"
                    >
                      <span
                        className="h-6 w-6 shrink-0 rounded-md border border-zinc-600"
                        style={{ backgroundColor: hex }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-zinc-200">
                          {name}
                        </div>
                        <div className="text-xs text-zinc-500">{role}</div>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs leading-relaxed text-zinc-500">
                  Load the 4 filaments into your AMS/MMU and assign each part
                  to its matching extruder — the slicer handles all swaps.
                </p>
              </Card>
            )}
          </aside>

          <section className="min-w-0 space-y-6">
            {!processed || !hasGeometry ? (
              <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
                {processing ? (
                  <>
                    <Spinner label="" />
                    <h3 className="mt-4 text-lg font-medium text-zinc-300">
                      Generating your plate…
                    </h3>
                    <p className="mt-1 max-w-sm text-sm text-zinc-500">
                      Downscaling, quantizing colors and building the meshes —
                      please wait a moment.
                    </p>
                  </>
                ) : (
                  <>
                <svg
                  className="mb-4 h-10 w-10 text-zinc-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Z"
                  />
                </svg>
                <h3 className="text-lg font-medium text-zinc-300">
                  No image yet
                </h3>
                <p className="mt-1 max-w-sm text-sm text-zinc-500">
                  Upload an image to generate a printable plate — flat
                  mosaic, HueForge-style relief, lithophane, or CMYK color
                  lithophane.
                </p>
                <ol className="mt-6 space-y-2 text-left text-sm text-zinc-500">
                  <li>
                    <span className="text-emerald-400">1 —</span> Drop in a
                    PNG/JPG (transparent areas become empty space)
                  </li>
                  <li>
                    <span className="text-emerald-400">2 —</span> It is shrunk
                    down and reduced to 2–16 filament colors
                  </li>
                  <li>
                    <span className="text-emerald-400">3 —</span> Download a 3MF
                    (or an STL zip) and assign filaments in your slicer
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={loadSample}
                  className="mt-6 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
                >
                  Try a sample image
                </button>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="grid gap-6 md:grid-cols-2">
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                    <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
                      Original · {image?.naturalWidth}×{image?.naturalHeight} px
                    </h3>
                    {imageUrl && (
                      <img
                        src={imageUrl}
                        alt="Original upload"
                        className="w-full rounded-lg border border-zinc-800 [background:repeating-conic-gradient(#27272a_0%_25%,#18181b_0%_50%)] [background-size:16px_16px]"
                      />
                    )}
                  </div>

                  <div className="relative rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                    <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
                      {processed.mode === "lithophane" || processed.mode === "cmyk" ? "Backlit preview" : "Quantized image"} · {processed.gw}×{processed.gh} px
                    </h3>
                    <Preview2D
                      grid={processed.grid}
                      gw={processed.gw}
                      gh={processed.gh}
                      palette={palette}
                      heights={processed.heights}
                      hMin={processed.minThicknessMm}
                      hMax={processed.depthMm}
                      cmykPreview={processed.cmykPreview}
                      borderMask={processed.border?.mask}
                      borderColor={processed.border?.color}
                      shapeOverlay={
                        shapeType !== "rectangle" && processed
                          ? {
                              type: shapeType,
                              cx: shapeCx * processed.gw,
                              cy: shapeCy * processed.gh,
                              radiusPx: (shapeSize * Math.min(processed.gw, processed.gh)) / 2,
                              borderPx: borderMm / processed.pixelSizeMm,
                              cropRect:
                                shapeType === "custom"
                                  ? customRectBounds(
                                      {
                                        type: shapeType,
                                        cx: shapeCx,
                                        cy: shapeCy,
                                        size: shapeSize,
                                        w: shapeCropW,
                                        h: shapeCropH,
                                      },
                                      processed.gw,
                                      processed.gh
                                    )
                                  : undefined,
                            }
                          : null
                      }
                      onShapeMove={
                        shapeType !== "rectangle" ? (cx, cy) => {
                          setShapeCx(cx);
                          setShapeCy(cy);
                        } : undefined
                      }
                    />
                    {showLoading && (
                      <LoadingOverlay
                        title="Regenerating preview…"
                        hint="Applying your settings — please wait."
                      />
                    )}
                    <dl className="mt-3 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-zinc-500">Plate size</dt>
                        <dd className="tabular-nums text-zinc-300">
                          {processed.widthMm.toFixed(0)} ×{" "}
                          {processed.heightMm.toFixed(1)} ×{" "}
                          {processed.depthMm.toFixed(1)} mm
                        </dd>
                      </div>
                      {processed.mode === "mosaic" && processed.mosaic && (
                        <div className="flex justify-between">
                          <dt className="text-zinc-500">
                            {processed.mosaic.hasBase ? "Base + skin" : "Full-height skin"}
                          </dt>
                          <dd className="tabular-nums text-zinc-300">
                            {processed.mosaic.hasBase ? (
                              <>
                                {processed.mosaic.baseTopMm.toFixed(1)} +{" "}
                                {processed.mosaic.topMm.toFixed(1)} mm
                              </>
                            ) : (
                              <>{processed.mosaic.topMm.toFixed(1)} mm</>
                            )}
                          </dd>
                        </div>
                      )}
                      {processed.mode === "layered" && processed.bands.length > 0 && (
                        <div className="flex justify-between">
                          <dt className="text-zinc-500">Height range</dt>
                          <dd className="tabular-nums text-zinc-300">
                            {processed.bands[0].z1.toFixed(1)} –{" "}
                            {processed.depthMm.toFixed(1)} mm (relief)
                          </dd>
                        </div>
                      )}
                      {processed.mode === "lithophane" &&
                        processed.minThicknessMm !== undefined && (
                          <div className="flex justify-between">
                            <dt className="text-zinc-500">Thickness range</dt>
                            <dd className="tabular-nums text-zinc-300">
                              {processed.minThicknessMm.toFixed(1)} –{" "}
                              {processed.depthMm.toFixed(1)} mm
                            </dd>
                          </div>
                        )}
                      {processed.mode === "cmyk" && (
                        <div className="flex justify-between">
                          <dt className="text-zinc-500">Layers (max)</dt>
                          <dd className="tabular-nums text-zinc-300">
                            {Math.round(
                              processed.depthMm / processed.layerHeight
                            )}
                          </dd>
                        </div>
                      )}
                      {curveDeg > 0 && (
                        <div className="flex justify-between">
                          <dt className="text-zinc-500">Bend radius</dt>
                          <dd className="tabular-nums text-zinc-300">
                            {curveRadius(processed.widthMm, curveDeg).toFixed(1)} mm
                          </dd>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <dt className="text-zinc-500">Pixel size</dt>
                        <dd className="tabular-nums text-zinc-300">
                          {processed.pixelSizeMm.toFixed(2)} mm
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-zinc-500">Pixels printed</dt>
                        <dd className="tabular-nums text-zinc-300">
                          {processed.filledPixels.toLocaleString()} /{" "}
                          {(processed.gw * processed.gh).toLocaleString()}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-zinc-500">Triangles</dt>
                        <dd className="tabular-nums text-zinc-300">
                          {processed.triangleCount.toLocaleString()}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                {processed.pixelSizeMm < profile.nozzleMm && (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-300">
                    One pixel is {processed.pixelSizeMm.toFixed(2)}&nbsp;mm —
                    finer than your {profile.nozzleMm.toFixed(2)}&nbsp;mm nozzle
                    can reproduce. Lower the resolution or increase the plate
                    width for cleaner prints.
                  </p>
                )}

                <div className="relative h-[500px] overflow-hidden rounded-2xl border border-zinc-800 bg-gradient-to-b from-zinc-900/60 to-zinc-950">
                    <Preview3D processed={processed} fitNonce={fitNonce} />
                    {showLoading && (
                      <LoadingOverlay
                        title="Generating model…"
                        hint="Rebuilding the meshes for your new settings."
                      />
                    )}
                    <span className="pointer-events-none absolute bottom-3 left-3 text-xs text-zinc-500">
                      Drag to orbit · scroll to zoom
                    </span>
                  </div>

                <PrintSummary
                  parts={exportParts}
                  processed={processed}
                  title={`${imageName} ${mode}`}
                />

                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                  <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-zinc-400">
                    {mode === "lithophane" ? "3" : "4"} · Export
                  </h3>
                  <p className="mb-4 max-w-2xl text-xs leading-relaxed text-zinc-500">
                    {processed.mode === "lithophane"
                      ? "One single-filament part: print flat with the relief side up, white or natural PLA, high infill (or several walls). Hold the print in front of a light — thin areas glow bright, thick areas stay dark."
                      : processed.mode === "cmyk"
                        ? "4 parts in print order — Cyan (bottom), Magenta, Yellow, then the White relief on top. Import the 3MF as one object with multiple parts (or all 4 STLs aligned at the origin) and assign each part its filament. Slice with the layer height you set, then backlight the print."
                        : processed.mode === "mosaic" && processed.mosaic
                          ? processed.mosaic.hasBase
                            ? `The 3MF bundles the base plus all ${exportParts.length - 1} color skins with their filament colors: print the ${processed.mosaic.baseTopMm.toFixed(1)} mm base in one filament, then the ${processed.mosaic.topMm.toFixed(1)} mm color skin on top. Import as one object with multiple parts, aligned at the origin.`
                            : `The 3MF bundles all ${exportParts.length} full-height color parts with their filament colors: open it in Bambu Studio / PrusaSlicer, import as one object with multiple parts, and assign an extruder to each color. Or grab the STL zip and import all files together, aligned at the origin.`
                          : `The 3MF bundles all ${exportParts.length} color parts with their filament colors: open it in Bambu Studio / PrusaSlicer, import as one object with multiple parts, and assign an extruder to each color. Or grab the STL zip and import all files together, aligned at the origin.`}
                  </p>
                  {processed.mode === "mosaic" && processed.mosaic?.hasBase && (
                    <p className="mb-4 max-w-2xl rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs leading-relaxed text-emerald-300/90">
                      Slice at {processed.layerHeight}&nbsp;mm layer height —
                      the color skin starts at z ={" "}
                      {processed.mosaic.baseTopMm.toFixed(1)}&nbsp;mm (layer{" "}
                      {processed.bands[0]?.layer0}).
                    </p>
                  )}
                  {processed.mode === "layered" && swapBands.length > 0 && (
                    <p className="mb-4 max-w-2xl rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs leading-relaxed text-emerald-300/90">
                      Slice at {processed.layerHeight}&nbsp;mm layer height
                      and swap filaments at z ={" "}
                      {swapBands.map((b) => b.z0.toFixed(1)).join(", ")}
                      &nbsp;mm (layers{" "}
                      {swapBands.map((b) => b.layer0).join(", ")}).
                    </p>
                  )}
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={download3MF}
                      disabled={busy !== null || processing}
                      title={processing ? "Updating the model with your new settings…" : undefined}
                      className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === "3mf"
                        ? "Building 3MF…"
                        : processing
                          ? "Updating model…"
                          : mode === "lithophane"
                            ? "Download 3MF"
                            : mode === "mosaic"
                              ? processed?.mosaic?.hasBase
                                ? `Download 3MF (base + ${Math.max(0, exportParts.length - 1)} color skins)`
                                : `Download 3MF (${exportParts.length} color parts)`
                              : `Download 3MF (${exportParts.length} color parts)`}
                    </button>
                    <button
                      type="button"
                      onClick={downloadSTLs}
                      disabled={busy !== null || processing}
                      title={processing ? "Updating the model with your new settings…" : undefined}
                      className="rounded-lg border border-zinc-700 bg-zinc-800/60 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === "stl"
                        ? "Building STL…"
                        : processing
                          ? "Updating model…"
                          : mode === "lithophane"
                            ? "Download STL"
                            : `Download STL zip (${exportParts.length} files)`}
                    </button>
                    <button
                      type="button"
                      onClick={copyToFrame}
                      title="Open the Frame → 3D tool pre-filled with this plate's shape, size and curvature"
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
                    >
                      Copy settings to Frame → 3D
                    </button>
                    <button
                      type="button"
                      onClick={copyToBox}
                      title="Open the Box → 3D tool pre-filled with this plate's shape and size, so it becomes the box lid"
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
                    >
                      Copy settings to Box → 3D
                    </button>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-zinc-400">
                    Bambu Studio: on import, confirm the color-mapping dialog
                    (standard 3MF color import) to assign each part its
                    filament — parts also carry extruder metadata so the
                    mapping is pre-set. Meshes are manifold; no repair
                    prompts.
                  </p>
                </div>
              </>
            )}
          </section>
        </div>

        <footer className="mt-10 text-center text-xs text-zinc-400">
          Runs entirely in your browser — your images never leave your device.
        </footer>
      </div>
    </main>
  );
}
