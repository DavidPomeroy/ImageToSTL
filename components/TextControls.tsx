"use client";

import { hexToRgb, rgbToHex, type RGB } from "@/lib/quantize";
import { formatSliderValue, resolveSliderCommit } from "@/lib/slider";
import { useEffect, useRef, useState } from "react";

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

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
  /** Stacked, smaller layout so several fit across a narrow column. */
  compact?: boolean;
}) {
  // The readout doubles as a text field. While typing, a local draft keeps
  // partial input ("0." or a lone "-") alive; blur / Enter commits it — the
  // entry is clamped to the range and snapped to the slider's step — while Esc
  // (or an entry with no number in it) reverts to the current value.
  const [draft, setDraft] = useState<string | null>(null);
  // First click into the field selects the whole value so typing replaces it;
  // a later click places the caret for fine editing.
  const freshClick = useRef(true);
  const cancelled = useRef(false);
  const text = draft ?? formatSliderValue(props.value, props.step);

  const commit = (raw: string) => {
    const wasCancelled = cancelled.current;
    cancelled.current = false;
    setDraft(null);
    const next = resolveSliderCommit(
      raw,
      props.value,
      props.min,
      props.max,
      props.step,
      wasCancelled
    );
    if (next !== null) props.onChange(next);
  };

  // The value field is the same element in both layouts; only its size differs.
  const field = (className: string) => (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      aria-label={`${props.label} value`}
      title="Type a value, or drag the slider"
      value={text}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onMouseUp={(e) => {
        if (freshClick.current) {
          e.currentTarget.select();
          freshClick.current = false;
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur(); // blur commits
        } else if (e.key === "Escape") {
          cancelled.current = true;
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        freshClick.current = true;
        commit(e.currentTarget.value);
      }}
      className={className}
    />
  );
  const range = (
    <input
      type="range"
      aria-label={props.label}
      min={props.min}
      max={props.max}
      step={props.step}
      value={props.value}
      onChange={(e) => {
        setDraft(null);
        props.onChange(Number(e.target.value));
      }}
      className="w-full accent-emerald-500"
    />
  );

  // Compact layout: label above, then a narrow value + unit row, then the slider.
  // Three of these sit side by side without the label colliding with the value.
  if (props.compact) {
    return (
      <label className="block">
        <span className="mb-1 block text-xs uppercase tracking-wide text-zinc-500">
          {props.label}
        </span>
        <span className="flex items-baseline gap-1">
          {field(
            "min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 text-right text-sm tabular-nums text-zinc-300 transition-colors hover:border-zinc-700 focus:border-emerald-500/50 focus:outline-none"
          )}
          {props.unit !== "" && (
            <span className="text-xs tabular-nums text-zinc-500">
              {props.unit}
            </span>
          )}
        </span>
        <div className="mt-1">{range}</div>
      </label>
    );
  }

  return (
    <label className="block">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-sm text-zinc-300">{props.label}</span>
        <span className="flex items-baseline">
          {field(
            "w-16 rounded border border-transparent bg-transparent px-1 py-0.5 text-right text-sm tabular-nums text-zinc-400 transition-colors hover:border-zinc-700 focus:border-emerald-500/50 focus:bg-zinc-950 focus:text-zinc-200 focus:outline-none"
          )}
          {props.unit !== "" && (
            <span className="whitespace-pre text-sm tabular-nums text-zinc-400">
              {props.unit}
            </span>
          )}
        </span>
      </div>
      {range}
    </label>
  );
}

export function Swatch(props: {
  label: string;
  color: RGB;
  onChange: (c: RGB) => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2">
      <label
        className="relative h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-md border border-zinc-600"
        title={`Click to change ${props.label}`}
      >
        <span
          className="pointer-events-none absolute inset-0"
          style={{ backgroundColor: rgbToHex(props.color) }}
        />
        <input
          type="color"
          value={rgbToHex(props.color)}
          onChange={(e) => props.onChange(hexToRgb(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium text-zinc-200">
            {props.label}
          </span>
          <span className="font-mono text-xs uppercase text-zinc-500">
            {rgbToHex(props.color)}
          </span>
        </div>
      </div>
    </div>
  );
}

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
