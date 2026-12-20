"use client";

import { decodeState, shareUrl, syncUrlState } from "@/lib/urlState";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";

const PREFIX = "i2stl.";

/** Resolve a lazy default. */
function initialValue<T>(initial: T | (() => T)): T {
  return typeof initial === "function" ? (initial as () => T)() : initial;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/**
 * Read a stored settings value. Plain objects are merged over the defaults so
 * settings added in a later release pick up sensible values instead of being
 * undefined; arrays and primitives are accepted only when their shape matches.
 */
function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(fallback) && isPlainObject(parsed)) {
      return { ...fallback, ...parsed } as T;
    }
    if (Array.isArray(fallback) && Array.isArray(parsed)) {
      return parsed as T;
    }
    if (typeof fallback === typeof parsed) {
      return parsed as T;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * `useState` that persists to localStorage (namespaced `i2stl.<key>`) and,
 * when `urlParam` is given, can also be restored from / shared as a link
 * (`?<urlParam>=<base64url JSON>`). Precedence on load: URL → localStorage →
 * default. The stored value is loaded after mount so the static-export markup
 * stays identical on first render (no hydration mismatch); the URL is only
 * rewritten after a real edit, never on a plain visit.
 *
 * Returns `[value, setValue, reset, getShareUrl]`.
 */
export function useStoredState<T>(
  key: string,
  initial: T | (() => T),
  urlParam?: string
) {
  const initialRef = useRef(initial);
  const [value, setValueState] = useState<T>(() => initialValue(initial));
  const [hydrated, setHydrated] = useState(false);
  /** Set by the user-facing setter so plain visits don't rewrite the URL. */
  const touched = useRef(false);

  const setValue: Dispatch<SetStateAction<T>> = useCallback((action) => {
    touched.current = true;
    setValueState(action);
  }, []);

  useEffect(() => {
    const fallback = initialValue(initialRef.current);
    const fromUrl = urlParam ? decodeState<T>(urlParam) : null;
    if (fromUrl === null) {
      setValueState(readStored(key, fallback));
    } else if (isPlainObject(fallback) && isPlainObject(fromUrl)) {
      setValueState({ ...fallback, ...fromUrl } as unknown as T);
    } else {
      setValueState(fromUrl);
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, urlParam]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      /* storage may be unavailable (private mode / quota) — ignore */
    }
    if (urlParam && touched.current) syncUrlState(urlParam, value);
  }, [key, urlParam, hydrated, value]);

  const reset = useCallback(() => {
    // A reset clears the shared link too, so don't let the save effect re-add it.
    touched.current = false;
    try {
      window.localStorage.removeItem(PREFIX + key);
    } catch {
      /* ignore */
    }
    if (urlParam) syncUrlState(urlParam, null, false);
    setValueState(initialValue(initialRef.current));
  }, [key, urlParam]);

  const getShareUrl = useCallback(
    () => (urlParam ? shareUrl(urlParam, value) : ""),
    [urlParam, value]
  );

  return [value, setValue, reset, getShareUrl] as const;
}

