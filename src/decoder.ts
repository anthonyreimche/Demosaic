// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The decoder Safelight calls for its RAW formats: Bayer files are
// demosaiced with the chosen method, any other file is answered with null (or
// turned down by accepts) so Safelight's own decoder reads it.

import { cameraDetails, greenOne, type CameraDetails } from "./camera";
import { classified, transientError } from "./errors";
import type { DecodeJob, DecodeOutput } from "./job";
import { mosaicSettings, type LibRawSession } from "./libraw";
import { isMosaic, type LibRawImage } from "./mosaic";
import type { DemosaicOptions } from "./options";
import { DECODER_EXTENSIONS } from "./placement";
import { isNonBayerRaf } from "./raf";
import type { DecodedImageResult, ImageAcceptRequest, ImageDecodeRequest, ImageDecoderContribution } from "./safelight";

export const DECODER_ID = "demosaic";

/** Past this, the float RGBA output alone would pass 1 GB. */
export const MAX_PIXELS = 64_000_000;

export interface DecoderRuntime {
  libraw(): LibRawSession;
  /** Runs the pixel work off the page, with fewer workers for `background`
   *  work; rejects with an AbortError when `signal` fires. */
  run(job: DecodeJob, signal: AbortSignal, background: boolean): Promise<DecodeOutput>;
}

function abortError(): DOMException {
  return new DOMException("The decode was no longer needed.", "AbortError");
}

function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) throw abortError();
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// LibRaw's metadata, crossing from its worker: a plain object read field by field.
const recordOf = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

/** The visible area LibRaw reports, which libraw-wasm gives already turned
 *  for a portrait flip, set the way `image` lies. */
function frameSize(meta: unknown, image: LibRawImage): { width: number; height: number } {
  const m = recordOf(meta);
  const w = num(m.width);
  const h = num(m.height);
  return w > h === image.width > image.height ? { width: w, height: h } : { width: h, height: w };
}

interface Read {
  camera: CameraDetails;
  image: LibRawImage;
  binned: boolean;
  frame: { width: number; height: number };
}

/** Runs `read` with a LibRaw session that ends when it does, or at once when
 *  Safelight gives up on the decode, the call in progress failing with it. */
async function withLibRaw<T>(runtime: DecoderRuntime, signal: AbortSignal, read: (lr: LibRawSession) => Promise<T>): Promise<T> {
  checkAbort(signal);
  let lr: LibRawSession;
  try {
    lr = runtime.libraw();
  } catch (e) {
    throw transientError(`LibRaw didn't start: ${e instanceof Error ? e.message : String(e)}`);
  }
  const end = () => lr.dispose();
  signal.addEventListener("abort", end, { once: true });
  try {
    return await read(lr);
  } catch (e) {
    if (signal.aborted) throw abortError();
    throw e;
  } finally {
    signal.removeEventListener("abort", end);
    lr.dispose();
  }
}

/** The file's mosaic (or LibRaw's half-size binning of it, when `request`
 *  needs no more), or null for a file this decoder leaves to Safelight's. */
async function readFile(lr: LibRawSession, file: Blob, request: ImageDecodeRequest): Promise<Read | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  checkAbort(request.signal);
  const target = request.fullSize ? undefined : request.targetEdge;
  // A reduced decode is known only once the header is read, and opening at
  // half size needs the bytes again: the first open gets a copy.
  await lr.open(target === undefined ? bytes : bytes.slice(), mosaicSettings(false));
  const meta = await lr.metadata();
  const camera = cameraDetails(meta);
  if (!camera) return null;
  const w = num(recordOf(meta).width);
  const h = num(recordOf(meta).height);
  if (w * h > MAX_PIXELS || w < 2 || h < 2) return null;
  const binned = target !== undefined && target <= Math.floor(Math.max(w, h) / 2);
  if (binned) await lr.open(bytes, mosaicSettings(true));
  checkAbort(request.signal);
  const image = await lr.image();
  if (!image) return null;
  if (!binned && !isMosaic(image, camera.cfa)) return null;
  return { camera, image, binned, frame: frameSize(meta, image) };
}

/** The decoder for the demosaic `options` describe, filed under `version`. */
export function demosaicDecoder(options: DemosaicOptions, version: string, runtime: DecoderRuntime): ImageDecoderContribution {
  async function decodeFile(file: Blob, request: ImageDecodeRequest): Promise<DecodedImageResult | null> {
    const read = await withLibRaw(runtime, request.signal, (lr) => readFile(lr, file, request));
    if (!read) return null;
    checkAbort(request.signal);
    const { camera, image, binned, frame } = read;
    const mul = request.asShotMultipliers ? ([...request.asShotMultipliers] as [number, number, number]) : camera.mul;
    const output = await runtime.run(
      {
        image,
        binned,
        cfa: camera.cfa,
        unitsPerLevel: camera.unitsPerLevel,
        options,
        mul,
        rgbCam: camera.rgbCam,
        gain: 2 ** -camera.exposureBias,
      },
      request.signal,
      request.background,
    );
    return {
      kind: "linear",
      width: output.width,
      height: output.height,
      data: output.data,
      oriented: false,
      asShotMultipliers: greenOne(mul),
      ...(camera.exposureBias ? { rawExposureBias: camera.exposureBias } : {}),
      ...(binned ? { sourceWidth: frame.width, sourceHeight: frame.height } : {}),
    };
  }

  return {
    id: DECODER_ID,
    label: "Demosaic",
    version,
    extensions: DECODER_EXTENSIONS,
    // From the file's header alone, so Safelight may remember the answer.
    async accepts(file: Blob, request: ImageAcceptRequest): Promise<boolean> {
      return !(/\.raf$/i.test(request.name) && (await isNonBayerRaf(file)));
    },
    async decode(file: Blob, request: ImageDecodeRequest): Promise<DecodedImageResult | null> {
      try {
        return await decodeFile(file, request);
      } catch (e) {
        throw classified(e, "Demosaic");
      }
    },
  };
}
