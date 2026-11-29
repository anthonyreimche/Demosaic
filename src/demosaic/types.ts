// Demosaic, a Safelight extension (GPL-3.0-or-later).
// What every demosaic port reads and writes, in RawTherapee's layout: the raw
// data as one plane, the result as one plane a colour.

import type { Cfa } from "../mosaic";

/** One sample a pixel, row-major, in RawTherapee's raw scale: black at 0,
 *  white at 65535 times the colour's pre-demosaic multiplier over the largest. */
export interface Mosaic {
  width: number;
  height: number;
  cfa: Cfa;
  data: Float32Array;
  /** RawTherapee's initialGain: the largest pre-demosaic multiplier over the
   *  smallest. AMaZE takes samples past 65535 / clipGain as clipped. */
  clipGain: number;
}

/** Red, green and blue planes, each `width` x `height`, row-major. */
export interface Planes {
  red: Float32Array;
  green: Float32Array;
  blue: Float32Array;
}

export function planesOf(width: number, height: number): Planes {
  const n = width * height;
  return { red: new Float32Array(n), green: new Float32Array(n), blue: new Float32Array(n) };
}
