// Demosaic, a Safelight extension (GPL-3.0-or-later).
// One decode split across workers by bands of rows (bands.ts), its pixels in
// shared memory. The page only passes messages: the lead worker copies
// LibRaw's output into shared memory and makes the finished image, so no
// large copy runs on the page. Each phase waits for every band.

import type { BandReply, BandRequest, FinishRequest, SharedFrame } from "./band-job";
import { bandsOf, type Band } from "./bands";
import { COLUMN_BLOCK } from "./demosaic/gauss";
import type { Planes } from "./demosaic/types";
import { transientError } from "./errors";
import { channelGains, type DecodeJob, type DecodeOutput } from "./job";
import { isDual } from "./options";
import { addSums, multipliersOf, type BlockSums } from "./wb";

/** One worker, one request at a time. */
export interface BandPort {
  request(request: BandRequest, transfer?: Transferable[]): Promise<BandReply>;
  end(): void;
}

function abortError(): DOMException {
  return new DOMException("The decode was no longer needed.", "AbortError");
}

const sharedFloats = (n: number): Float32Array => new Float32Array(new SharedArrayBuffer(n * 4));

const sharedPlanes = (n: number): Planes => ({ red: sharedFloats(n), green: sharedFloats(n), blue: sharedFloats(n) });

function answer<K extends BandReply["op"]>(reply: BandReply, op: K): Extract<BandReply, { op: K }> {
  if (reply.op === "error") throw reply.transient ? transientError(reply.error) : new Error(reply.error);
  if (reply.op !== op) throw new Error(`a demosaic worker answered ${reply.op} where ${op} was asked`);
  return reply as Extract<BandReply, { op: K }>;
}

/** Whether a decode of `height` rows gains from `count` workers. */
export function splits(height: number, count: number): boolean {
  return count > 1 && bandsOf(height, count).length > 1 && typeof SharedArrayBuffer !== "undefined";
}

/** `job` (a mosaic: not binned) decoded across up to `count` workers, each
 *  started by `start`; all end when the decode does, or at once on `signal`. */
export async function decodeInBands(job: DecodeJob, count: number, start: () => BandPort, signal: AbortSignal): Promise<DecodeOutput> {
  if (signal.aborted) throw abortError();
  const { width, height } = job.image;
  const bands = bandsOf(height, count);
  const ports: BandPort[] = [];
  const endAll = () => {
    for (const port of ports.splice(0)) port.end();
  };
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      endAll();
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  aborted.catch(() => {});
  // Every phase races the abort, so a decode given up on ends at once.
  const phase = <T>(work: Promise<T>): Promise<T> => Promise.race([work, aborted]);
  const each = <K extends BandReply["op"]>(make: (band: Band) => BandRequest, op: K) =>
    phase(Promise.all(bands.map(async (band, i) => answer(await ports[i].request(make(band)), op))));

  try {
    for (let i = 0; i < bands.length; i++) ports.push(start());
    const lead = ports[0];
    const { data } = answer(await phase(lead.request({ op: "share", data: job.image.data }, [job.image.data.buffer])), "shared");
    const n = width * height;
    const frame: SharedFrame = {
      image: { ...job.image, data },
      cfa: job.cfa,
      unitsPerLevel: job.unitsPerLevel,
      options: job.options,
      samples: sharedFloats(n),
      planes: sharedPlanes(n),
      luminance: isDual(job.options.method) ? sharedFloats(n) : null,
      mask: isDual(job.options.method) ? sharedFloats(n) : null,
      clipGain: 1,
    };
    await each(() => ({ op: "init", frame }), "done");
    const sums: BlockSums[] = (await each((band) => ({ op: "samples", band }), "sums")).map((r) => r.sums);
    const pre = multipliersOf(addSums(sums), job.cfa) ?? job.mul;
    await each((band) => ({ op: "scale", band, mul: pre }), "done");
    await each((band) => ({ op: "demosaic", band }), "done");
    let threshold: number | undefined;
    const { contrast, autoThreshold } = job.options;
    // Contrast 0 with Auto off is the detail method alone, as in contrastMask.
    if (isDual(job.options.method) && (contrast !== 0 || autoThreshold)) {
      await each((band) => ({ op: "luminance", band }), "done");
      const asked = Math.fround(contrast / 100);
      const used = answer(await phase(lead.request({ op: "threshold", threshold: asked, auto: autoThreshold })), "threshold").threshold;
      threshold = Math.fround(used * 100);
      await each((band) => ({ op: "contrast", band, threshold: used }), "done");
      if (used !== 0) {
        answer(await phase(lead.request({ op: "edges" })), "done");
        await each((band) => ({ op: "blurRows", band }), "done");
        const columns = columnRanges(width, bands.length);
        await phase(Promise.all(columns.map(async (range, i) => answer(await ports[i].request({ op: "blurColumns", columns: range }), "done"))));
      }
      await each((band) => ({ op: "blend", band }), "done");
    } else if (isDual(job.options.method)) {
      threshold = 0;
    }
    const finish: FinishRequest = { mul: job.mul, rgbCam: job.rgbCam, gains: channelGains(pre, job.mul), gain: job.gain };
    const finished = answer(await phase(lead.request({ op: "finish", finish })), "finished");
    return { data: finished.data, width, height, ...(threshold !== undefined ? { threshold } : {}) };
  } finally {
    signal.removeEventListener("abort", onAbort);
    endAll();
  }
}

/** `width` columns in at most `count` ranges, each but the last a multiple of
 *  the blur's column block. */
export function columnRanges(width: number, count: number): Band[] {
  const step = Math.ceil(width / count / COLUMN_BLOCK) * COLUMN_BLOCK;
  const ranges: Band[] = [];
  for (let start = 0; start < width; start += step) ranges.push({ start, end: Math.min(width, start + step) });
  return ranges;
}

/** A BandPort over a worker. */
export function workerPort(worker: Worker): BandPort {
  let pending: ((reply: BandReply) => void) | null = null;
  let failed: ((e: Error) => void) | null = null;
  worker.onmessage = ({ data }: MessageEvent<BandReply>) => pending?.(data);
  worker.onerror = (e) => failed?.(transientError(e.message || "a demosaic worker failed"));
  return {
    request: (request, transfer = []) =>
      new Promise<BandReply>((resolve, reject) => {
        pending = resolve;
        failed = reject;
        worker.postMessage(request, transfer);
      }),
    end: () => worker.terminate(),
  };
}
