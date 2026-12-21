// Shared fetch helpers for the terrain tool's third-party services
// (OpenStreetMap tiles, Nominatim, Overpass, AWS Terrain Tiles). Every request
// gets a timeout and can be cancelled by the caller (a new map selection
// aborts the previous download).

/** Rejection reason when a request outlived its timeout. */
export class FetchTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Request timed out after ${Math.round(timeoutMs / 1000)} s`);
    this.name = "FetchTimeoutError";
  }
}

/** True for a fetch rejected because it was aborted (caller cancel). */
export function isAbortError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { name?: string }).name === "AbortError"
  );
}

/**
 * `fetch` with a timeout and an optional caller `AbortSignal`. Either the
 * caller abort or the timeout cancels the request; a timeout rejects with
 * `FetchTimeoutError` while a caller abort rejects with the usual AbortError.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 15_000, signal: callerSignal, ...rest } = init;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }
  try {
    return await fetch(input, { ...rest, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new FetchTimeoutError(timeoutMs);
    throw error;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}
