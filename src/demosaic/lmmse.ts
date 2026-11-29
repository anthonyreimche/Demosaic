// Demosaic, a Safelight extension (GPL-3.0-or-later).
// LMMSE demosaicing, ported from RawTherapee 5.13 (rtengine/lmmse_demosaic.cc,
// lmmse_interpolate_omp and refinement, scalar path): L. Zhang and X. Wu's
// directional linear minimum mean square-error estimation (IEEE Trans. on
// Image Processing 14, 2005), adapted to RawTherapee by Jacques Desmis, speed
// and memory by Ingo Weyrich. Copyright (c) 2004-2019 Gábor Horváth;
// GPL-3.0-or-later.
//
// RawTherapee works on five whole-image planes padded by 10 px of zeros. Here
// each of its passes runs a row at a time, a fixed number of rows behind the
// pass it reads, through rings of 16 padded rows: the same arithmetic in the
// same order on the same values, so the same result (its unfixed outer 10 px
// included) from a few megabytes instead of 20 bytes a pixel. Every float
// operation is rounded to single precision as RawTherapee's are.

import type { Cfa } from "../mosaic";
import type { Mosaic, Planes } from "./types";

const f = Math.fround;

/** RawTherapee's zero padding around the image. */
const BA = 10;
const RING = 16;
const MASK = RING - 1;

const LUT_SIZE = 65536;
const LUT_MAXS = LUT_SIZE - 2;
const CLIP_BELOW = 1;
const CLIP_ABOVE = 2;

const EPS = f(1e-7);
const LOWPASS = ((): number[] => {
  const h = [1, f(Math.exp(-1 / 8)), f(Math.exp(-4 / 8)), f(Math.exp(-9 / 8)), f(Math.exp(-16 / 8))];
  const hs = f(h[0] + f(2 * f(f(f(h[1] + h[2]) + h[3]) + h[4])));
  return h.map((x) => f(x / hs));
})();
const [H0, H1, H2, H3, H4] = LOWPASS;

const fc = (cfa: Cfa, r: number, c: number): number => cfa[((r & 1) << 1) | (c & 1)];
const minf = (a: number, b: number): number => (b < a ? b : a);
const maxf = (a: number, b: number): number => (a < b ? b : a);
const lim = (v: number, lo: number, hi: number): number => maxf(lo, minf(v, hi));
const median3 = (a0: number, a1: number, a2: number): number => maxf(minf(a0, a1), minf(a2, maxf(a0, a1)));
const sqd = (a: number, b: number): number => {
  const d = f(a - b);
  return f(d * d);
};

const xdivBits = new Float32Array(1);
const xdivInt = new Int32Array(xdivBits.buffer);
const TWO_M125 = 2 ** -125;
const FLT_MAX = 3.4028234663852886e38;

/** sleef's xdiv2f: one off the exponent field, which halves any float but
 *  zeros, subnormals, the smallest normals, infinities and NaNs. */
function xdiv2f(d: number): number {
  const a = d < 0 ? -d : d;
  if (a >= TWO_M125 && a <= FLT_MAX) return d * 0.5;
  if (d === 0) return d;
  xdivBits[0] = d;
  if (xdivInt[0] & 0x7fffffff) xdivInt[0] -= 1 << 23;
  return xdivBits[0];
}

/** RawTherapee's LUTf read at a float index: linear between entries, and
 *  past an unclipped end, the end segment extended. */
function lut(table: Float32Array, clip: number, index: number): number {
  let idx = index | 0;
  if (index < 0) {
    if (clip & CLIP_BELOW) return table[0];
    idx = 0;
  } else if (index > LUT_MAXS) {
    if (clip & CLIP_ABOVE) return table[LUT_SIZE - 1];
    idx = LUT_MAXS;
  }
  const diff = f(index - idx);
  const p1 = table[idx];
  const p2 = f(table[idx + 1] - p1);
  return f(p1 + f(p2 * diff));
}

let gammaTable: Float32Array | undefined;
let inverseTable: Float32Array | undefined;
let unitTable: Float32Array | undefined;
let identityTable: Float32Array | undefined;

/** Color::gammatab_24_17a: gamma24_17 of i / 65535. */
function gammaLut(): Float32Array {
  if (!gammaTable) {
    gammaTable = new Float32Array(LUT_SIZE);
    for (let i = 0; i < LUT_SIZE; i++) {
      const x = i / 65535;
      gammaTable[i] = x <= 0.001867 ? x * 17 : 1.044445 * Math.exp(Math.log(x) / 2.4) - 0.044445;
    }
  }
  return gammaTable;
}

/** Color::igammatab_24_17: 65535 igamma24_17 of i / 65535. */
function inverseLut(): Float32Array {
  if (!inverseTable) {
    inverseTable = new Float32Array(LUT_SIZE);
    for (let i = 0; i < LUT_SIZE; i++) {
      const x = i / 65535;
      inverseTable[i] = 65535 * (x <= 0.031746 ? x / 17 : Math.exp(Math.log((x + 0.044445) / 1.044445) * 2.4));
    }
  }
  return inverseTable;
}

/** makeIdentity(65535.f): i / 65535. */
function unitLut(): Float32Array {
  if (!unitTable) {
    unitTable = new Float32Array(LUT_SIZE);
    for (let i = 0; i < LUT_SIZE; i++) unitTable[i] = f(i / 65535);
  }
  return unitTable;
}

/** makeIdentity(): i. */
function identityLut(): Float32Array {
  if (!identityTable) {
    identityTable = new Float32Array(LUT_SIZE);
    for (let i = 0; i < LUT_SIZE; i++) identityTable[i] = i;
  }
  return identityTable;
}

/** estimate's result: the estimate and its variance. */
const estimated = new Float64Array(2);

/** One direction's LMMSE estimate from nine low-passed differences in `l`
 *  and the raw differences in `d` under them, at offsets `o1` to `o9`. */
function estimate(l: Float32Array, d: Float32Array, o1: number, o2: number, o3: number, o4: number, o5: number, o6: number, o7: number, o8: number, o9: number): void {
  const p1 = l[o1], p2 = l[o2], p3 = l[o3], p4 = l[o4], p5 = l[o5], p6 = l[o6], p7 = l[o7], p8 = l[o8], p9 = l[o9];
  const mu = f(f(f(f(f(f(f(f(f(p1 + p2) + p3) + p4) + p5) + p6) + p7) + p8) + p9) / 9);
  const vx = f(f(f(f(f(f(f(f(f(EPS + sqd(p1, mu)) + sqd(p2, mu)) + sqd(p3, mu)) + sqd(p4, mu)) + sqd(p5, mu)) + sqd(p6, mu)) + sqd(p7, mu)) + sqd(p8, mu)) + sqd(p9, mu));
  const vn = f(f(f(f(f(f(f(f(f(EPS + sqd(p1, d[o1])) + sqd(p2, d[o2])) + sqd(p3, d[o3])) + sqd(p4, d[o4])) + sqd(p5, d[o5])) + sqd(p6, d[o6])) + sqd(p7, d[o7])) + sqd(p8, d[o8])) + sqd(p9, d[o9]));
  const sum = f(vx + vn);
  estimated[0] = f(f(f(d[o5] * vx) + f(p5 * vn)) / sum);
  estimated[1] = f(f(vx * vn) / sum);
}

/** Everything the row passes share. Each ring holds 16 padded rows, row
 *  `rr` at (rr & 15) * cc1; `median` holds each median pass's medians of
 *  the two differences, for two rows. */
interface State {
  cfa: Cfa;
  width: number;
  height: number;
  data: Float32Array;
  rr1: number;
  cc1: number;
  gamTable: Float32Array;
  gamClip: number;
  /** The mosaic through the gamma table (RawTherapee's first qix[4]). */
  gam: Float32Array;
  /** G - R(B) horizontally and vertically (qix[0], qix[1] before the copy). */
  dh: Float32Array;
  dv: Float32Array;
  /** Those low-passed (qix[2], qix[3]). */
  lh: Float32Array;
  lv: Float32Array;
  /** One row of the interpolated G - R(B) (qix[4] at R and B). */
  diff: Float32Array;
  /** The result, still in gamma (qix[0..2] after the copy). */
  rgb: [Float32Array, Float32Array, Float32Array];
  median: { r: Float32Array; b: Float32Array }[];
  /** One row of sorted column triples for the medians. */
  low: Float32Array;
  middle: Float32Array;
  high: Float32Array;
}

const slot = (s: State, rr: number): number => (rr & MASK) * s.cc1;

function gammaRow(s: State, rr: number): void {
  const { gam, cc1, height, width, data, gamTable, gamClip } = s;
  const base = slot(s, rr);
  gam.fill(0, base, base + cc1);
  const row = rr - BA;
  if (row < 0 || row >= height) return;
  for (let col = 0, src = row * width, dst = base + BA; col < width; col++) gam[dst + col] = lut(gamTable, gamClip, data[src + col]);
}

function differenceRow(s: State, rr: number): void {
  const { gam, dh, dv, cc1, rr1, cfa } = s;
  const base = slot(s, rr);
  dh.fill(0, base, base + cc1);
  dv.fill(0, base, base + cc1);
  if (rr < 2 || rr >= rr1 - 2) return;
  const gm2 = slot(s, rr - 2), gm1 = slot(s, rr - 1), gp1 = slot(s, rr + 1), gp2 = slot(s, rr + 2);
  for (let cc = 2 + (fc(cfa, rr, 2) & 1); cc < cc1 - 2; cc += 2) {
    const i = base + cc;
    const x0 = gam[i];
    const v0 = f(f(0.0625 * f(f(f(gam[gm1 + cc - 1] + gam[gm1 + cc + 1]) + gam[gp1 + cc - 1]) + gam[gp1 + cc + 1])) + f(0.25 * x0));
    let x = f(f(-0.25 * f(gam[i - 2] + gam[i + 2])) + xdiv2f(f(f(gam[i - 1] + x0) + gam[i + 1])));
    let y = f(v0 + xdiv2f(x));
    x = x0 > f(1.75 * y) ? median3(x, gam[i - 1], gam[i + 1]) : lim(x, 0, 1);
    dh[i] = f(x - x0);
    x = f(f(-0.25 * f(gam[gm2 + cc] + gam[gp2 + cc])) + xdiv2f(f(f(gam[gm1 + cc] + x0) + gam[gp1 + cc])));
    y = f(v0 + xdiv2f(x));
    x = x0 > f(1.75 * y) ? median3(x, gam[gm1 + cc], gam[gp1 + cc]) : lim(x, 0, 1);
    dv[i] = f(x - x0);
  }
  for (let cc = 2 + (fc(cfa, rr, 3) & 1); cc < cc1 - 2; cc += 2) {
    const i = base + cc;
    const x0 = gam[i];
    const h = f(f(0.25 * f(gam[i - 2] + gam[i + 2])) - xdiv2f(f(f(gam[i - 1] + x0) + gam[i + 1])));
    const v = f(f(0.25 * f(gam[gm2 + cc] + gam[gp2 + cc])) - xdiv2f(f(f(gam[gm1 + cc] + x0) + gam[gp1 + cc])));
    dh[i] = f(lim(h, -1, 0) + x0);
    dv[i] = f(lim(v, -1, 0) + x0);
  }
}

function lowpassRow(s: State, rr: number): void {
  const { dh, dv, lh, lv, cc1, rr1 } = s;
  const base = slot(s, rr);
  lh.fill(0, base, base + cc1);
  lv.fill(0, base, base + cc1);
  if (rr < 4 || rr >= rr1 - 4) return;
  const m4 = slot(s, rr - 4), m3 = slot(s, rr - 3), m2 = slot(s, rr - 2), m1 = slot(s, rr - 1);
  const p1 = slot(s, rr + 1), p2 = slot(s, rr + 2), p3 = slot(s, rr + 3), p4 = slot(s, rr + 4);
  for (let cc = 4; cc < cc1 - 4; cc++) {
    const i = base + cc;
    lh[i] = f(f(f(f(f(H0 * dh[i]) + f(H1 * f(dh[i - 1] + dh[i + 1]))) + f(H2 * f(dh[i - 2] + dh[i + 2]))) + f(H3 * f(dh[i - 3] + dh[i + 3]))) + f(H4 * f(dh[i - 4] + dh[i + 4])));
    lv[i] = f(f(f(f(f(H0 * dv[i]) + f(H1 * f(dv[m1 + cc] + dv[p1 + cc]))) + f(H2 * f(dv[m2 + cc] + dv[p2 + cc]))) + f(H3 * f(dv[m3 + cc] + dv[p3 + cc]))) + f(H4 * f(dv[m4 + cc] + dv[p4 + cc])));
  }
}

/** The interpolated G - R(B), then the mosaic's own samples and green at red
 *  and blue (RawTherapee's "copy CFA values"). */
function estimateRow(s: State, rr: number): void {
  const { gam, dh, dv, lh, lv, diff, rgb, cc1, rr1, cfa } = s;
  const base = slot(s, rr);
  diff.fill(0);
  if (rr >= 4 && rr < rr1 - 4) {
    const m4 = slot(s, rr - 4), m3 = slot(s, rr - 3), m2 = slot(s, rr - 2), m1 = slot(s, rr - 1);
    const p1 = slot(s, rr + 1), p2 = slot(s, rr + 2), p3 = slot(s, rr + 3), p4 = slot(s, rr + 4);
    for (let cc = 4 + (fc(cfa, rr, 4) & 1); cc < cc1 - 4; cc += 2) {
      const i = base + cc;
      estimate(lh, dh, i - 4, i - 3, i - 2, i - 1, i, i + 1, i + 2, i + 3, i + 4);
      const xh = estimated[0], vh = estimated[1];
      estimate(lv, dv, m4 + cc, m3 + cc, m2 + cc, m1 + cc, i, p1 + cc, p2 + cc, p3 + cc, p4 + cc);
      const xv = estimated[0], vv = estimated[1];
      diff[cc] = f(f(f(xh * vv) + f(xv * vh)) / f(vh + vv));
    }
  }
  const [r, g, b] = rgb;
  r.fill(0, base, base + cc1);
  g.fill(0, base, base + cc1);
  b.fill(0, base, base + cc1);
  for (let parity = 0; parity < 2; parity++) {
    const c = fc(cfa, rr, parity);
    const own = rgb[c];
    for (let cc = parity; cc < cc1; cc += 2) {
      const v = gam[base + cc];
      own[base + cc] = v;
      if (c !== 1) g[base + cc] = f(v + diff[cc]);
    }
  }
}

/** Red and blue at green, bilinear in the differences. */
function atGreenRow(s: State, rr: number): void {
  const { rgb, cc1, rr1, cfa } = s;
  if (rr < 1 || rr >= rr1 - 1) return;
  const base = slot(s, rr), up = slot(s, rr - 1), down = slot(s, rr + 1);
  const start = 1 + (fc(cfa, rr, 2) & 1);
  const c = fc(cfa, rr, start + 1);
  const across = rgb[c], vertical = rgb[2 - c], g = rgb[1];
  for (let cc = start; cc < cc1 - 1; cc += 2) {
    const i = base + cc;
    across[i] = f(g[i] + xdiv2f(f(f(f(across[i - 1] - g[i - 1]) + across[i + 1]) - g[i + 1])));
    vertical[i] = f(g[i] + xdiv2f(f(f(f(vertical[up + cc] - g[up + cc]) + vertical[down + cc]) - g[down + cc])));
  }
}

/** Blue at red and red at blue. */
function atOtherRow(s: State, rr: number): void {
  const { rgb, cc1, rr1, cfa } = s;
  if (rr < 1 || rr >= rr1 - 1) return;
  const base = slot(s, rr), up = slot(s, rr - 1), down = slot(s, rr + 1);
  const start = 1 + (fc(cfa, rr, 1) & 1);
  const p = rgb[2 - fc(cfa, rr, start)], g = rgb[1];
  for (let cc = start; cc < cc1 - 1; cc += 2) {
    const i = base + cc, u = up + cc, d = down + cc;
    p[i] = f(g[i] + f(0.25 * f(f(f(f(f(f(f(p[u] - g[u]) + p[i - 1]) - g[i - 1]) + p[i + 1]) - g[i + 1]) + p[d]) - g[d])));
  }
}

/** A median pass's 3x3 medians of R - G and B - G for row `rr`: each
 *  column's three sorted once, then the median of the lows' largest, the
 *  middles' median and the highs' smallest, the same value median.h's
 *  nine-input network gives. */
function medianRow(s: State, rr: number, pass: number): void {
  const { rgb, cc1, rr1, low, middle, high } = s;
  const { r: mr, b: mb } = s.median[pass];
  const out = (rr & 1) * cc1;
  mr.fill(0, out, out + cc1);
  mb.fill(0, out, out + cc1);
  if (rr < 1 || rr >= rr1 - 1) return;
  const base = slot(s, rr), up = slot(s, rr - 1), down = slot(s, rr + 1);
  const g = rgb[1];
  for (let c = 0; c < 3; c += 2) {
    const p = rgb[c], m = c === 0 ? mr : mb;
    for (let cc = 0; cc < cc1; cc++) {
      const a = f(p[up + cc] - g[up + cc]), b = f(p[base + cc] - g[base + cc]), d = f(p[down + cc] - g[down + cc]);
      const lo = minf(a, b), hi = maxf(a, b);
      low[cc] = minf(lo, d);
      middle[cc] = maxf(lo, minf(hi, d));
      high[cc] = maxf(hi, d);
    }
    for (let cc = 1; cc < cc1 - 1; cc++) {
      const l = maxf(maxf(low[cc - 1], low[cc]), low[cc + 1]);
      const h = minf(minf(high[cc - 1], high[cc]), high[cc + 1]);
      m[out + cc] = median3(l, median3(middle[cc - 1], middle[cc], middle[cc + 1]), h);
    }
  }
}

/** A median pass's update of row `rr` from its medians. */
function medianUpdateRow(s: State, rr: number, pass: number): void {
  const { rgb, cc1, cfa } = s;
  const { r: mr, b: mb } = s.median[pass];
  const base = slot(s, rr), m = (rr & 1) * cc1;
  const [r, g, b] = rgb;
  for (let parity = 0; parity < 2; parity++) {
    const own = fc(cfa, rr, parity);
    if (own === 1) {
      for (let cc = parity; cc < cc1; cc += 2) {
        const i = base + cc;
        r[i] = f(g[i] + mr[m + cc]);
        b[i] = f(g[i] + mb[m + cc]);
      }
    } else {
      const other = rgb[2 - own], mo = own === 2 ? mr : mb;
      for (let cc = parity; cc < cc1; cc += 2) {
        const i = base + cc, j = m + cc;
        other[i] = f(g[i] + mo[j]);
        g[i] = f(0.5 * f(f(f(r[i] - mr[j]) + b[i]) - mb[j]));
      }
    }
  }
}

function outputRow(s: State, rr: number, table: Float32Array, clip: number, out: Float32Array[]): void {
  const { rgb, width, height, data, cfa } = s;
  const row = rr - BA;
  if (row < 0 || row >= height) return;
  const base = slot(s, rr) + BA, dst = row * width;
  for (let parity = 0; parity < 2; parity++) {
    const own = fc(cfa, row, parity);
    for (let c = 0; c < 3; c++) {
      const plane = out[c];
      if (c === own) {
        for (let col = parity; col < width; col += 2) plane[dst + col] = lim(data[dst + col], 0, 65535);
      } else {
        const src = rgb[c];
        for (let col = parity; col < width; col += 2) plane[dst + col] = maxf(0, lut(table, clip, f(65535 * src[base + col])));
      }
    }
  }
}

/** Demosaics `mosaic` into `out` with `steps` (RawTherapee's LMMSE
 *  iterations, 0 to 6): 1 to 4 run steps - 1 median passes, 5 and 6 three
 *  and then steps - 4 refinement passes; 0 skips the gamma as well. */
export function lmmse(mosaic: Mosaic, steps: number, out: Planes): void {
  const { width, height, cfa, data } = mosaic;
  let passes = 0;
  let refine = 0;
  if (steps <= 4) passes = steps - 1;
  else if (steps <= 6) { passes = 3; refine = steps - 4; }
  else if (steps <= 8) { passes = 3; refine = steps - 6; }
  const applyGamma = steps !== 0;
  if (!applyGamma) passes = 0;
  passes = Math.max(0, passes);

  const rr1 = height + 2 * BA, cc1 = width + 2 * BA;
  const ring = (): Float32Array => new Float32Array(RING * cc1);
  const s: State = {
    cfa, width, height, data, rr1, cc1,
    gamTable: applyGamma ? gammaLut() : unitLut(),
    gamClip: applyGamma ? CLIP_BELOW | CLIP_ABOVE : CLIP_BELOW,
    gam: ring(), dh: ring(), dv: ring(), lh: ring(), lv: ring(),
    diff: new Float32Array(cc1),
    rgb: [ring(), ring(), ring()],
    median: Array.from({ length: passes }, () => ({ r: new Float32Array(2 * cc1), b: new Float32Array(2 * cc1) })),
    low: new Float32Array(cc1),
    middle: new Float32Array(cc1),
    high: new Float32Array(cc1),
  };
  const outTable = applyGamma ? inverseLut() : identityLut();
  const outClip = applyGamma ? 0 : CLIP_BELOW;
  const planes = [out.red, out.green, out.blue];

  const lagOut = 12 + 2 * passes;
  for (let t = 0; t < rr1 + lagOut; t++) {
    if (t < rr1) gammaRow(s, t);
    if (t - 2 >= 0 && t - 2 < rr1) differenceRow(s, t - 2);
    if (t - 6 >= 0 && t - 6 < rr1) lowpassRow(s, t - 6);
    if (t - 10 >= 0 && t - 10 < rr1) estimateRow(s, t - 10);
    if (t - 11 >= 0 && t - 11 < rr1) atGreenRow(s, t - 11);
    if (t - 12 >= 0 && t - 12 < rr1) atOtherRow(s, t - 12);
    for (let k = 0; k < passes; k++) {
      const rm = t - 13 - 2 * k;
      if (rm >= 0 && rm < rr1) medianRow(s, rm, k);
      const ru = rm - 1;
      if (ru >= 0 && ru < rr1) medianUpdateRow(s, ru, k);
    }
    const ro = t - lagOut;
    if (ro >= 0) outputRow(s, ro, outTable, outClip, planes);
  }

  if (steps > 4) refinement(cfa, width, height, planes, refine);
}

/** RawTherapee's refinement passes, in place on the result. */
function refinement(cfa: Cfa, width: number, height: number, rgb: Float32Array[], passes: number): void {
  const w1 = width, w2 = 2 * width;
  const g = rgb[1];
  const abs = Math.abs;
  for (let b = 0; b < passes; b++) {
    for (let row = 2; row < height - 2; row++) {
      const start = 2 + (fc(cfa, row, 2) & 1);
      const p = rgb[fc(cfa, row, start)];
      for (let col = start; col < width - 2; col += 2) {
        const i = row * width + col;
        const gh = abs(f(g[i + 1] - g[i - 1])), gv = abs(f(g[i + w1] - g[i - w1]));
        const dL = f(1 / f(f(1 + abs(f(p[i - 2] - p[i]))) + gh));
        const dR = f(1 / f(f(1 + abs(f(p[i + 2] - p[i]))) + gh));
        const dU = f(1 / f(f(1 + abs(f(p[i - w2] - p[i]))) + gv));
        const dD = f(1 / f(f(1 + abs(f(p[i + w2] - p[i]))) + gv));
        const num = f(f(f(f(f(g[i - 1] - p[i - 1]) * dL) + f(f(g[i + 1] - p[i + 1]) * dR)) + f(f(g[i - w1] - p[i - w1]) * dU)) + f(f(g[i + w1] - p[i + w1]) * dD));
        g[i] = maxf(0, f(f(p[i] + 0.5) + f(num / f(f(f(dL + dR) + dU) + dD))));
      }
    }
    for (let row = 2; row < height - 2; row++) {
      const start = 2 + (fc(cfa, row, 3) & 1);
      const c = fc(cfa, row, start + 1);
      for (let k = 0; k < 2; k++) {
        const p = rgb[k === 0 ? c : 2 - c];
        for (let col = start; col < width - 2; col += 2) {
          const i = row * width + col;
          const ph = abs(f(p[i + 1] - p[i - 1])), pv = abs(f(p[i + w1] - p[i - w1]));
          const dL = f(1 / f(f(1 + abs(f(g[i - 2] - g[i]))) + ph));
          const dR = f(1 / f(f(1 + abs(f(g[i + 2] - g[i]))) + ph));
          const dU = f(1 / f(f(1 + abs(f(g[i - w2] - g[i]))) + pv));
          const dD = f(1 / f(f(1 + abs(f(g[i + w2] - g[i]))) + pv));
          const num = f(f(f(f(f(g[i - 1] - p[i - 1]) * dL) + f(f(g[i + 1] - p[i + 1]) * dR)) + f(f(g[i - w1] - p[i - w1]) * dU)) + f(f(g[i + w1] - p[i + w1]) * dD));
          p[i] = maxf(0, f(f(g[i] + 0.5) - f(num / f(f(f(dL + dR) + dU) + dD))));
        }
      }
    }
    for (let row = 2; row < height - 2; row++) {
      const start = 2 + (fc(cfa, row, 2) & 1);
      const c = 2 - fc(cfa, row, start);
      const p = rgb[c], own = rgb[2 - c];
      for (let col = start; col < width - 2; col += 2) {
        const i = row * width + col;
        const gh = abs(f(g[i + 1] - g[i - 1])), gv = abs(f(g[i + w1] - g[i - w1]));
        const dL = f(1 / f(f(1 + abs(f(own[i - 2] - own[i]))) + gh));
        const dR = f(1 / f(f(1 + abs(f(own[i + 2] - own[i]))) + gh));
        const dU = f(1 / f(f(1 + abs(f(own[i - w2] - own[i]))) + gv));
        const dD = f(1 / f(f(1 + abs(f(own[i + w2] - own[i]))) + gv));
        const num = f(f(f(f(f(g[i - 1] - p[i - 1]) * dL) + f(f(g[i + 1] - p[i + 1]) * dR)) + f(f(g[i - w1] - p[i - w1]) * dU)) + f(f(g[i + w1] - p[i + w1]) * dD));
        p[i] = maxf(0, f(f(g[i] + 0.5) - f(num / f(f(f(dL + dR) + dU) + dD))));
      }
    }
  }
}
