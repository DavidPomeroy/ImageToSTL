"use client";

import { useEffect, useRef, useState } from "react";
import { TOAST_EVENT, type ToastDetail } from "@/lib/toast";

interface Toast {
  id: number;
  text: string;
}

const TOAST_MS = 2800;

/**
 * Global toast host. Listens for `i2stl:toast` window events (dispatched by
 * `emitToast`, e.g. from `saveBlob`) and shows a small confirmation pill.
 * Rendered once in the root layout; announced politely to screen readers.
 */
export default function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  useEffect(() => {
    const onToast = (e: Event) => {
      const text = (e as CustomEvent<ToastDetail>).detail?.text;
      if (!text) return;
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-2), { id, text }]);
      window.setTimeout(() => {
        setToasts((list) => list.filter((t) => t.id !== id));
      }, TOAST_MS);
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, []);

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="flex items-center gap-2 rounded-full border border-emerald-500/40 bg-zinc-900/95 px-4 py-2 text-sm text-zinc-100 shadow-2xl backdrop-blur"
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            className="h-4 w-4 shrink-0 text-emerald-400"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m4.5 12.75 6 6 9-13.5"
            />
          </svg>
          <span className="max-w-[70vw] truncate">{t.text}</span>
        </div>
      ))}
    </div>
  );
}
