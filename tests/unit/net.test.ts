import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout, FetchTimeoutError, isAbortError } from "@/lib/net";

/** A fetch stub that never resolves until its signal is aborted. */
function hangingFetch() {
  return vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const abort = () => reject(new DOMException("Aborted", "AbortError"));
        if (init?.signal?.aborted) {
          abort(); // like real fetch: an aborted signal rejects immediately
          return;
        }
        init?.signal?.addEventListener("abort", abort);
      })
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("fetchWithTimeout", () => {
  it("passes a successful response through", async () => {
    const ok = new Response("{}", { status: 200 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok));
    await expect(fetchWithTimeout("https://example.test/")).resolves.toBe(ok);
  });

  it("rejects with FetchTimeoutError when the request outlives the timeout", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const err = await fetchWithTimeout("https://example.test/", {
      timeoutMs: 20,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FetchTimeoutError);
    expect((err as Error).message).toContain("timed out");
  });

  it("propagates a caller abort as an AbortError, not a timeout", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const controller = new AbortController();
    const pending = fetchWithTimeout("https://example.test/", {
      signal: controller.signal,
      timeoutMs: 5_000,
    });
    controller.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(isAbortError(err)).toBe(true);
    expect(err).not.toBeInstanceOf(FetchTimeoutError);
  });

  it("aborts immediately when the caller signal is already aborted", async () => {
    const fetchMock = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    const err = await fetchWithTimeout("https://example.test/", {
      signal: controller.signal,
    }).catch((e: unknown) => e);
    expect(isAbortError(err)).toBe(true);
    const passed = fetchMock.mock.calls[0][1] as RequestInit;
    expect(passed.signal?.aborted).toBe(true);
  });

  it("isAbortError ignores non-abort errors", () => {
    expect(isAbortError(new Error("boom"))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});
