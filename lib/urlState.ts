/**
 * Encode tool settings into a URL query parameter so a setup can be bookmarked
 * or shared: `?<param>=<base64url JSON>`. No server involved — the receiving
 * browser decodes it and applies the settings on load.
 *
 * The payload is wrapped in a versioned envelope (`{ v, d }`) so a future change
 * to the settings shape can be recognised; links created before the envelope
 * existed (a bare JSON value) still decode. Decoding is only the first step:
 * every tool runs the result through its schema normalizer (lib/toolSettings)
 * so untrusted values are clamped/dropped before they reach the builders.
 */

/** Current envelope version written by `encodeState`. */
export const STATE_VERSION = 1;

/**
 * Hard cap on an encoded parameter (base64 characters, ~256 KB of JSON).
 * Anything larger is ignored rather than decoded — a shared link cannot make
 * the app parse an arbitrarily large payload.
 */
export const MAX_STATE_CHARS = 256 * 1024;

interface StateEnvelope {
  v: number;
  d: unknown;
}

function isEnvelope(value: unknown): value is StateEnvelope {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof (value as { v?: unknown }).v === "number" &&
    "d" in (value as object)
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    const binary = atob(b64 + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function encodeState(value: unknown): string {
  return toBase64Url(
    new TextEncoder().encode(JSON.stringify({ v: STATE_VERSION, d: value }))
  );
}

/** Read and decode a settings parameter from the current URL, or null. */
export function decodeState<T>(param: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = new URLSearchParams(window.location.search).get(param);
    if (!raw || raw.length > MAX_STATE_CHARS) return null;
    const bytes = fromBase64Url(raw);
    if (!bytes) return null;
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return (isEnvelope(parsed) ? parsed.d : parsed) as T;
  } catch {
    return null;
  }
}

/**
 * Replace the browser URL with the settings encoded under `param` (other query
 * parameters and the hash are kept; no history entry is pushed). Passing
 * `enabled = false` removes the parameter.
 */
export function syncUrlState(
  param: string,
  value: unknown,
  enabled = true
): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (enabled) url.searchParams.set(param, encodeState(value));
    else url.searchParams.delete(param);
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, "", url.href);
    }
  } catch {
    /* history may be restricted — ignore */
  }
}

/** Full shareable URL for the current page with `value` encoded under `param`. */
export function shareUrl(param: string, value: unknown): string {
  if (typeof window === "undefined") return "";
  const url = new URL(window.location.href);
  url.searchParams.set(param, encodeState(value));
  return url.href;
}
