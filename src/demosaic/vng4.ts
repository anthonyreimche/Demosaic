// Demosaic, a Safelight extension (GPL-3.0-or-later).
// VNG4, ported from RawTherapee 5.13 (rtengine/vng4_demosaic_RT.cc, scalar
// path) and the border fill it runs after (demosaic_algos.cc
// border_interpolate): Dave Coffin's dcraw variable number of gradients on
// four colours (the second green its own), optimized for speed by Ingo
// Weyrich; GPL-3.0-or-later. Every operation is rounded to float in
// RawTherapee's order.
//
// RawTherapee keeps a four-channel copy of the image after its first, linear
// interpolation; only the two green channels of it are ever read again, and
// only from the row before to the row after the one being interpolated, so
// they are kept here for four rows at a time.

import type { Cfa } from "../mosaic";
import { borderInterpolate } from "./border";
import type { Mosaic, Planes } from "./types";

const f = Math.fround;

/** dcraw's four-colour filter word for the pattern, as RawImage::set_prefilters
 *  leaves it in `prefilters`: the green sharing a row with blue is colour 3. */
function prefiltersOf(cfa: Cfa): number {
  let filters = 0;
  for (let row = 0; row < 8; row++) for (let col = 0; col < 2; col++) filters |= cfa[(row & 1) * 2 + col] << (2 * (row * 2 + col));
  filters |= (((filters >>> 2) & 0x22222222) | ((filters << 2) & 0x88888888)) & (filters << 1);
  return filters >>> 0;
}

/** The first, linear interpolation of greens 1 and 3 at one filter position:
 *  for each, nothing where the pixel has that green itself, else the
 *  neighbours of that colour (offsets into the mosaic), their weights and
 *  1 / the weights' sum. */
interface LinearGreen {
  own: boolean;
  offsets: Int32Array;
  weights: Float64Array;
  scale: number;
}

interface Phase {
  /** The four-colour colour: 0 red, 1 and 3 green, 2 blue. */
  colour: number;
  green1: LinearGreen;
  green3: LinearGreen;
}

function phaseOf(prefilters: number, width: number, row: number, col: number): Phase {
  const fc = (r: number, c: number) => (prefilters >>> ((((r << 1) & 14) + (c & 1)) << 1)) & 3;
  const colour = fc(row, col);
  const linear = (green: number): LinearGreen => {
    const offsets: number[] = [];
    const weights: number[] = [];
    let sum = 0;
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        const shift = (y === 0 ? 1 : 0) + (x === 0 ? 1 : 0);
        if (shift === 2 || fc(row + y, col + x) !== green) continue;
        offsets.push(width * y + x);
        weights.push(1 << shift);
        sum += 1 << shift;
      }
    }
    return { own: colour === green, offsets: Int32Array.from(offsets), weights: Float64Array.from(weights), scale: f(1 / sum) };
  };
  return { colour, green1: linear(1), green3: linear(3) };
}

/** Row `row` of greens 1 and 3 after the linear interpolation, into the
 *  rings' slot for it: interpolated inside the outer pixel, elsewhere the
 *  pixel's own sample where it has that green and 0 where not. */
function linearRow(data: Float32Array, width: number, height: number, row: number, phases: Phase[], ring1: Float32Array, ring3: Float32Array): void {
  const slot = (row & 3) * width;
  const inside = row > 0 && row < height - 1;
  for (let parity = 0; parity < 2; parity++) {
    const ph = phases[(row & 7) * 2 + parity];
    for (let k = 0; k < 2; k++) {
      const ring = k === 0 ? ring1 : ring3;
      const { own, offsets, weights, scale } = k === 0 ? ph.green1 : ph.green3;
      if (own) {
        for (let col = parity; col < width; col += 2) ring[slot + col] = data[row * width + col];
        continue;
      }
      const n = offsets.length;
      for (let col = parity; col < width; col += 2) {
        if (!inside || col === 0 || col === width - 1) {
          ring[slot + col] = 0;
          continue;
        }
        const p = row * width + col;
        let sum = 0;
        for (let i = 0; i < n; i++) sum = f(sum + data[p + offsets[i]] * weights[i]);
        ring[slot + col] = sum * scale;
      }
    }
  }
}

/** What a neighbour adds to the green sum: the other green at a green
 *  pixel, both greens at red and blue. */
const neighbourGreen = (isGreen: boolean, other: Float32Array, ring1: Float32Array, ring3: Float32Array, i: number): number =>
  isGreen ? other[i] : f(ring1[i] + ring3[i]);

/** Row `row` of green by the gradients, columns 2 to width - 3.
 *
 *  The gradients are dcraw's 64-term table as RawTherapee builds it from the
 *  four-colour pattern. On a Bayer pattern a term survives exactly when both
 *  its steps are even, the same 32 at every pixel, and every direction has a
 *  same-colour sample two pixels away; they are written out here in the
 *  table's order, gradient g in direction g of N W, N, N E, E, S E, S, S W, W. */
function gradientRow(data: Float32Array, width: number, row: number, phases: Phase[], ring1: Float32Array, ring3: Float32Array, green: Float32Array): void {
  const up = ((row - 1) & 3) * width;
  const here = (row & 3) * width;
  const down = ((row + 1) & 3) * width;
  for (let parity = 0; parity < 2; parity++) {
    const { colour } = phases[(row & 7) * 2 + parity];
    const isGreen = (colour & 1) === 1;
    const other = colour === 1 ? ring3 : ring1;
    for (let col = 2 + parity; col < width - 2; col += 2) {
      const p = row * width + col;
      const n2 = p - 2 * width, n1 = p - width, s1 = p + width, s2 = p + 2 * width;
      let g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0;
      let d: number;
      g0 = f(g0 + f(Math.abs(f(data[n2 - 2] - data[p])) * 2));
      g1 = f(g1 + Math.abs(f(data[n2 - 1] - data[p - 1])));
      g0 = f(g0 + f(Math.abs(f(data[n2 - 1] - data[p + 1])) * 2));
      g1 = f(g1 + f(Math.abs(f(data[n2] - data[p])) * 2));
      g2 = f(g2 + f(Math.abs(f(data[n2 + 1] - data[p - 1])) * 2));
      g1 = f(g1 + Math.abs(f(data[n2 + 1] - data[p + 1])));
      g2 = f(g2 + f(Math.abs(f(data[n2 + 2] - data[p])) * 2));
      g7 = f(g7 + Math.abs(f(data[n1 - 2] - data[n1])));
      g0 = f(g0 + f(Math.abs(f(data[n1 - 2] - data[s1])) * 2));
      d = Math.abs(f(data[n1 - 1] - data[n1 + 1]));
      g3 = f(g3 + d);
      g7 = f(g7 + d);
      d = Math.abs(f(data[n1 - 1] - data[s1 - 1]));
      g1 = f(g1 + d);
      g5 = f(g5 + d);
      d = f(Math.abs(f(data[n1 - 1] - data[s1 + 1])) * 2);
      g0 = f(g0 + d);
      g4 = f(g4 + d);
      g3 = f(g3 + Math.abs(f(data[n1] - data[n1 + 2])));
      g6 = f(g6 + f(Math.abs(f(data[n1] - data[s1 - 2])) * 2));
      d = f(Math.abs(f(data[n1] - data[s1])) * 2);
      g1 = f(g1 + d);
      g5 = f(g5 + d);
      g4 = f(g4 + f(Math.abs(f(data[n1] - data[s1 + 2])) * 2));
      d = f(Math.abs(f(data[n1 + 1] - data[s1 - 1])) * 2);
      g2 = f(g2 + d);
      g6 = f(g6 + d);
      d = Math.abs(f(data[n1 + 1] - data[s1 + 1]));
      g1 = f(g1 + d);
      g5 = f(g5 + d);
      g2 = f(g2 + f(Math.abs(f(data[n1 + 2] - data[s1])) * 2));
      g7 = f(g7 + f(Math.abs(f(data[p - 2] - data[p])) * 2));
      d = f(Math.abs(f(data[p - 1] - data[p + 1])) * 2);
      g3 = f(g3 + d);
      g7 = f(g7 + d);
      g5 = f(g5 + Math.abs(f(data[p - 1] - data[s2 - 1])));
      g4 = f(g4 + f(Math.abs(f(data[p - 1] - data[s2 + 1])) * 2));
      g3 = f(g3 + f(Math.abs(f(data[p] - data[p + 2])) * 2));
      g6 = f(g6 + f(Math.abs(f(data[p] - data[s2 - 2])) * 2));
      g5 = f(g5 + f(Math.abs(f(data[p] - data[s2])) * 2));
      g4 = f(g4 + f(Math.abs(f(data[p] - data[s2 + 2])) * 2));
      g6 = f(g6 + f(Math.abs(f(data[p + 1] - data[s2 - 1])) * 2));
      g5 = f(g5 + Math.abs(f(data[p + 1] - data[s2 + 1])));
      g7 = f(g7 + Math.abs(f(data[s1 - 2] - data[s1])));
      d = Math.abs(f(data[s1 - 1] - data[s1 + 1]));
      g3 = f(g3 + d);
      g7 = f(g7 + d);
      g3 = f(g3 + Math.abs(f(data[s1] - data[s1 + 2])));

      const lo = Math.min(g0, g1, g2, g3, g4, g5, g6, g7);
      const hi = Math.max(g0, g1, g2, g3, g4, g5, g6, g7);
      const thold = f(lo + f(hi * 0.5));
      const greenval = data[p];
      let sum0 = 0;
      let sum1 = 0;
      let num = 0;
      if (g0 <= thold) {
        sum0 = f(sum0 + f(greenval + data[n2 - 2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, up + col - 1));
        num++;
      }
      if (g1 <= thold) {
        sum0 = f(sum0 + f(greenval + data[n2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, up + col));
        num++;
      }
      if (g2 <= thold) {
        sum0 = f(sum0 + f(greenval + data[n2 + 2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, up + col + 1));
        num++;
      }
      if (g3 <= thold) {
        sum0 = f(sum0 + f(greenval + data[p + 2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, here + col + 1));
        num++;
      }
      if (g4 <= thold) {
        sum0 = f(sum0 + f(greenval + data[s2 + 2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, down + col + 1));
        num++;
      }
      if (g5 <= thold) {
        sum0 = f(sum0 + f(greenval + data[s2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, down + col));
        num++;
      }
      if (g6 <= thold) {
        sum0 = f(sum0 + f(greenval + data[s2 - 2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, down + col - 1));
        num++;
      }
      if (g7 <= thold) {
        sum0 = f(sum0 + f(greenval + data[p - 2]));
        sum1 = f(sum1 + neighbourGreen(isGreen, other, ring1, ring3, here + col - 1));
        num++;
      }
      if (isGreen) sum0 = f(sum0 * 0.5);
      const v = f(greenval + f(f(sum1 - sum0) / (2 * num)));
      green[p] = v > 0 ? v : 0;
    }
  }
}

/** vng4interpolate_row_redblue: red and blue of row `i`, columns 3 to width - 4. */
function redBlueRow(data: Float32Array, width: number, cfa: Cfa, i: number, out: Planes): void {
  const phase = (i & 1) << 1;
  const rowHasBlue = cfa[phase] === 2 || cfa[phase | 1] === 2;
  const ar = rowHasBlue ? out.blue : out.red;
  const ab = rowHasBlue ? out.red : out.blue;
  const g = out.green;
  const up = (i - 1) * width;
  const here = i * width;
  const down = (i + 1) * width;
  for (let j = 3; j < width - 3; j++) {
    const p = here + j;
    if (cfa[phase | (j & 1)] !== 1) {
      ar[p] = data[p];
      const left = f(f(f(data[up + j - 1] - g[up + j - 1]) + data[down + j - 1]) - g[down + j - 1]);
      const right = f(f(f(data[up + j + 1] - g[up + j + 1]) + data[down + j + 1]) - g[down + j + 1]);
      const v = f(g[p] + f(f(left + right) * 0.25));
      ab[p] = v > 0 ? v : 0;
    } else {
      const h = f(g[p] + f(f(f(f(data[p - 1] - g[p - 1]) + data[p + 1]) - g[p + 1]) / 2));
      ar[p] = h > 0 ? h : 0;
      const v = f(g[p] + f(f(f(f(data[up + j] - g[up + j]) + data[down + j]) - g[down + j]) / 2));
      ab[p] = v > 0 ? v : 0;
    }
  }
}

/** Demosaics `mosaic` into `out`. */
export function vng4(mosaic: Mosaic, out: Planes): void {
  const { width, height, cfa, data } = mosaic;
  const prefilters = prefiltersOf(cfa);
  const phases: Phase[] = [];
  for (let row = 0; row < 8; row++) for (let col = 0; col < 2; col++) phases.push(phaseOf(prefilters, width, row, col));

  const ring1 = new Float32Array(4 * width);
  const ring3 = new Float32Array(4 * width);
  for (let row = 1; row < Math.min(3, height - 1); row++) linearRow(data, width, height, row, phases, ring1, ring3);
  for (let row = 2; row < height - 2; row++) {
    linearRow(data, width, height, row + 1, phases, ring1, ring3);
    gradientRow(data, width, row, phases, ring1, ring3, out.green);
    if (row - 1 > 2) redBlueRow(data, width, cfa, row - 1, out);
  }
  borderInterpolate(mosaic, 3, out);
}
