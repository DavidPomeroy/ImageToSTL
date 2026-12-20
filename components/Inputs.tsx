"use client";

import { hexToRgb, rgbToHex, type RGB } from "@/lib/quantize";
import Link from "next/link";
import { emitToast } from "@/lib/toast";
import { useEffect, useRef, useState, type ReactNode } from "react";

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

/**
 * Collapsible settings group. The summary shows a compact readout of the
 * current values so the group can stay closed without hiding its state.
 * `defaultOpen` only sets the initial state; the user can toggle freely.
 */
export function Collapsible({
  title,
  hint,
  defaultOpen = false,
  children,
}: {
  title: string;
  hint?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (defaultOpen && ref.current) ref.current.open = true;
  }, [defaultOpen]);
  // `open` is rendered in the static HTML so the default-open groups don't
  // jump after hydration; the browser still lets the user toggle freely.
  return (
    <details
      ref={ref}
      open={defaultOpen || undefined}
      className="group rounded-xl border border-zinc-800 bg-zinc-950/40 open:bg-zinc-950/30"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-900/60 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <svg
            aria-hidden
            viewBox="0 0 20 20"
            fill="currentColor"
            className="h-4 w-4 shrink-0 text-zinc-500 transition-transform group-open:rotate-90"
          >
            <path
              fillRule="evenodd"
              d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
              clipRule="evenodd"
            />
          </svg>
          {title}
        </span>
        {hint && (
          <span className="min-w-0 truncate text-xs font-normal tabular-nums text-zinc-500">
            {hint}
          </span>
        )}
      </summary>
      <div className="space-y-4 px-3 pb-3 pt-1">{children}</div>
    </details>
  );
}
