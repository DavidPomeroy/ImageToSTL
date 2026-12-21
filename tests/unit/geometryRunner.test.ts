import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BOX_CFG } from "@/lib/toolSettings";

/** Minimal stand-in for the browser Worker used by lib/geometryRunner. */
class FakeWorker {
  static instances: FakeWorker[] = [];
  listeners: Record<string, ((ev: unknown) => void)[]> = {
    message: [],
    error: [],
  };
  posted: unknown[] = [];
  terminated = false;

  constructor(public url: URL | string, public options?: unknown) {
    FakeWorker.instances.push(this);
  }

  addEventListener(type: string, fn: (ev: unknown) => void) {
    (this.listeners[type] ??= []).push(fn);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }

  postMessage(message: unknown) {
    this.posted.push(message);
  }

  terminate() {
    this.terminated = true;
  }

  emitMessage(data: unknown) {
    for (const fn of [...this.listeners.message]) fn({ data });
  }

  emitError() {
    for (const fn of [...this.listeners.error]) fn(new Event("error"));
  }
}

const boxArgs = { ...DEFAULT_BOX_CFG, shapeCx: 0.5, shapeCy: 0.5, resolution: 120 };

async function loadRunner() {
  vi.resetModules();
  return import("@/lib/geometryRunner");
}

beforeEach(() => {
  FakeWorker.instances = [];
  vi.unstubAllGlobals();
  vi.stubGlobal("Worker", FakeWorker);
});

describe("geometryRunner", () => {
  it("posts the job to a worker and resolves with its result", async () => {
    const { runGeometryTask } = await loadRunner();
    const onProgress = vi.fn();
    const task = runGeometryTask(
      { kind: "box", args: boxArgs },
      onProgress
    );
    expect(FakeWorker.instances).toHaveLength(1);
    const worker = FakeWorker.instances[0];
    const posted = worker.posted[0] as { id: number; job: { kind: string } };
    expect(posted.job.kind).toBe("box");

    worker.emitMessage({ id: posted.id, type: "progress", fraction: 0.4 });
    expect(onProgress).toHaveBeenCalledWith(0.4);
    worker.emitMessage({ id: posted.id, type: "result", result: { ok: true } });
    await expect(task.promise).resolves.toEqual({ ok: true });
  });

  it("ignores messages for other task ids", async () => {
    const { runGeometryTask } = await loadRunner();
    const task = runGeometryTask({ kind: "box", args: boxArgs });
    const worker = FakeWorker.instances[0];
    const posted = worker.posted[0] as { id: number };
    // Stale reply from an earlier job (e.g. before a cancel/restart).
    worker.emitMessage({ id: posted.id + 1, type: "result", result: "stale" });
    worker.emitMessage({ id: posted.id, type: "result", result: "fresh" });
    await expect(task.promise).resolves.toBe("fresh");
  });

  it("rejects when the worker reports a build error", async () => {
    const { runGeometryTask } = await loadRunner();
    const task = runGeometryTask({ kind: "box", args: boxArgs });
    const worker = FakeWorker.instances[0];
    const posted = worker.posted[0] as { id: number };
    worker.emitMessage({ id: posted.id, type: "error", message: "boom" });
    await expect(task.promise).rejects.toThrow("boom");
  });

  it("cancel terminates the worker and starts a fresh one for the next task", async () => {
    const { runGeometryTask, isCancelled } = await loadRunner();
    const task = runGeometryTask({ kind: "box", args: boxArgs });
    const worker = FakeWorker.instances[0];
    task.cancel();
    const cancelled = await task.promise.catch((e: unknown) => e);
    expect(isCancelled(cancelled)).toBe(true);
    expect(worker.terminated).toBe(true);

    // The next build lazily spawns a new worker (the old one is gone).
    const next = runGeometryTask({ kind: "box", args: boxArgs });
    expect(FakeWorker.instances).toHaveLength(2);
    const worker2 = FakeWorker.instances[1];
    const posted = worker2.posted[0] as { id: number };
    worker2.emitMessage({ id: posted.id, type: "result", result: "ok" });
    await expect(next.promise).resolves.toBe("ok");
  });

  it("falls back to the main thread when the worker fails to start", async () => {
    const { runGeometryTask } = await loadRunner();
    const task = runGeometryTask({ kind: "box", args: boxArgs });
    const worker = FakeWorker.instances[0];
    worker.emitError();

    const result = await task.promise;
    // A real BoxResult: the job ran locally.
    expect(result.bboxMm.x).toBeGreaterThan(0);
    expect(result.parts.length).toBeGreaterThan(0);

    // Workers are marked unavailable: the next task does not spawn another.
    const second = runGeometryTask({ kind: "box", args: boxArgs });
    await expect(second.promise).resolves.toMatchObject({ parts: expect.any(Array) });
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it("runs locally when Worker is unavailable", async () => {
    vi.stubGlobal("Worker", undefined);
    const { runGeometryTask } = await loadRunner();
    const task = runGeometryTask({ kind: "box", args: boxArgs });
    const result = await task.promise;
    expect(result.bboxMm.x).toBeGreaterThan(0);
  });
});
