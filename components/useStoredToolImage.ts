"use client";

import { useCallback, useEffect, useRef } from "react";
import { loadToolImage, type ImageTool } from "@/lib/projectStore";
import { checkImagePixels } from "@/lib/uploadGuard";

/**
 * Restore the image last uploaded to a tool from IndexedDB (once, on mount).
 * `onRestore` gets the decoded image, its base name and the object URL used to
 * load it (pages that display the original keep the URL; the others revoke
 * it). Call `touch()` from the page's upload handler so a drop that lands
 * before the restore finishes always wins.
 */
export function useStoredToolImage(
  tool: ImageTool,
  onRestore: (
    img: HTMLImageElement,
    name: string,
    objectUrl: string,
    blob: Blob
  ) => void
): { touch: () => void } {
  const touched = useRef(false);
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;

  useEffect(() => {
    let live = true;
    void (async () => {
      const saved = await loadToolImage(tool);
      if (!live || !saved || touched.current) return;
      const url = URL.createObjectURL(saved.blob);
      const img = new Image();
      img.onload = () => {
        if (!live || touched.current) {
          URL.revokeObjectURL(url);
          return;
        }
        if (checkImagePixels(saved.name, img)) {
          URL.revokeObjectURL(url);
          return;
        }
        onRestoreRef.current(img, saved.name, url, saved.blob);
      };
      img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
    })();
    return () => {
      live = false;
    };
  }, [tool]);

  const touch = useCallback(() => {
    touched.current = true;
  }, []);
  return { touch };
}
