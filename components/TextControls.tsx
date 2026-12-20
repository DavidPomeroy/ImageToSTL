"use client";

import type { RGB } from "@/lib/quantize";
import { useEffect, useState } from "react";
import Slider from "./Slider";
import { Swatch } from "./Inputs";

export interface TextFontOption {
  label: string;
  family: string;
  /** CSS custom property holding the next/font/local family (self-hosted fonts). */
  cssVar?: string;
}

export const TEXT_FONTS: TextFontOption[] = [
  { label: "Inter (clean sans)", family: "Inter, system-ui, sans-serif" },
  { label: "Arial Black (heavy)", family: "'Arial Black', Arial, sans-serif" },
  { label: "Georgia (serif)", family: "Georgia, 'Times New Roman', serif" },
  {
    label: "Pacifico (script)",
    family: "var(--font-pacifico), cursive",
    cssVar: "--font-pacifico",
  },
  {
    label: "Lobster (display script)",
    family: "var(--font-lobster), cursive",
    cssVar: "--font-lobster",
  },
  {
    label: "Anton (bold condensed)",
    family: "var(--font-anton), sans-serif",
    cssVar: "--font-anton",
  },
  {
    label: "Bebas Neue (tall caps)",
    family: "var(--font-bebas), sans-serif",
    cssVar: "--font-bebas",
  },
  { label: "Custom uploaded font", family: "__custom__" },
];

/**
 * Resolve the actual next/font family names behind one or more CSS variables.
 * Canvas 2D does not resolve `var()` inside `ctx.font`, so the geometry builders
 * must receive the real hashed family string, not the CSS variable reference.
 */
export function useResolvedFontFamilies(
  cssVars: (string | undefined)[]
): Record<string, string> {
  const key = [...new Set(cssVars.filter((v): v is string => !!v))]
    .sort()
    .join("|");
  const [families, setFamilies] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!key) {
      setFamilies({});
      return;
    }
    let live = true;
    const read = () => {
      if (!live) return;
      const next: Record<string, string> = {};
      for (const cssVar of key.split("|")) {
        const family = getComputedStyle(document.documentElement)
          .getPropertyValue(cssVar)
          .trim();
        if (family) next[cssVar] = family;
      }
      setFamilies(next);
    };
    // next/font injects the variable class during hydration; read once now and
    // again when the font set settles.
    read();
    if (document.fonts) void document.fonts.ready.then(read);
    return () => {
      live = false;
    };
  }, [key]);

  return families;
}

/** Resolve one CSS variable to its actual font-family string, or null. */
export function useResolvedFontFamily(cssVar?: string): string | null {
  const families = useResolvedFontFamilies(cssVar ? [cssVar] : []);
  return cssVar ? families[cssVar] ?? null : null;
}

/**
 * Wait until the self-hosted display fonts used by the current selection are
 * loaded. next/font/local exposes each family through a CSS variable; resolving
 * that variable gives the hashed family name to pass to `document.fonts.load`.
 * Returns true immediately for system fonts.
 */
export function useFontsReady(cssVars: (string | undefined)[]): boolean {
  const key = [...new Set(cssVars.filter((v): v is string => !!v))]
    .sort()
    .join("|");
  // Track which key the readiness belongs to, so switching to a new font never
  // reports the previous font's "ready" for one frame.
  const [state, setState] = useState<{ key: string; ready: boolean }>({
    key,
    ready: !key,
  });

  useEffect(() => {
    if (!key) {
      setState({ key, ready: true });
      return;
    }
    let live = true;
    setState({ key, ready: false });
    (async () => {
      try {
        await Promise.all(
          key.split("|").map(async (cssVar) => {
            const family = getComputedStyle(document.documentElement)
              .getPropertyValue(cssVar)
              .trim();
            if (family && document.fonts) {
              await Promise.race([
                document.fonts.load(`100px ${family}`),
                new Promise((r) => setTimeout(r, 3000)),
              ]);
            }
          })
        );
      } catch {
        /* fall through — the fallback stack still renders */
      }
      if (live) setState({ key, ready: true });
    })();
    return () => {
      live = false;
    };
  }, [key]);

  return !key || (state.key === key && state.ready);
}

// The slider and swatch live in shared components now (so Image → 3D uses the
// same implementation) and are re-exported here for the other tool controls.
export { default as Slider } from "./Slider";
export { Swatch } from "./Inputs";

export interface TextControlValues {
  fontIdx: number;
  customFamily: string | null;
  bold: boolean;
  italic: boolean;
  firstLetterScale: number;
  lineHeight: number;
  widthMm: number;
  outlineMm: number;
  insetMm: number;
  baseHeightMm: number;
  topHeightMm: number;
  bg: RGB;
  fg: RGB;
}

export default function TextControls({
  v,
  onChange,
  onUploadFont,
  fontLoading,
}: {
  v: TextControlValues;
  onChange: (patch: Partial<TextControlValues>) => void;
  onUploadFont: (file: File) => void;
  fontLoading: boolean;
}) {
  return (
    <div className="space-y-4">
      <div>
        <label className="mb-1 block text-sm text-zinc-300" htmlFor="text-font">
          Font
        </label>
        <select
          id="text-font"
          value={v.fontIdx}
          onChange={(e) => onChange({ fontIdx: Number(e.target.value) })}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-200"
        >
          {TEXT_FONTS.map((f, i) => (
            <option key={f.label} value={i}>
              {f.label}
            </option>
          ))}
        </select>
        <label className="mt-2 block cursor-pointer rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-center text-xs text-zinc-400 transition-colors hover:border-emerald-500/50 hover:text-zinc-200">
          {fontLoading
            ? "Loading font…"
            : v.customFamily
              ? `Custom font loaded: ${v.customFamily} (click to replace)`
              : "Upload TTF / OTF — e.g. a script font (click)"}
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
        <div className="mt-2 flex gap-4 text-sm text-zinc-300">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={v.bold}
              onChange={(e) => onChange({ bold: e.target.checked })}
              className="accent-emerald-500"
            />
            Bold
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={v.italic}
              onChange={(e) => onChange({ italic: e.target.checked })}
              className="accent-emerald-500"
            />
            Italic
          </label>
        </div>
      </div>
      <div className="space-y-2">
        <Swatch
          label="Outline (background)"
          color={v.bg}
          onChange={(bg) => onChange({ bg })}
        />
        <Swatch
          label="Raised text (foreground)"
          color={v.fg}
          onChange={(fg) => onChange({ fg })}
        />
      </div>
      <Slider label="Object width" value={v.widthMm} min={40} max={300} step={5} unit=" mm" onChange={(widthMm) => onChange({ widthMm })} />
      <Slider label="Outline width (rim)" value={v.outlineMm} min={0} max={6} step={0.2} unit=" mm" onChange={(outlineMm) => onChange({ outlineMm })} />
      <Slider label="Inner inset" value={v.insetMm} min={0} max={4} step={0.1} unit=" mm" onChange={(insetMm) => onChange({ insetMm })} />
      <Slider label="Outline height" value={v.baseHeightMm} min={1} max={10} step={0.2} unit=" mm" onChange={(baseHeightMm) => onChange({ baseHeightMm })} />
      <Slider label="Raised text extra height" value={v.topHeightMm} min={0.4} max={5} step={0.2} unit=" mm" onChange={(topHeightMm) => onChange({ topHeightMm })} />
      <Slider label="First letter size" value={v.firstLetterScale} min={1} max={2.5} step={0.05} unit="×" onChange={(firstLetterScale) => onChange({ firstLetterScale })} />
    </div>
  );
}
