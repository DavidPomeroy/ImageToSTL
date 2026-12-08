// Printer / material profile shared by every tool.
//
// The app used to hardcode a 0.4 mm nozzle and PLA in the 3MF metadata and in
// the pixel-size warning. A profile makes those values real: bed size, nozzle,
// layer height, material density and filament slots all flow into the print
// checks and the export metadata.

export type MaterialId =
  | "pla"
  | "petg"
  | "abs"
  | "asa"
  | "tpu"
  | "nylon"
  | "pc";

export interface Material {
  id: MaterialId;
  label: string;
  /** g/cm³ — used for the material estimate. */
  density: number;
  /** Short slicer-facing name (3MF `filament_type`). */
  type: string;
}

export const MATERIALS: Material[] = [
  { id: "pla", label: "PLA", density: 1.24, type: "PLA" },
  { id: "petg", label: "PETG", density: 1.27, type: "PETG" },
  { id: "abs", label: "ABS", density: 1.04, type: "ABS" },
  { id: "asa", label: "ASA", density: 1.07, type: "ASA" },
  { id: "tpu", label: "TPU", density: 1.21, type: "TPU" },
  { id: "nylon", label: "Nylon", density: 1.14, type: "PA" },
  { id: "pc", label: "Polycarbonate", density: 1.2, type: "PC" },
];

export function materialById(id: string): Material {
  return MATERIALS.find((m) => m.id === id) ?? MATERIALS[0];
}

export interface PrintProfile {
  id: string;
  name: string;
  bedXmm: number;
  bedYmm: number;
  bedZmm: number;
  nozzleMm: number;
  layerHeightMm: number;
  material: MaterialId;
  /** Loaded filament slots (AMS/MMU/toolchanger). 1 = single extruder. */
  filamentSlots: number;
  /** Default fit clearance for mating parts (mm). */
  clearanceMm: number;
  /** Filament flushed per colour change (mm³) — used by the purge estimate. */
  flushMm3: number;
}

const base = {
  bedXmm: 220,
  bedYmm: 220,
  bedZmm: 250,
  nozzleMm: 0.4,
  layerHeightMm: 0.2,
  material: "pla" as MaterialId,
  filamentSlots: 1,
  clearanceMm: 0.3,
  flushMm3: 180,
};

export const PRINTER_PRESETS: PrintProfile[] = [
  { ...base, id: "generic-220", name: "Generic 220 × 220 × 250" },
  {
    ...base,
    id: "bambu-x1c",
    name: "Bambu Lab X1 Carbon",
    bedXmm: 256,
    bedYmm: 256,
    bedZmm: 256,
    filamentSlots: 4,
    clearanceMm: 0.25,
    flushMm3: 180,
  },
  {
    ...base,
    id: "bambu-p1s",
    name: "Bambu Lab P1S",
    bedXmm: 256,
    bedYmm: 256,
    bedZmm: 256,
    filamentSlots: 4,
    clearanceMm: 0.25,
    flushMm3: 180,
  },
  {
    ...base,
    id: "bambu-a1",
    name: "Bambu Lab A1",
    bedXmm: 256,
    bedYmm: 256,
    bedZmm: 256,
    filamentSlots: 4,
    clearanceMm: 0.25,
    flushMm3: 180,
  },
  {
    ...base,
    id: "prusa-mk4",
    name: "Prusa MK4 / MK3S+",
    bedXmm: 250,
    bedYmm: 210,
    bedZmm: 220,
    filamentSlots: 1,
    clearanceMm: 0.3,
    flushMm3: 120,
  },
  {
    ...base,
    id: "prusa-xl",
    name: "Prusa XL (5-tool)",
    bedXmm: 360,
    bedYmm: 360,
    bedZmm: 360,
    filamentSlots: 5,
    clearanceMm: 0.3,
    flushMm3: 120,
  },
  {
    ...base,
    id: "ender-3",
    name: "Creality Ender 3",
    bedXmm: 220,
    bedYmm: 220,
    bedZmm: 250,
    filamentSlots: 1,
    clearanceMm: 0.35,
    flushMm3: 0,
  },
  {
    ...base,
    id: "voron-350",
    name: "Voron 2.4 (350 mm)",
    bedXmm: 350,
    bedYmm: 350,
    bedZmm: 330,
    filamentSlots: 1,
    clearanceMm: 0.3,
    flushMm3: 0,
  },
];

export const DEFAULT_PROFILE: PrintProfile = PRINTER_PRESETS[0];
export const PROFILE_STORAGE_KEY = "i2stl.profile";

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;

/** Coerce a numeric field, falling back to the default when absent/invalid. */
const num = (
  v: unknown,
  fallback: number,
  lo: number,
  hi: number
): number => {
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
};

/**
 * Coerce a stored/unknown value into a valid profile. Unknown ids fall back to
 * the generic preset; every numeric field is clamped to a printable range.
 * Missing fields keep the default rather than collapsing to the minimum, so a
 * partial/older stored profile cannot silently become a 50 mm bed.
 */
export function normalizeProfile(raw: unknown): PrintProfile {
  const src = (raw ?? {}) as Partial<PrintProfile>;
  const material = MATERIALS.some((m) => m.id === src.material)
    ? (src.material as MaterialId)
    : DEFAULT_PROFILE.material;
  return {
    id: typeof src.id === "string" && src.id ? src.id : DEFAULT_PROFILE.id,
    name: typeof src.name === "string" && src.name ? src.name : DEFAULT_PROFILE.name,
    bedXmm: num(src.bedXmm, DEFAULT_PROFILE.bedXmm, 50, 1000),
    bedYmm: num(src.bedYmm, DEFAULT_PROFILE.bedYmm, 50, 1000),
    bedZmm: num(src.bedZmm, DEFAULT_PROFILE.bedZmm, 50, 1000),
    nozzleMm: num(src.nozzleMm, DEFAULT_PROFILE.nozzleMm, 0.1, 2),
    layerHeightMm: num(
      src.layerHeightMm,
      DEFAULT_PROFILE.layerHeightMm,
      0.04,
      1
    ),
    material,
    filamentSlots: Math.round(
      num(src.filamentSlots, DEFAULT_PROFILE.filamentSlots, 1, 16)
    ),
    clearanceMm: num(src.clearanceMm, DEFAULT_PROFILE.clearanceMm, 0, 1.5),
    flushMm3: num(src.flushMm3, DEFAULT_PROFILE.flushMm3, 0, 2000),
  };
}

export function loadProfile(): PrintProfile {
  if (typeof window === "undefined") return DEFAULT_PROFILE;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    return normalizeProfile(JSON.parse(raw));
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: PrintProfile): PrintProfile {
  const next = normalizeProfile(profile);
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* private mode / storage full — the in-memory profile still works */
  }
  return next;
}

/** Compact label for the nav bar, e.g. "Bambu X1C · 0.4 mm · PLA". */
export function profileSummary(p: PrintProfile): string {
  const material = materialById(p.material).label;
  return `${p.name} · ${p.nozzleMm.toFixed(2)} mm · ${material}`;
}
