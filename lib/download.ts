import { emitToast } from "./toast";

/** Trigger a browser download for a Blob. Shared by every tool. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  // Confirmation pill, rendered by <ToastHost/> in the root layout.
  emitToast(`Saved ${name}`);
}

/** Save a plain-text file (print card, swap plan). */
export function saveText(text: string, name: string): void {
  saveBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), name);
}

export function safeFileBase(input: string, fallback = "model"): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9-_()#]+/gi, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return base || fallback;
}
