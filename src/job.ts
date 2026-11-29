// Demosaic, a Safelight extension (GPL-3.0-or-later).
// One decode's pixel work, as the decode worker runs it: LibRaw's output
// taken back to linear, scaled by RawTherapee's pre-demosaic white balance,
// demosaiced (or, at half size, used as LibRaw binned it) and finished to
// linear Rec. 709. Nothing here runs on the page.

import { demosaic } from "./demosaic";
import { finishImage, interleave } from "./finish";
import { rgbaOf, samplesOf, type Cfa, type LibRawImage } from "./mosaic";
import type { DemosaicOptions } from "./options";
import { autoMultipliers, scaleByColour } from "./wb";

export interface DecodeJob {
  image: LibRawImage;
  /** LibRaw binned the image (half size): nothing to demosaic. */
  binned: boolean;
  cfa: Cfa;
  /** How many of the samples' units one sensor level is. */
  unitsPerLevel: number;
  options: DemosaicOptions;
  /** The multipliers the image is delivered at: red, green, blue. */
  mul: [number, number, number];
  /** Camera to linear Rec. 709, row-major 3x3. */
  rgbCam: number[];
  /** Made up for a Fujifilm DR mode: 2^-bias. */
  gain: number;
}

export interface DecodeOutput {
  data: Float32Array<ArrayBuffer>;
  width: number;
  height: number;
  /** The contrast threshold a dual method used, 0 to 100. */
  threshold?: number;
}

/** `transient`: the failure may pass (memory ran out). */
export type DecodeReply = { output: DecodeOutput } | { error: string; transient: boolean };

/** Per channel, from the scale the image was demosaiced in (`demosaiced`,
 *  normalized to its largest) to the delivered one. */
export function channelGains(demosaiced: readonly [number, number, number], delivered: readonly [number, number, number]): [number, number, number] {
  const maxIn = Math.max(...demosaiced);
  const maxOut = Math.max(...delivered);
  const g = (c: number) => (delivered[c] / maxOut) / (demosaiced[c] / maxIn);
  return [g(0), g(1), g(2)];
}

export function runJob(job: DecodeJob): DecodeOutput {
  const { image, cfa } = job;
  const { width, height } = image;
  if (job.binned) {
    const data = rgbaOf(image);
    finishImage(data, job.mul, job.rgbCam, channelGains([1, 1, 1], job.mul), job.gain);
    return { data, width, height };
  }
  const samples = samplesOf(image, cfa);
  const pre = autoMultipliers(samples, cfa, width, height, job.unitsPerLevel) ?? job.mul;
  scaleByColour(samples, cfa, width, 0, height, pre);
  const clipGain = Math.max(...pre) / Math.min(...pre);
  const { planes, threshold } = demosaic({ width, height, cfa, data: samples, clipGain }, job.options);
  const data = interleave(planes.red, planes.green, planes.blue);
  finishImage(data, job.mul, job.rgbCam, channelGains(pre, job.mul), job.gain);
  return { data, width, height, ...(threshold !== undefined ? { threshold } : {}) };
}
