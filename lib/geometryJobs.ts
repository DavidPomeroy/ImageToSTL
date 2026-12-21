// Geometry jobs for the Web Worker pipeline (workers/geometry.worker.ts).
//
// The pure, CPU-heavy builders run inside a worker so settings changes and
// exports never block the UI; the same `runGeometryJob` also runs on the main
// thread when workers are unavailable (SSR, blocked worker script) — see
// lib/geometryRunner.ts. Jobs carry plain serialisable data only.
//
// The canvas-dependent tools (Text, Badge, Label, Coaster) rasterise glyphs and
// shape masks with a 2D canvas and document fonts, which a worker does not
// share, so those builders stay on the main thread.

import {
  processImageData,
  type CmykOptions,
  type PrintMode,
  type ProcessedImage,
} from "./pipeline";
import { buildBox, type BoxInput, type BoxResult } from "./box";
import { buildDrawers, type DrawersInput, type DrawersResult } from "./drawers";
import { buildFrame, type FrameInput, type FrameResult } from "./frame";
import {
  buildTerrainFromHeights,
  makeGroundSampler,
  type TerrainOpts,
  type TerrainResult,
} from "./terrain";
import {
  buildBuildingParts,
  type BuildingContext,
  type BuildingFootprint,
  type BuildingPart,
} from "./buildings";
import type { RGB } from "./quantize";
import type { ShapeParams } from "./shapes";

/** Build-progress callback: a fraction in 0..1. */
export type ProgressFn = (fraction: number) => void;

/** Flat triangle soup for one part (name + filament colour + positions). */
export interface JobPart {
  name: string;
  color: RGB;
  positions: number[];
}

// ---- Image → 3D ------------------------------------------------------------

export interface ImageJobArgs {
  /** Downscaled pixels; only `data`, `width` and `height` are read. */
  imageData: { data: Uint8ClampedArray; width: number; height: number };
  palette: RGB[];
  widthMm: number;
  depthMm: number;
  mode: PrintMode;
  layerHeight: number;
  minThickness: number;
  cmyk?: CmykOptions;
  smooth: boolean;
  shapeOpts?: { shape?: ShapeParams; borderMm?: number };
  curveDeg: number;
  mosaicOpts?: { topMm?: number; baseColor?: RGB };
}

export interface ImageJobResult {
  processed: ProcessedImage;
  /** `meshPartPositions(processed)` — shares the processed position arrays. */
  parts: JobPart[];
}

// ---- Terrain ---------------------------------------------------------------

export interface TerrainJobArgs {
  /** Normalised elevation grid (0..1), row-major. */
  norm: Float32Array;
  gw: number;
  gh: number;
  opts: TerrainOpts;
  /**
   * Optional OSM building extrusion. The ground sampler is rebuilt inside the
   * job (it is a function, so the completed context cannot be transferred).
   */
  buildings?: {
    footprints: BuildingFootprint[];
    /** Everything in BuildingContext except the derived `groundZ` sampler. */
    context: Omit<BuildingContext, "groundZ">;
    color: RGB;
  };
}

export interface TerrainJobResult {
  terrain: TerrainResult;
  buildings: BuildingPart[];
}

// ---- Job union -------------------------------------------------------------

export type GeometryJob =
  | { kind: "image"; args: ImageJobArgs }
  | { kind: "terrain"; args: TerrainJobArgs }
  | { kind: "frame"; args: FrameInput }
  | { kind: "box"; args: BoxInput }
  | { kind: "drawers"; args: DrawersInput };

/**
 * Job results are structured-cloned back from the worker, so each builder's
 * `heightAt` closure is dropped: those sampled-height helpers stay available
 * to direct (main-thread) callers and the core tests, but the UI never uses
 * them and functions cannot be cloned.
 */
export type FrameJobResult = Omit<FrameResult, "heightAt">;
export type BoxJobResult = Omit<BoxResult, "heightAt">;
export type DrawersJobResult = Omit<DrawersResult, "heightAt">;

export interface GeometryJobMap {
  image: ImageJobResult;
  terrain: TerrainJobResult;
  frame: FrameJobResult;
  box: BoxJobResult;
  drawers: DrawersJobResult;
}

export type GeometryJobKind = keyof GeometryJobMap;

/** Extract the job variant for a given kind. */
export type JobOf<K extends GeometryJobKind> = Extract<
  GeometryJob,
  { kind: K }
>;

/** Drop the non-cloneable `heightAt` closure from a builder result. */
function withoutHeightSampler<T extends object>(result: T): Omit<T, "heightAt"> {
  const copy = { ...result } as T & { heightAt?: unknown };
  delete copy.heightAt;
  return copy as Omit<T, "heightAt">;
}

/** Build the requested model, reporting build progress through `onProgress`. */
export function runGeometryJob<K extends GeometryJobKind>(
  job: JobOf<K>,
  onProgress?: ProgressFn
): GeometryJobMap[K] {
  const report = (f: number) => onProgress?.(Math.max(0, Math.min(1, f)));
  report(0.02);
  let result: GeometryJobMap[K];
  switch (job.kind) {
    case "image": {
      const a = (job as JobOf<"image">).args;
      const processed = processImageData(
        a.imageData as unknown as ImageData,
        a.palette,
        a.widthMm,
        a.depthMm,
        a.mode,
        a.layerHeight,
        a.minThickness,
        a.cmyk,
        a.smooth,
        a.shapeOpts,
        a.curveDeg,
        a.mosaicOpts,
        // The pipeline reports 0.05..0.90; map it into the job's 0.05..0.93.
        (f) => report(0.05 + f * 0.88)
      );
      const parts = processed.meshes.map((m) => ({
        name: m.name,
        color: m.color,
        positions: m.positions,
      }));
      result = { processed, parts } as GeometryJobMap[K];
      break;
    }
    case "terrain": {
      const a = (job as JobOf<"terrain">).args;
      const terrain = buildTerrainFromHeights(
        a.norm,
        a.gw,
        a.gh,
        a.opts,
        (f) => report(0.03 + f * 0.72)
      );
      let buildings: BuildingPart[] = [];
      if (a.buildings && a.buildings.footprints.length > 0) {
        const b = a.buildings;
        const groundZ = makeGroundSampler(
          a.norm,
          a.gw,
          a.gh,
          a.opts.widthMm / a.gw,
          a.opts
        );
        buildings = buildBuildingParts(
          b.footprints,
          { ...b.context, groundZ },
          b.color
        );
      }
      result = { terrain, buildings } as GeometryJobMap[K];
      break;
    }
    case "frame": {
      report(0.1);
      result = withoutHeightSampler(
        buildFrame((job as JobOf<"frame">).args)
      ) as GeometryJobMap[K];
      break;
    }
    case "box": {
      report(0.1);
      result = withoutHeightSampler(
        buildBox((job as JobOf<"box">).args)
      ) as GeometryJobMap[K];
      break;
    }
    case "drawers": {
      result = withoutHeightSampler(
        buildDrawers((job as JobOf<"drawers">).args, (f) =>
          report(0.03 + f * 0.9)
        )
      ) as GeometryJobMap[K];
      break;
    }
    default: {
      // Every GeometryJob kind is handled above; this guards against a job
      // posted from a stale worker bundle with a newer kind.
      const kind = (job as { kind?: string }).kind;
      throw new Error(`Unknown geometry job: ${String(kind)}`);
    }
  }
  report(1);
  return result;
}

