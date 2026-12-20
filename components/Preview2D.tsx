"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY, rgbToHex, type RGB } from "@/lib/quantize";
import { shapeOutlinePoints, type ShapeType } from "@/lib/shapes";

const ZOOM_LEVELS = [1, 1.5, 2, 3, 4, 6, 8] as const;

export interface ShapeOverlay {
  type: ShapeType;
  /** center in image pixels */
  cx: number;
  cy: number;
  /** shape radius in image pixels */
  radiusPx: number;
  /** border width in image pixels (visualised as a thick outline) */
  borderPx: number;
  /** pixel-space crop rect for type === "custom" (origin = top-left) */
  cropRect?: { x0: number; y0: number; x1: number; y1: number };
}

export default function Preview2D({
  grid,
  gw,
  gh,
  palette,
  heights,
  hMin,
  hMax,
  cmykPreview,
  shapeOverlay,
  /** Mosaic border: pixel mask painted on top in the border (base) color. */
  borderMask,
  borderColor,
  onShapeMove,
}: {
  grid: Uint8Array;
  gw: number;
  gh: number;
  palette: RGB[];
  /** Lithophane mode: per-pixel thickness in mm, rendered as a backlit-style grayscale. */
  heights?: Float32Array;
  hMin?: number;
  hMax?: number;
  /** CMYK lithophane: simulated backlit RGBA, drawn directly. */
  cmykPreview?: Uint8ClampedArray;
  /** Outline + crosshair overlay for the selected shape. */
  shapeOverlay?: ShapeOverlay | null;
  borderMask?: Uint8Array;
  borderColor?: RGB;
  /** Click/drag on the preview moves the shape center (normalized 0..1). */
  onShapeMove?: (cx: number, cy: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  /** Zoom index into ZOOM_LEVELS (1× … 8×) and the hovered-pixel readout. */
  const [zoomIdx, setZoomIdx] = useState(0);
  const [hover, setHover] = useState<{ text: string } | null>(null);
  const zoom = ZOOM_LEVELS[zoomIdx];
  const prevZoom = useRef(zoom);

  const stepZoom = useCallback((delta: number) => {
    setZoomIdx((i) =>
      Math.min(ZOOM_LEVELS.length - 1, Math.max(0, i + delta))
    );
  }, []);

  // Ctrl/Cmd + wheel zooms (plain wheel keeps scrolling the page).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [stepZoom]);

  // Keep the centre of the view steady when the zoom level changes.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && prevZoom.current !== zoom) {
      const ratio = zoom / prevZoom.current;
      el.scrollLeft =
        (el.scrollLeft + el.clientWidth / 2) * ratio - el.clientWidth / 2;
      el.scrollTop =
        (el.scrollTop + el.clientHeight / 2) * ratio - el.clientHeight / 2;
    }
    prevZoom.current = zoom;
  }, [zoom]);

  // A new grid (resolution / image) starts fitted again.
  useEffect(() => {
    setZoomIdx(0);
  }, [gw, gh]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = gw;
    canvas.height = gh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(gw, gh);

    if (cmykPreview) {
      img.data.set(cmykPreview);
    } else if (heights) {
      // approximate backlit appearance: thinner areas glow brighter
      const lo = hMin ?? 0;
      const range = Math.max(1e-6, (hMax ?? 1) - lo);
      for (let i = 0; i < heights.length; i++) {
        const h = heights[i];
        if (h <= 0) continue; // empty -> stays transparent
        const v = Math.round(255 * (1 - (h - lo) / range));
        const o = i * 4;
        img.data[o] = v;
        img.data[o + 1] = v;
        img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    } else {
      for (let i = 0; i < grid.length; i++) {
        const g = grid[i];
        if (g === EMPTY) continue; // stays transparent -> empty space
        const c = palette[g];
        if (!c) continue;
        const o = i * 4;
        img.data[o] = c[0];
        img.data[o + 1] = c[1];
        img.data[o + 2] = c[2];
        img.data[o + 3] = 255;
      }
      // Mosaic border ring prints in the base color — repaint those pixels.
      if (borderMask && borderColor) {
        for (let i = 0; i < grid.length; i++) {
          if (!borderMask[i] || grid[i] === EMPTY) continue;
          const o = i * 4;
          img.data[o] = borderColor[0];
          img.data[o + 1] = borderColor[1];
          img.data[o + 2] = borderColor[2];
          img.data[o + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // shape outline + center crosshair
    if (shapeOverlay) {
      const { type, cx, cy, radiusPx, borderPx, cropRect } = shapeOverlay;
      if (type === "custom") {
        if (cropRect) {
          ctx.strokeStyle = "rgba(52, 211, 153, 0.9)";
          ctx.lineWidth = Math.max(1, borderPx > 0 ? Math.max(1, borderPx * 2) : 1);
          ctx.strokeRect(
            cropRect.x0,
            cropRect.y0,
            cropRect.x1 - cropRect.x0,
            cropRect.y1 - cropRect.y0
          );
          // center crosshair
          ctx.strokeStyle = "rgba(52, 211, 153, 0.7)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx - (cropRect.x1 - cropRect.x0) * 0.04, cy);
          ctx.lineTo(cx + (cropRect.x1 - cropRect.x0) * 0.04, cy);
          ctx.moveTo(cx, cy - (cropRect.y1 - cropRect.y0) * 0.04);
          ctx.lineTo(cx, cy + (cropRect.y1 - cropRect.y0) * 0.04);
          ctx.stroke();
        }
      } else if (type !== "rectangle") {
        const pts = shapeOutlinePoints(type);
        ctx.strokeStyle = "rgba(52, 211, 153, 0.9)";
        ctx.lineWidth = Math.max(1, borderPx > 0 ? Math.max(1, borderPx * 2) : 1);
        ctx.beginPath();
        for (let k = 0; k < pts.length; k++) {
          const [ux, uy] = pts[k];
          const px = cx + ux * radiusPx;
          const py = cy - uy * radiusPx; // image y grows downward
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        // center crosshair
        ctx.strokeStyle = "rgba(52, 211, 153, 0.7)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - radiusPx * 0.08, cy);
        ctx.lineTo(cx + radiusPx * 0.08, cy);
        ctx.moveTo(cx, cy - radiusPx * 0.08);
        ctx.lineTo(cx, cy + radiusPx * 0.08);
        ctx.stroke();
      }
    }
  }, [
    grid,
    gw,
    gh,
    palette,
    heights,
    hMin,
    hMax,
    cmykPreview,
    shapeOverlay,
    borderMask,
    borderColor,
  ]);

  /** Describe the pixel under the pointer for the hover readout. */
  const hoverAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.min(
      gw - 1,
      Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * gw))
    );
    const py = Math.min(
      gh - 1,
      Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * gh))
    );
    const i = py * gw + px;
    let value = "empty";
    if (cmykPreview) {
      const o = i * 4;
      value = rgbToHex([cmykPreview[o], cmykPreview[o + 1], cmykPreview[o + 2]]);
    } else if (heights) {
      const h = heights[i];
      value = h > 0 ? `${h.toFixed(2)} mm` : "empty";
    } else {
      const g = grid[i];
      if (g !== EMPTY && palette[g]) value = rgbToHex(palette[g]);
    }
    setHover({ text: `x ${px} · y ${py} · ${value}` });
  };

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas || !onShapeMove) return;
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) / rect.width;
    const cy = (e.clientY - rect.top) / rect.height;
    onShapeMove(
      Math.max(0, Math.min(1, cx)),
      Math.max(0, Math.min(1, cy))
    );
  };

  return (
    <div className="relative">
      <div
        ref={scrollRef}
        tabIndex={0}
        aria-label="2D preview — zoom with Ctrl or Cmd + scroll, or the zoom buttons"
        className="max-h-[520px] overflow-auto rounded-lg border border-zinc-800 [background:repeating-conic-gradient(#27272a_0%_25%,#18181b_0%_50%)] [background-size:16px_16px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
      >
        <canvas
          ref={ref}
          style={{ width: `${zoom * 100}%` }}
          onPointerDown={(e) => {
            hoverAt(e);
            if (!onShapeMove) return;
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => {
            hoverAt(e);
            if (!dragging.current) return;
            pick(e);
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
          onPointerLeave={() => setHover(null)}
          className={`block w-full [image-rendering:pixelated] ${
            onShapeMove ? "cursor-crosshair" : ""
          }`}
        />
      </div>
      <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-0.5 rounded-lg border border-zinc-700/70 bg-zinc-900/90 p-0.5 text-xs text-zinc-300 shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={() => stepZoom(-1)}
          disabled={zoomIdx === 0}
          aria-label="Zoom out"
          title="Zoom out"
          className="pointer-events-auto rounded px-1.5 py-0.5 leading-none transition-colors hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 disabled:opacity-40"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => setZoomIdx(0)}
          aria-label="Reset zoom to 100%"
          title="Reset zoom"
          className="pointer-events-auto rounded px-1.5 py-0.5 tabular-nums leading-none transition-colors hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
        >
          {zoom}×
        </button>
        <button
          type="button"
          onClick={() => stepZoom(1)}
          disabled={zoomIdx === ZOOM_LEVELS.length - 1}
          aria-label="Zoom in"
          title="Zoom in"
          className="pointer-events-auto rounded px-1.5 py-0.5 leading-none transition-colors hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 disabled:opacity-40"
        >
          +
        </button>
      </div>
      {hover && (
        <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-zinc-900/90 px-2 py-0.5 text-[11px] tabular-nums text-zinc-200 shadow backdrop-blur">
          {hover.text}
        </span>
      )}
    </div>
  );
}
