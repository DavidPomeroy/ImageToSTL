"use client";

import { hexToRgb, rgbToHex, type RGB } from "@/lib/quantize";
import type { ReactNode } from "react";

/** Shared card shell used by every tool's panels. */
export function Card({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 ${className}`}
    >
      {children}
    </section>
  );
}

/** Uppercase section heading inside a Card. */
export function SectionHeading({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <h2
      className={`text-sm font-semibold uppercase tracking-wide text-zinc-400 ${className}`}
    >
      {children}
    </h2>
  );
}

/** Colour swatch + label + hex readout, with an accessible colour picker. */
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
          aria-label={`Change ${props.label}`}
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
