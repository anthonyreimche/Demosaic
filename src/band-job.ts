// Demosaic, a Safelight extension (GPL-3.0-or-later).
// One worker's share of a decode split across workers (pool.ts). The image's
// samples, planes and contrast mask live in shared memory; each request names
// a band of rows (or, for the mask's column blur, of columns) to work on, and
// touches only those of what it writes. The lead worker also makes the shared
// copy of LibRaw's output, the dual methods' threshold (Auto's needs the whole
// image) and the finished image.

import { demosaicBand, HALO, mosaicOfRows, reachOf, TILE_ROWS, type Band } from "./bands";
import { blendFlat } from "./demosaic/blend-planes";
import { blendEdges, blendRows, maskThreshold } from "./demosaic/dual";
import { blurColumns, blurRows } from "./demosaic/gauss";
import { rgbToL } from "./demosaic/luminance";
import { planesOf, type Planes } from "./demosaic/types";
import { vng4 } from "./demosaic/vng4";
import { finishImage, interleave } from "./finish";
import { samplesOf, type Cfa, type LibRawImage } from "./mosaic";
import type { DemosaicOptions } from "./options";
import { blockSums, scaleByColour, type BlockSums } from "./wb";

/** What every worker of a decode shares. */
export interface SharedFrame {
  image: LibRawImage<ArrayBufferLike>;
  cfa: Cfa;
  unitsPerLevel: number;
  options: DemosaicOptions;
  samples: Float32Array;
  planes: Planes;
  /** Set with the pre-demosaic multipliers (the "scale" request). */
  clipGain: number;
  /** The dual methods' luminance and contrast mask. */
  luminance: Float32Array | null;
  mask: Float32Array | null;
}

/** The sigma of the blur buildBlendMask runs on its mask. */
const MASK_SIGMA = 2.0;

export interface FinishRequest {
  mul: [number, number, number];
  rgbCam: number[];
  gains: [number, number, number];
  gain: number;
}

export type BandRequest =
  | { op: "share"; data: Uint16Array<ArrayBuffer> }
  | { op: "init"; frame: SharedFrame }
  | { op: "samples"; band: Band }
  | { op: "scale"; band: Band; mul: [number, number, number] }
  | { op: "demosaic"; band: Band }
  | { op: "luminance"; band: Band }
  | { op: "threshold"; threshold: number; auto: boolean }
  | { op: "contrast"; band: Band; threshold: number }
  | { op: "edges" }
  | { op: "blurRows"; band: Band }
  | { op: "blurColumns"; columns: Band }
  | { op: "blend"; band: Band }
  | { op: "finish"; finish: FinishRequest };

export type BandReply =
  | { op: "shared"; data: Uint16Array }
  | { op: "sums"; sums: BlockSums }
  | { op: "done" }
  | { op: "threshold"; threshold: number }
  | { op: "finished"; data: Float32Array<ArrayBuffer> }
  | { op: "error"; error: string; transient: boolean };

/** A copy of `data` in memory every worker can read. */
export function sharedCopy(data: Uint16Array): Uint16Array {
  const copy = new Uint16Array(new SharedArrayBuffer(data.byteLength));
  copy.set(data);
  return copy;
}

/** A worker's state across one decode's requests. */
export class BandWorker {
  private frame: SharedFrame | null = null;

  private get shared(): SharedFrame {
    if (!this.frame) throw new Error("the worker was asked to work before it was given the image");
    return this.frame;
  }

  handle(request: BandRequest): BandReply {
    switch (request.op) {
      case "share":
        return { op: "shared", data: sharedCopy(request.data) };
      case "init":
        this.frame = request.frame;
        return { op: "done" };
      case "samples": {
        const f = this.shared;
        const { width } = f.image;
        samplesOf(f.image, f.cfa, f.samples, request.band.start, request.band.end);
        return { op: "sums", sums: blockSums(f.samples, width, request.band.start, request.band.end, f.unitsPerLevel) };
      }
      case "scale": {
        const f = this.shared;
        scaleByColour(f.samples, f.cfa, f.image.width, request.band.start, request.band.end, request.mul);
        f.clipGain = Math.max(...request.mul) / Math.min(...request.mul);
        return { op: "done" };
      }
      case "demosaic": {
        const f = this.shared;
        demosaicBand(f.samples, f.image.width, f.image.height, f.cfa, f.clipGain, request.band, f.options, f.planes);
        return { op: "done" };
      }
      case "luminance": {
        const { planes, image } = this.shared;
        const from = request.band.start * image.width;
        const to = request.band.end * image.width;
        rgbToL(planes.red.subarray(from, to), planes.green.subarray(from, to), planes.blue.subarray(from, to), this.luminance.subarray(from, to));
        return { op: "done" };
      }
      case "threshold": {
        const { width, height } = this.shared.image;
        return { op: "threshold", threshold: maskThreshold(this.luminance, width, height, request.threshold, request.auto) };
      }
      case "contrast": {
        const { width, height } = this.shared.image;
        const { band, threshold } = request;
        if (threshold === 0) this.mask.fill(1, band.start * width, band.end * width);
        else blendRows(this.luminance, this.mask, width, height, threshold, band.start, band.end);
        return { op: "done" };
      }
      case "edges":
        blendEdges(this.mask, this.shared.image.width, this.shared.image.height);
        return { op: "done" };
      case "blurRows":
        blurRows(this.mask, this.shared.image.width, request.band.start, request.band.end, MASK_SIGMA);
        return { op: "done" };
      case "blurColumns": {
        const { width, height } = this.shared.image;
        blurColumns(this.mask, width, height, request.columns.start, request.columns.end, MASK_SIGMA);
        return { op: "done" };
      }
      case "blend":
        this.blend(request.band);
        return { op: "done" };
      case "finish":
        return { op: "finished", data: this.finish(request.finish) };
    }
  }

  private get luminance(): Float32Array {
    const { luminance } = this.shared;
    if (!luminance) throw new Error("the worker was asked for the contrast mask of a method without one");
    return luminance;
  }

  private get mask(): Float32Array {
    const { mask } = this.shared;
    if (!mask) throw new Error("the worker was asked for the contrast mask of a method without one");
    return mask;
  }

  /** VNG4 over the band and its halo, blended into the band's rows by the mask. */
  private blend(band: Band): void {
    const f = this.shared;
    const mask = this.mask;
    const { width, height } = f.image;
    const rows = reachOf(band, height, HALO.vng4, TILE_ROWS.vng4);
    const flat = planesOf(width, rows.end - rows.start);
    vng4(mosaicOfRows(f.samples, width, f.cfa, f.clipGain, rows), flat);
    blendFlat(f.planes, flat, mask, band.start * width, band.end * width, rows.start * width);
  }

  private finish({ mul, rgbCam, gains, gain }: FinishRequest): Float32Array<ArrayBuffer> {
    const { red, green, blue } = this.shared.planes;
    const data = interleave(red, green, blue);
    finishImage(data, mul, rgbCam, gains, gain);
    return data;
  }
}
