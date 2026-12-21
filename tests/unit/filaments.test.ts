import { describe, expect, it } from "vitest";
import {
  colourDistance,
  FILAMENTS,
  nearestFilament,
} from "@/lib/filaments";
import { hexToRgb } from "@/lib/quantize";

describe("filament colour library", () => {
  it("every library colour matches itself with distance 0", () => {
    for (const f of FILAMENTS) {
      const match = nearestFilament(hexToRgb(f.hex));
      expect(match.filament.name).toBe(f.name);
      expect(match.distance).toBeCloseTo(0, 6);
    }
  });

  it("snaps near-black to Black and near-white to White", () => {
    expect(nearestFilament([8, 8, 8]).filament.name).toBe("Black");
    expect(nearestFilament([250, 249, 248]).filament.name).toBe("White");
  });

  it("keeps hues apart (saturated red, blue and yellow)", () => {
    expect(nearestFilament([200, 20, 30]).filament.name).toBe("Red");
    expect(nearestFilament([20, 90, 220]).filament.name).toBe("Blue");
    expect(nearestFilament([240, 215, 30]).filament.name).toBe("Yellow");
  });

  it("returns a usable RGB colour from the matched filament", () => {
    const match = nearestFilament([100, 100, 100]);
    expect(match.color).toHaveLength(3);
    expect(match.color.every((v) => v >= 0 && v <= 255)).toBe(true);
    expect(match.color).toEqual(hexToRgb(match.filament.hex));
  });

  it("distance is symmetric and zero only for identical colours", () => {
    const a: [number, number, number] = [10, 200, 50];
    const b: [number, number, number] = [200, 10, 220];
    expect(colourDistance(a, b)).toBeCloseTo(colourDistance(b, a), 6);
    expect(colourDistance(a, a)).toBe(0);
    expect(colourDistance(a, b)).toBeGreaterThan(0);
  });
});
