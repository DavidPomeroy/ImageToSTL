"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Route-level error boundary. The geometry builders run inside try/catch (and
 * an uncaught exception in a render would otherwise unmount the whole app), so
 * this is the last line of defence: it keeps the user on a usable page and
 * offers a reset — settings live in localStorage, so nothing is lost.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-zinc-100">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-center">
        <h1 className="text-lg font-semibold text-zinc-100">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          The tool hit an unexpected error. Your settings are saved in this
          browser, so nothing was lost.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-lg border border-zinc-700 bg-zinc-800/60 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
          >
            Back to Image → 3D
          </Link>
        </div>
      </div>
    </main>
  );
}
