// Demosaic, a Safelight extension (GPL-3.0-or-later).
// Reads a file's mosaic and the camera's details with the LibRaw build this
// extension ships (libraw-wasm, copied into dist/libraw by
// scripts/copy-libraw.mjs): Safelight's own decoder hands extensions no sensor
// data. The wasm runs in a worker of its own; calls on it go one at a time.

import { mayPass, transientError } from "./errors";
import type { LibRawImage } from "./mosaic";

/** The subset of libraw-wasm's settings the decoder sets. */
export interface MosaicSettings {
  outputBps: 16;
  outputColor: 0;
  useCameraWb: false;
  userMul: [1, 1, 1, 1];
  highlight: 0;
  noAutoBright: true;
  noInterpolation: true;
  userFlip: 0;
  halfSize: boolean;
}

/** Safelight's own decode settings, but with no interpolation, raw colour,
 *  unit multipliers, highlight clip and no flip: LibRaw's black levels,
 *  linearization, white level and adjust_maximum all apply, and each pixel
 *  keeps only the colour of its filter. At half size LibRaw bins each 2x2
 *  block instead (red, mean green, blue). */
export function mosaicSettings(halfSize: boolean): MosaicSettings {
  return {
    outputBps: 16,
    outputColor: 0,
    useCameraWb: false,
    userMul: [1, 1, 1, 1],
    highlight: 0,
    noAutoBright: true,
    noInterpolation: true,
    userFlip: 0,
    halfSize,
  };
}

/** What the decoder asks of LibRaw. */
export interface LibRawSession {
  /** Opens `bytes`, which go to LibRaw's worker (the caller can't use them
   *  after). Reads the header only. */
  open(bytes: Uint8Array<ArrayBuffer>, settings: MosaicSettings): Promise<void>;
  /** The open file's details, LibRaw's `metadata(true)`. */
  metadata(): Promise<unknown>;
  /** Unpacks and processes the open file, or null when LibRaw answers nothing usable. */
  image(): Promise<LibRawImage | null>;
  /** Ends the session at once: a call in progress fails. */
  dispose(): void;
}

type Reply = { id?: number; out?: unknown; error?: string };

const ended = () => new DOMException("The LibRaw session was ended.", "AbortError");

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** libraw-wasm's imageData() answer, checked field by field. */
export function imageOf(out: unknown): LibRawImage | null {
  if (typeof out !== "object" || out === null) return null;
  // The worker's answer: a plain object whose fields are checked one by one.
  const o = out as Record<string, unknown>;
  const data = o.data;
  if (!(data instanceof Uint16Array) || !(data.buffer instanceof ArrayBuffer)) return null;
  const width = num(o.width);
  const height = num(o.height);
  const colors = num(o.colors) || 3;
  if (width < 2 || height < 2 || data.length < width * height * colors) return null;
  return { width, height, colors, data: new Uint16Array(data.buffer, data.byteOffset, data.length) };
}

/** A LibRaw instance in its own worker. */
export class LibRawWorker implements LibRawSession {
  private readonly worker: Worker;
  private chain: Promise<unknown> = Promise.resolve();
  private next = 0;
  /** Fails the call the worker has, when the session ends under it. */
  private failPending: ((e: Error) => void) | null = null;
  private ended = false;

  constructor(url: string) {
    this.worker = new Worker(url, { type: "module" });
  }

  private call(fn: string, args: unknown[], transfer: Transferable[] = []): Promise<unknown> {
    const run = () =>
      new Promise<unknown>((resolve, reject) => {
        if (this.ended) {
          reject(ended());
          return;
        }
        const id = ++this.next;
        this.failPending = reject;
        const settle = (answer: () => void) => {
          this.failPending = null;
          answer();
        };
        this.worker.onmessage = ({ data }: MessageEvent<Reply>) =>
          settle(() => {
            if (!data?.error) resolve(data?.out);
            else reject(mayPass(data.error) ? transientError(`LibRaw: ${data.error}`) : new Error(`LibRaw: ${data.error}`));
          });
        this.worker.onerror = (e) => settle(() => reject(transientError(e.message || "the LibRaw worker failed")));
        this.worker.postMessage({ id, fn, args }, transfer);
      });
    const result = this.chain.then(run, run);
    this.chain = result.catch(() => undefined);
    return result;
  }

  async open(bytes: Uint8Array<ArrayBuffer>, settings: MosaicSettings): Promise<void> {
    await this.call("open", [bytes, settings], [bytes.buffer]);
  }

  metadata(): Promise<unknown> {
    return this.call("metadata", [true]);
  }

  async image(): Promise<LibRawImage | null> {
    return imageOf(await this.call("imageData", []));
  }

  /** Ends the worker at once, its wasm memory with it; the call it has and
   *  any after fail with an AbortError. */
  dispose(): void {
    if (this.ended) return;
    this.ended = true;
    this.worker.terminate();
    this.failPending?.(ended());
    this.failPending = null;
  }
}
