import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useStoredState } from "@/components/useStoredState";
import { normalizeSettings, num, oneOf } from "@/lib/stateSchema";
import { decodeState, encodeState } from "@/lib/urlState";

interface Cfg {
  size: number;
  mode: "a" | "b";
}

const DEFAULTS: Cfg = { size: 10, mode: "a" };
const normalizeCfg = (raw: unknown, defaults: Cfg) =>
  normalizeSettings(raw, defaults, {
    size: num(0, 100),
    mode: oneOf(["a", "b"] as const),
  });

function setUrl(search: string) {
  window.history.replaceState(null, "", `/${search}`);
}

function legacyPayload(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

beforeEach(() => {
  window.localStorage.clear();
  setUrl("");
});

afterEach(() => {
  window.localStorage.clear();
  setUrl("");
});

describe("useStoredState", () => {
  it("starts from the initial value when nothing is stored", () => {
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box", normalizeCfg)
    );
    expect(result.current[0]).toEqual(DEFAULTS);
  });

  it("restores a stored value through the normalizer", async () => {
    window.localStorage.setItem(
      "i2stl.cfg",
      JSON.stringify({ size: 999, mode: "nope" })
    );
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box", normalizeCfg)
    );
    await waitFor(() =>
      expect(result.current[0]).toEqual({ size: 100, mode: "a" })
    );
  });

  it("prefers a shared URL link over localStorage and normalizes it", async () => {
    window.localStorage.setItem(
      "i2stl.cfg",
      JSON.stringify({ size: 50, mode: "b" })
    );
    setUrl(`?box=${encodeState({ size: 500, mode: "b" })}`);
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box", normalizeCfg)
    );
    await waitFor(() =>
      expect(result.current[0]).toEqual({ size: 100, mode: "b" })
    );
  });

  it("still decodes links made before the version envelope existed", async () => {
    setUrl(`?box=${legacyPayload({ size: 42 })}`);
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box", normalizeCfg)
    );
    await waitFor(() =>
      expect(result.current[0]).toEqual({ size: 42, mode: "a" })
    );
  });

  it("merges plain stored objects over the defaults without a normalizer", async () => {
    window.localStorage.setItem("i2stl.cfg", JSON.stringify({ size: 7 }));
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box")
    );
    await waitFor(() =>
      expect(result.current[0]).toEqual({ size: 7, mode: "a" })
    );
  });

  it("persists edits and rewrites the URL only after an edit", async () => {
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box", normalizeCfg)
    );
    // A plain visit must not put a settings parameter in the URL.
    expect(window.location.search).toBe("");

    act(() => result.current[1]({ size: 20, mode: "b" }));

    expect(
      JSON.parse(window.localStorage.getItem("i2stl.cfg") ?? "null")
    ).toEqual({ size: 20, mode: "b" });
    expect(decodeState<Cfg>("box")).toEqual({ size: 20, mode: "b" });
  });

  it("reset clears storage and the URL parameter and restores the defaults", async () => {
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box", normalizeCfg)
    );
    act(() => result.current[1]({ size: 30, mode: "b" }));
    expect(window.location.search).toContain("box=");

    act(() => result.current[2]());

    // Reset restores the defaults and clears the shared URL parameter; the
    // stored entry is rewritten with the defaults by the save effect.
    expect(JSON.parse(window.localStorage.getItem("i2stl.cfg") ?? "null")).toEqual(
      DEFAULTS
    );
    expect(window.location.search).toBe("");
    expect(result.current[0]).toEqual(DEFAULTS);
  });

  it("ignores unreadable stored JSON", async () => {
    window.localStorage.setItem("i2stl.cfg", "{not json");
    const { result } = renderHook(() =>
      useStoredState<Cfg>("cfg", DEFAULTS, "box", normalizeCfg)
    );
    await waitFor(() => expect(result.current[0]).toEqual(DEFAULTS));
  });
});
