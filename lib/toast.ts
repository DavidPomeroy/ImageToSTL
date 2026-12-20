/**
 * Tiny decoupled event bus for transient status messages ("Saved foo.3mf").
 * Plain TS so non-React code (lib/download.ts) can emit without importing a
 * component; `components/Toast.tsx` listens and renders the pill.
 */
export const TOAST_EVENT = "i2stl:toast";

export interface ToastDetail {
  text: string;
}

export function emitToast(text: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { text } })
  );
}
