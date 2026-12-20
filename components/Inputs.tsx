"use client";

import { hexToRgb, rgbToHex, type RGB } from "@/lib/quantize";
import Link from "next/link";
import { emitToast } from "@/lib/toast";
import { useState, type ReactNode } from "react";

/** Small "Reset" button for a settings card header — restores defaults. */
export function ResetButton({
  onClick,
  label = "Reset to defaults",
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
    >
      Reset
    </button>
  );
}

/**
 * Dismissible banner shown when Frame/Box settings were carried over from
 * Image → 3D, with a link back to the plate that produced them.
 */
export function PrefillNotice({
  message,
  onDismiss,
}: {
  message: ReactNode;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
    >
      <span>{message}</span>
      <span className="flex items-center gap-2">
        <Link
          href="/"
          className="rounded border border-emerald-400/40 px-2 py-1 font-medium transition-colors hover:bg-emerald-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
        >
          Back to Image → 3D
        </Link>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="px-1 text-emerald-300/80 transition-colors hover:text-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
        >
          ✕
        </button>
      </span>
    </div>
  );
}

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

/**
 * "Copy link" control: copies a URL that restores the current settings
 * (see `lib/urlState.ts`). Shows a brief confirmation and announces it.
 */
export function CopyLinkButton({ getUrl }: { getUrl: () => string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(getUrl());
          setCopied(true);
          emitToast("Settings link copied");
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          emitToast("Couldn’t copy — copy the address bar instead");
        }
      }}
      title="Copy a link that restores these settings"
      className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
    >
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}
