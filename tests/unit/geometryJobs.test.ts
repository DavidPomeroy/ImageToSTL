import { describe, expect, it } from "vitest";
import { runGeometryJob } from "@/lib/geometryJobs";
import { DEFAULT_BOX_CFG, DEFAULT_DRAWERS_CFG, DEFAULT_FRAME_CFG } from "@/lib/toolSettings";

function tinyImage(width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = (i * 40) % 256;
    data[i * 4 + 1] = (i * 90) % 256;
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = 255;
  }
  return { data, width, height, colorSpace: "srgb" } as ImageData;
}

const PALETTE: [number, number, number][] = [
  [255, 0, 0],
  [0, 0, 255],
];

describe("runGeometryJob", () => {
  it("builds an image job, reports monotonic progress ending at 1", () => {
    const progress: number[] = [];
    const img = tinyImage(8, 8);
    const result = runGeometryJob(
      {
        kind: "image",
        args: {
          imageData: { data: img.data, width: img.width, height: img.height },
          palette: PALETTE,
          widthMm: 50,
          depthMm: 3,
          mode: "mosaic",
          layerHeight: 0.2,
          minThickness: 0.8,
          smooth: false,
          curveDeg: 0,
          mosaicOpts: { topMm: 0.8, baseColor: [24, 24, 27] },
        },
      },
      (f) => progress.push(f)
    );
    expect(result.processed.meshes.length).toBeGreaterThan(0);
    expect(result.parts).toHaveLength(result.processed.meshes.length);
    expect(result.parts[0].positions).toEqual(
      result.processed.meshes[0].positions
    );
    expect(progress[0]).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toBe(1);
    for (let i = 0; i < progress.length; i++) {
      expect(progress[i]).toBeGreaterThanOrEqual(0);
      expect(progress[i]).toBeLessThanOrEqual(1);
      if (i > 0) expect(progress[i]).toBeGreaterThanOrEqual(progress[i - 1]);
    }
  });

  it("builds a terrain job without buildings", () => {
    const gw = 4;
    const gh = 4;
    const norm = new Float32Array(gw * gh).fill(0.5);
    const result = runGeometryJob({
      kind: "terrain",
      args: {
        norm,
        gw,
        gh,
        opts: {
          widthMm: 40,
          reliefMm: 10,
          baseMm: 1.5,
          layerHeight: 0.2,
          seaLevelNorm: 0,
          color: [120, 150, 80],
          bands: 1,
          bandColors: [[120, 150, 80]],
          frame: null,
        },
      },
    });
    expect(result.terrain.parts.length).toBeGreaterThan(0);
    expect(result.buildings).toEqual([]);
  });

  it("rejects an unknown job kind", () => {
    expect(() =>
      runGeometryJob({ kind: "nope" } as unknown as Parameters<typeof runGeometryJob>[0])
    ).toThrow(/Unknown geometry job/);
  });

  // Worker results must survive structured cloning: the non-cloneable
  // `heightAt` closure every builder attaches is stripped by the job layer.
  it("frame, box and drawers results are structured-cloneable", () => {
    const frame = runGeometryJob({
      kind: "frame",
      args: { ...DEFAULT_FRAME_CFG, shapeCx: 0.5, shapeCy: 0.5, resolution: 120 },
    });
    const box = runGeometryJob({
      kind: "box",
      args: { ...DEFAULT_BOX_CFG, shapeCx: 0.5, shapeCy: 0.5, resolution: 120 },
    });
    const drawers = runGeometryJob({
      kind: "drawers",
      args: { ...DEFAULT_DRAWERS_CFG, resolution: 120, drawerCount: 2 },
    });
    for (const result of [frame, box, drawers]) {
      expect("heightAt" in result).toBe(false);
      expect(() => structuredClone(result)).not.toThrow();
    }
    expect(frame.parts.length).toBeGreaterThan(0);
    expect(box.parts.length).toBeGreaterThan(0);
    expect(drawers.parts.length).toBeGreaterThan(0);
  });
});
