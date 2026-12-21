// Web Worker entry point for the geometry pipeline. Runs one job at a time
// and streams build progress back. A build is cancelled by terminating the
// worker (the builders are synchronous, so a running job cannot read a cancel
// message); lib/geometryRunner.ts owns that lifecycle.

import { runGeometryJob, type GeometryJob } from "../lib/geometryJobs";

export interface WorkerRequest {
  id: number;
  job: GeometryJob;
}

export type WorkerResponse =
  | { id: number; type: "progress"; fraction: number }
  | { id: number; type: "result"; result: unknown }
  | { id: number; type: "error"; message: string };

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { id, job } = event.data;
  try {
    const result = runGeometryJob(job, (fraction) =>
      scope.postMessage({ id, type: "progress", fraction })
    );
    scope.postMessage({ id, type: "result", result });
  } catch (e) {
    scope.postMessage({
      id,
      type: "error",
      message: e instanceof Error ? e.message : String(e),
    });
  }
};
