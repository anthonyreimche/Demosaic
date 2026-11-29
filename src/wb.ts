// Demosaic, a Safelight extension (GPL-3.0-or-later).
// RawTherapee's automatic pre-demosaic white balance (rawimage.cc
// get_colorsCoeff, its default "Preprocess WB: Auto"): each colour's mean over
// 8x8 blocks that hold no sample near black or white. RawTherapee scales its
// raw data by it before it demosaics, so the ports demosaic in that scale too.
// The image is delivered at the as-shot white balance all the same.

import { colourAt, type Cfa } from "./mosaic";

// RawTherapee's margins, in the sensor's own units.
const BLACK_MARGIN = 8;
const WHITE_MARGIN = 25;

/** Each colour filter position's sum and count over the usable 8x8 blocks. */
export interface BlockSums {
  sum: [number, number, number, number];
  count: [number, number, number, number];
}

/** The usable blocks' sums over rows `start` to `end` of `samples` (black at
 *  0, white at 65535, `width` wide). `start` is a multiple of 8, so blocks are
 *  the whole image's. `unitsPerLevel`: how many of the samples' units one
 *  sensor level is, so the margins stay the sensor's. */
export function blockSums(samples: Float32Array, width: number, start: number, end: number, unitsPerLevel: number): BlockSums {
  const low = BLACK_MARGIN * unitsPerLevel;
  const high = 65535 - WHITE_MARGIN * unitsPerLevel;
  const sum: BlockSums["sum"] = [0, 0, 0, 0];
  const count: BlockSums["count"] = [0, 0, 0, 0];
  const block = [0, 0, 0, 0];
  const blockCount = [0, 0, 0, 0];
  for (let row = start; row < end; row += 8) {
    const yMax = Math.min(row + 8, end);
    for (let col = 0; col < width; col += 8) {
      const xMax = Math.min(col + 8, width);
      block.fill(0);
      blockCount.fill(0);
      let usable = true;
      for (let y = row; y < yMax && usable; y++) {
        for (let x = col; x < xMax; x++) {
          const v = samples[y * width + x];
          if (v > high || v < low) {
            usable = false;
            break;
          }
          const p = ((y & 1) << 1) | (x & 1);
          block[p] += v;
          blockCount[p]++;
        }
      }
      if (!usable) continue;
      for (let p = 0; p < 4; p++) {
        sum[p] += block[p];
        count[p] += blockCount[p];
      }
    }
  }
  return { sum, count };
}

/** Sums of bands added up. */
export function addSums(parts: readonly BlockSums[]): BlockSums {
  const total: BlockSums = { sum: [0, 0, 0, 0], count: [0, 0, 0, 0] };
  for (const part of parts) {
    for (let p = 0; p < 4; p++) {
      total.sum[p] += part.sum[p];
      total.count[p] += part.count[p];
    }
  }
  return total;
}

/** Red, green, blue multipliers from the blocks' sums, or null where a
 *  colour had no usable block. */
export function multipliersOf({ sum, count }: BlockSums, cfa: Cfa): [number, number, number] | null {
  const byColour = [0, 0, 0];
  const greens: number[] = [];
  for (let p = 0; p < 4; p++) {
    if (sum[p] <= 0) return null;
    const m = count[p] / sum[p];
    const colour = colourAt(cfa, p >> 1, p & 1);
    if (colour === 1) greens.push(m);
    else byColour[colour] = m;
  }
  byColour[1] = (greens[0] + greens[1]) / 2;
  return [byColour[0], byColour[1], byColour[2]];
}

/** Red, green, blue multipliers for the whole of `samples`, or null where a
 *  colour had no usable block. */
export function autoMultipliers(samples: Float32Array, cfa: Cfa, width: number, height: number, unitsPerLevel: number): [number, number, number] | null {
  return multipliersOf(blockSums(samples, width, 0, height, unitsPerLevel), cfa);
}

/** Scales rows `start` to `end` of `samples` in place by `mul` normalized to
 *  its largest, by colour. */
export function scaleByColour(samples: Float32Array, cfa: Cfa, width: number, start: number, end: number, mul: readonly [number, number, number]): void {
  const max = Math.max(...mul);
  const scale = cfa.map((c) => mul[c] / max);
  for (let row = start; row < end; row++) {
    const s0 = scale[(row & 1) << 1];
    const s1 = scale[((row & 1) << 1) | 1];
    for (let col = 0, i = row * width; col < width; col += 2, i += 2) {
      samples[i] *= s0;
      if (col + 1 < width) samples[i + 1] *= s1;
    }
  }
}
