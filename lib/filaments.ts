// A small reference library of common FDM filament colours, used to snap a
// detected image palette to colours you can actually load. The hex values are
// approximate on-screen matches for widely sold PLA/PETG spools — real filament
// varies by brand, batch and lighting, so treat the names as a guide and click
// a swatch to enter the exact colour by hand if you know it.

import { hexToRgb, type RGB } from "./quantize";

export interface Filament {
  name: string;
  hex: string;
}

export const FILAMENTS: Filament[] = [
  { name: "Black", hex: "#101010" },
  { name: "Charcoal", hex: "#33373b" },
  { name: "Dark grey", hex: "#55595e" },
  { name: "Grey", hex: "#80868c" },
  { name: "Light grey", hex: "#b8bcc0" },
  { name: "Silver", hex: "#c9ccd0" },
  { name: "White", hex: "#f5f5f5" },
  { name: "Ivory", hex: "#efe6d5" },
  { name: "Beige", hex: "#d8c3a5" },
  { name: "Tan", hex: "#c19a6b" },
  { name: "Brown", hex: "#6f4a2f" },
  { name: "Chocolate", hex: "#41291a" },
  { name: "Copper", hex: "#b87333" },
  { name: "Coral", hex: "#ff6f61" },
  { name: "Red", hex: "#c8202f" },
  { name: "Crimson", hex: "#7a1f2b" },
  { name: "Orange", hex: "#e8611c" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Yellow", hex: "#f2d21b" },
  { name: "Gold", hex: "#c9a227" },
  { name: "Olive", hex: "#6b7a2f" },
  { name: "Lime", hex: "#9acd32" },
  { name: "Light green", hex: "#7cc242" },
  { name: "Green", hex: "#1f8a4c" },
  { name: "Dark green", hex: "#14532d" },
  { name: "Teal", hex: "#0f8b8d" },
  { name: "Cyan", hex: "#00a8e1" },
  { name: "Sky blue", hex: "#64b5f6" },
  { name: "Blue", hex: "#1e6fd9" },
  { name: "Navy", hex: "#1b2a4a" },
  { name: "Indigo", hex: "#4338ca" },
  { name: "Lilac", hex: "#b497d6" },
  { name: "Purple", hex: "#6d3fa0" },
  { name: "Magenta", hex: "#c026d3" },
  { name: "Pink", hex: "#f2a7c3" },
];

/**
 * Perceptual-ish colour distance ("redmean" weighted RGB distance): much
 * better than plain Euclidean RGB at telling dark/light and hue apart, while
 * staying cheap and dependency-free. Returns squared-ish units (monotonic).
 */
export function colourDistance(a: RGB, b: RGB): number {
  const rMean = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db
  );
}

export interface FilamentMatch {
  filament: Filament;
  /** The filament colour as RGB (for `onChange`). */
  color: RGB;
  distance: number;
}

/** The library filament closest to `rgb`. */
export function nearestFilament(rgb: RGB): FilamentMatch {
  let best = FILAMENTS[0];
  let bestDistance = Infinity;
  for (const filament of FILAMENTS) {
    const d = colourDistance(rgb, hexToRgb(filament.hex));
    if (d < bestDistance) {
      bestDistance = d;
      best = filament;
    }
  }
  return { filament: best, color: hexToRgb(best.hex), distance: bestDistance };
}
