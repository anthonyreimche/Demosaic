// Demosaic, a Safelight extension (GPL-3.0-or-later).
// What a decode runs on in the app: LibRaw in its worker, the pixel work in
// workers of its own, split by bands of rows where shared memory allows. Each
// decode starts its workers and ends them, so their memory goes back as soon
// as the photo is decoded.

import BandWorkerScript from "./band-worker?worker&inline";
import DecodeWorker from "./decode-worker?worker&inline";
import type { DecoderRuntime } from "./decoder";
import { transientError } from "./errors";
import type { DecodeJob, DecodeOutput, DecodeReply } from "./job";
import { LibRawWorker } from "./libraw";
import { decodeInBands, splits, workerPort, type BandPort } from "./pool";
import type { SafelightAPI } from "./safelight";

/** Workers for a photo someone is waiting on: the machine's threads but two,
 *  kept for the app and LibRaw, up to 8 (past that the bands' halos cost more
 *  than another thread gains). */
export function interactiveWorkers(threads: number): number {
  return Math.max(1, Math.min(8, threads - 2));
}

/** Workers for background work (thumbnails, the cache), which mustn't crowd
 *  out the app. */
export const BACKGROUND_WORKERS = 2;

function startWorker<T>(make: () => T, what: string): T {
  try {
    return make();
  } catch (e) {
    throw transientError(`${what} didn't start: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function decodeInWorker(job: DecodeJob, signal: AbortSignal): Promise<DecodeOutput> {
  let worker: Worker;
  try {
    worker = startWorker(() => new DecodeWorker({ name: "demosaic" }), "the demosaic worker");
  } catch (e) {
    return Promise.reject(e);
  }
  return new Promise<DecodeOutput>((resolve, reject) => {
    const end = () => {
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
    };
    const onAbort = () => {
      end();
      reject(new DOMException("The decode was no longer needed.", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<DecodeReply>) => {
      end();
      if ("output" in data) resolve(data.output);
      else reject(data.transient ? transientError(data.error) : new Error(data.error));
    };
    worker.onerror = (e) => {
      end();
      reject(transientError(e.message || "the demosaic worker failed"));
    };
    worker.postMessage(job, [job.image.data.buffer]);
  });
}

const bandPort = (): BandPort => workerPort(startWorker(() => new BandWorkerScript({ name: "demosaic band" }), "a demosaic worker"));

export function runDecode(job: DecodeJob, signal: AbortSignal, background: boolean): Promise<DecodeOutput> {
  const threads = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  const count = background ? BACKGROUND_WORKERS : interactiveWorkers(threads);
  if (job.binned || !splits(job.image.height, count)) return decodeInWorker(job, signal);
  return decodeInBands(job, count, bandPort, signal);
}

export const appRuntime = (api: SafelightAPI): DecoderRuntime => ({
  libraw: () => new LibRawWorker(api.assetUrl("dist/libraw/worker.js")),
  run: runDecode,
});
