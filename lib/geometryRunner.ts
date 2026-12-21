// Runs geometry jobs off the main thread with progress and cancellation.
//
// One worker is created lazily (`new URL(..., import.meta.url)` is bundled by
// Next into a same-origin worker chunk). Cancelling a running task terminates
// that worker — the builders are synchronous, so a running job cannot read a
// cancel message — and the next task lazily spawns a fresh one. If workers are
// unavailable or the worker fails to start, the same job runs on the main
// thread after a tick, so every tool keeps working everywhere.

import {
  runGeometryJob,
  type GeometryJobKind,
  type GeometryJobMap,
  type JobOf,
  type ProgressFn,
} from "./geometryJobs";

export interface GeometryTask<T> {
  /** Resolves with the build result; rejects on failure or cancellation. */
  promise: Promise<T>;
  /** Stop the build (terminates the worker) and reject the promise. */
  cancel(): void;
}

/** Rejection reason for a task cancelled before it finished. */
export class GeometryCancelledError extends Error {
  constructor() {
    super("Build cancelled");
    this.name = "GeometryCancelledError";
  }
}

interface WorkerReply {
  id: number;
  type: "progress" | "result" | "error";
  fraction?: number;
  result?: unknown;
  message?: string;
}

let worker: Worker | null = null;
let workerUnavailable = false;
let nextTaskId = 1;

/** Lazily spawn the shared worker, or null when workers cannot be used. */
function getWorker(): Worker | null {
  if (workerUnavailable || typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    worker = new Worker(
      new URL("../workers/geometry.worker.ts", import.meta.url),
      { type: "module" }
    );
    return worker;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

export function runGeometryTask<K extends GeometryJobKind>(
  job: JobOf<K>,
  onProgress?: ProgressFn
): GeometryTask<GeometryJobMap[K]> {
  const id = nextTaskId++;
  let settled = false;
  let resolveTask!: (value: GeometryJobMap[K]) => void;
  let rejectTask!: (reason: unknown) => void;
  const promise = new Promise<GeometryJobMap[K]>((resolve, reject) => {
    resolveTask = resolve;
    rejectTask = reject;
  });

  const finish = (fn: () => void) => {
    if (settled) return;
    settled = true;
    fn();
  };

  /** Main-thread fallback: same job, next tick, keeping the async contract. */
  const startLocal = () => {
    const timer = setTimeout(() => {
      if (settled) return;
      try {
        const result = runGeometryJob(job, (f) => {
          if (!settled) onProgress?.(f);
        });
        finish(() => resolveTask(result));
      } catch (e) {
        finish(() => rejectTask(e));
      }
    }, 0);
    return timer;
  };

  const w = getWorker();
  if (!w) {
    const timer = startLocal();
    return {
      promise,
      cancel: () =>
        finish(() => {
          clearTimeout(timer);
          rejectTask(new GeometryCancelledError());
        }),
    };
  }

  const cleanup = () => {
    w.removeEventListener("message", onMessage);
    w.removeEventListener("error", onError);
  };

  // The worker script failed to load or crashed: run the job on the main
  // thread instead so the tool still builds.
  const onError = () => {
    cleanup();
    if (worker === w) {
      w.terminate();
      worker = null;
    }
    workerUnavailable = true;
    if (!settled) startLocal();
  };

  const onMessage = (event: MessageEvent<WorkerReply>) => {
    const reply = event.data;
    if (!reply || reply.id !== id) return;
    if (reply.type === "progress") {
      if (!settled) onProgress?.(reply.fraction ?? 0);
    } else if (reply.type === "result") {
      cleanup();
      finish(() => resolveTask(reply.result as GeometryJobMap[K]));
    } else {
      cleanup();
      finish(() => rejectTask(new Error(reply.message ?? "Build failed")));
    }
  };

  w.addEventListener("message", onMessage);
  w.addEventListener("error", onError);
  w.postMessage({ id, job });

  return {
    promise,
    cancel: () => {
      if (settled) return;
      cleanup();
      // A running job cannot see a message, so cancel terminates the worker;
      // the next task lazily spawns a fresh one.
      if (worker === w) {
        w.terminate();
        worker = null;
      }
      finish(() => rejectTask(new GeometryCancelledError()));
    },
  };
}

/** True for a rejection caused by `task.cancel()` (not a real build failure). */
export function isCancelled(error: unknown): boolean {
  return error instanceof GeometryCancelledError;
}
