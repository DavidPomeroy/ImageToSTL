"use client";

import { useCallback, useRef, useState } from "react";
import { checkImageFile, checkImageType } from "@/lib/uploadGuard";

export default function Dropzone({
  onFile,
  fileName,
  note = "PNG · JPG · WebP · SVG — transparent areas become empty space",
  error = null,
}: {
  onFile: (file: File) => void;
  fileName: string | null;
  /** Optional hint line under the drop zone. */
  note?: string;
  /** Optional error line (e.g. the image could not be read). */
  error?: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const f = files?.[0];
      if (!f) return;
      const problem = checkImageType(f) ?? checkImageFile(f);
      if (problem) {
        setLocalError(problem);
        return;
      }
      setLocalError(null);
      onFile(f);
    },
    [onFile]
  );

  const shownError = error ?? localError;

  return (
    // A div with role="button" (not a <button>): the hidden file input may not
    // be nested inside a button element (invalid interactive content), and a
    // div keeps the whole zone clickable + keyboard-operable.
    <div
      role="button"
      tabIndex={0}
      aria-label={fileName ? `Replace image ${fileName}` : "Upload an image"}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`flex w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
        dragOver
          ? "border-emerald-400 bg-emerald-400/10"
          : shownError
            ? "border-rose-500/50 bg-rose-500/5 hover:border-rose-400/70"
            : "border-zinc-700 bg-zinc-900/40 hover:border-zinc-500"
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          // Allow re-picking the same file after an error.
          e.target.value = "";
        }}
      />
      <svg
        className="mb-3 h-8 w-8 text-zinc-500"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.5}
        aria-hidden
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5"
        />
      </svg>
      {fileName ? (
        <>
          <span className="max-w-full truncate text-sm font-medium text-zinc-200">
            {fileName}
          </span>
          <span className="mt-1 text-xs text-zinc-500">
            Click or drop another image to replace it
          </span>
        </>
      ) : (
        <>
          <span className="text-sm font-medium text-zinc-200">
            Drop an image here, or click to browse
          </span>
          <span className="mt-1 text-xs text-zinc-500">
            {note}
          </span>
        </>
      )}
      {shownError && (
        <span role="alert" className="mt-2 text-xs font-medium text-rose-400">
          {shownError}
        </span>
      )}
    </div>
  );
}
