"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const PREFIX = "i2stl.";

/** Resolve a lazy default. */
function initialValue<T>(initial: T | (() => T)): T {
  return typeof initial === "function" ? (initial as () => T)() : initial;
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
    const isPlainObject = (v: unknown): v is Record<string, unknown> =>
      !!v && typeof v === "object" && !Array.isArray(v);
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
 * `useState` that persists to localStorage (namespaced `i2stl.<key>`).
 *
 * The stored value is loaded after mount so the static-export markup stays
 * identical on first render (no hydration mismatch), and a `reset` is
 * returned that restores the default and clears the stored copy.
 */
export function useStoredState<T>(key: string, initial: T | (() => T)) {
  const initialRef = useRef(initial);
  const [value, setValue] = useState<T>(() => initialValue(initial));
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setValue(readStored(key, initialValue(initialRef.current)));
    setHydrated(true);
  }, [key]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      /* storage may be unavailable (private mode / quota) — ignore */
    }
  }, [key, hydrated, value]);

  const reset = useCallback(() => {
    try {
      window.localStorage.removeItem(PREFIX + key);
    } catch {
      /* ignore */
    }
    setValue(initialValue(initialRef.current));
  }, [key]);

  return [value, setValue, reset] as const;
}
