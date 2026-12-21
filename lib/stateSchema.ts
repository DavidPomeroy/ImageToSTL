// Runtime validation for tool settings that come from outside the app:
// share links (`?param=<base64 JSON>`) and localStorage. The UI sliders clamp
// their own values, but a hand-crafted link or an edited storage entry can put
// anything into the settings object, and the geometry builders assume sane
// numbers/enums. Every tool describes its settings as a `Schema` (one `Field`
// per key) and passes it to `normalizeSettings`, which coerces every field
// against the defaults — unknown keys are dropped, missing/invalid fields fall
// back to the default, numbers are clamped to the slider range.
//
// Pure and framework-free so it can be unit tested in Node.

import type { RGB } from "./quantize";

/** Coerce one untrusted value, falling back to the default when it is invalid. */
export type Field<T> = (value: unknown, fallback: T) => T;

/** Normalizer passed to `useStoredState` (see lib/toolSettings.ts). */
export type StateNormalizer<T> = (raw: unknown, fallback: T) => T;

/** One field per key of T — the mapped type requires a complete schema. */
export type Schema<T> = { [K in keyof T]-?: Field<T[K]> };

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

/** Finite number from a number or a numeric string, else NaN. */
function toFinite(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

/** A finite number clamped to [lo, hi]. */
export function num(lo: number, hi: number): Field<number> {
  return (value, fallback) => {
    const n = toFinite(value);
    return Number.isNaN(n) ? fallback : clamp(n, lo, hi);
  };
}

/** A whole number clamped to [lo, hi]. */
export function int(lo: number, hi: number): Field<number> {
  return (value, fallback) => {
    const n = toFinite(value);
    return Number.isNaN(n) ? Math.round(fallback) : clamp(Math.round(n), lo, hi);
  };
}

export const bool: Field<boolean> = (value, fallback) =>
  typeof value === "boolean" ? value : fallback;

/** A string truncated to `maxLength` characters. */
export function str(maxLength: number): Field<string> {
  return (value, fallback) =>
    typeof value === "string" ? value.slice(0, maxLength) : fallback;
}

/** A string (truncated to `maxLength`) or null. */
export function nullableStr(maxLength: number): Field<string | null> {
  return (value, fallback) =>
    value === null
      ? null
      : typeof value === "string"
        ? value.slice(0, maxLength)
        : fallback;
}

/** One of a fixed set of string values. */
export function oneOf<T extends string>(values: readonly T[]): Field<T> {
  return (value, fallback) =>
    typeof value === "string" && (values as readonly string[]).includes(value)
      ? (value as T)
      : fallback;
}

/** An array of allowed string values: invalid/duplicate entries dropped, capped. */
export function oneOfList<T extends string>(
  values: readonly T[],
  maxLength: number
): Field<T[]> {
  return (value, fallback) => {
    if (!Array.isArray(value)) return fallback.slice();
    const out: T[] = [];
    for (const item of value) {
      if (typeof item !== "string") continue;
      if (!(values as readonly string[]).includes(item)) continue;
      if (out.includes(item as T)) continue;
      out.push(item as T);
      if (out.length >= maxLength) break;
    }
    return out;
  };
}

/** A boolean array: non-booleans fall back per index, length capped. */
export function boolList(maxLength: number): Field<boolean[]> {
  return (value, fallback) => {
    if (!Array.isArray(value)) return fallback.slice();
    return value
      .slice(0, maxLength)
      .map((item, i) => (typeof item === "boolean" ? item : fallback[i] === true));
  };
}

/** Parse `[r, g, b]` (0–255, clamped/rounded) or null. */
function readRgb(value: unknown): RGB | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const r = toFinite(value[0]);
  const g = toFinite(value[1]);
  const b = toFinite(value[2]);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return [
    Math.round(clamp(r, 0, 255)),
    Math.round(clamp(g, 0, 255)),
    Math.round(clamp(b, 0, 255)),
  ];
}

const copyRgb = (c: RGB): RGB => [c[0], c[1], c[2]];

/** An RGB triple (0–255). Always returns a fresh array. */
export function rgb(): Field<RGB> {
  return (value, fallback) => readRgb(value) ?? copyRgb(fallback);
}

/** A list of RGB triples; invalid entries are dropped; at least one is kept. */
export function rgbList(maxLength: number): Field<RGB[]> {
  return (value, fallback) => {
    if (Array.isArray(value)) {
      const out: RGB[] = [];
      for (const item of value) {
        const c = readRgb(item);
        if (c) out.push(c);
        if (out.length >= maxLength) break;
      }
      if (out.length > 0) return out;
    }
    return fallback.map(copyRgb);
  };
}

/**
 * A field with custom parsing: `parse` returns the coerced value, or
 * null/undefined when the input is unacceptable (the default is used then).
 */
export function custom<T>(parse: (value: unknown) => T | null | undefined): Field<T> {
  return (value, fallback) => {
    const parsed = parse(value);
    return parsed === null || parsed === undefined ? fallback : parsed;
  };
}

/**
 * Coerce an untrusted settings object against a schema. Non-object input
 * (null, arrays, primitives) yields the defaults for every field; unknown keys
 * are dropped; array values in the result are always fresh copies.
 */
export function normalizeSettings<T extends object>(
  raw: unknown,
  defaults: T,
  schema: Schema<T>
): T {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const out = {} as T;
  for (const key of Object.keys(schema) as (keyof T & string)[]) {
    out[key] = schema[key](src[key], defaults[key]);
  }
  return out;
}
