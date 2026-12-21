"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFocusTrap } from "./useFocusTrap";

/**
 * Responsive wrapper for a tool's settings rail.
 *
 * - lg and up: the same sticky, independently scrolling column as before.
 * - below lg: collapsed into a "Settings" bar above the preview. Tapping it
 *   opens the settings as a bottom sheet (body scroll locked, focus trapped
 *   inside the sheet, Escape or the backdrop closes), so on phones the preview
 *   sits right under the bar.
 */
export default function SettingsSidebar({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);

  // Trap focus in the bottom sheet while it is open: focus moves to "Done",
  // Tab wraps inside the sheet, Escape closes, and focus returns to the
  // Settings button on close.
  useFocusTrap(sheetRef, open, {
    onEscape: () => setOpen(false),
    focusOnOpen: () => doneRef.current,
  });

  // Lock background scrolling while the sheet is open.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  return (
    <div className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
      {/* Mobile: compact bar that opens the settings sheet */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 lg:hidden"
      >
        <span className="flex items-center gap-2">
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            className="h-4 w-4 text-zinc-400"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M10.5 6h9.75M10.5 6a1.5 1.5 0 1 1-3 0m3 0a1.5 1.5 0 1 0-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m-9.75 0h9.75"
            />
          </svg>
          Settings
        </span>
        <span className="text-xs font-normal text-zinc-500">Tap to adjust</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}

      <div
        ref={sheetRef}
        tabIndex={-1}
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label={open ? "Settings" : undefined}
        className={
          open
            ? "fixed inset-x-0 bottom-0 z-50 max-h-[88vh] overflow-y-auto rounded-t-2xl border-t border-zinc-700 bg-zinc-950 p-4 shadow-2xl focus:outline-none lg:static lg:z-auto lg:max-h-none lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none"
            : "hidden lg:block"
        }
      >
        {open && (
          <div className="mb-4 flex items-center justify-between gap-3 lg:hidden">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
              Settings
            </h2>
            <button
              ref={doneRef}
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg bg-emerald-500 px-4 py-1.5 text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              Done
            </button>
          </div>
        )}
        <div className="space-y-6">{children}</div>
      </div>
    </div>
  );
}
