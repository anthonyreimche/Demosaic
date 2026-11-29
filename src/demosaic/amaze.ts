// Demosaic, a Safelight extension (GPL-3.0-or-later).
// AMaZE (Aliasing Minimization and Zipper Elimination), ported from
// RawTherapee 5.13 (rtengine/amaze_demosaic_RT.cc, scalar path). Copyright (c)
// 2008-2010 Emil Martinec, optimized for speed by Ingo Weyrich, incorporating
// ideas of Luis Sanz Rodriguez and Paul Lee; GPL-3.0-or-later.
//
// Every float operation is rounded to single precision as the C++ rounds it,
// in the same order, so the result matches RawTherapee's bit for bit.

import type { Cfa } from "../mosaic";
import type { Mosaic, Planes } from "./types";

const f = Math.fround;

const TS = 160;
const TSH = TS / 2;
const TILE_STEP = TS - 32;

const v1 = TS, v2 = 2 * TS, v3 = 3 * TS;
const p1 = -TS + 1, p2 = -2 * TS + 2, p3 = -3 * TS + 3;
const m1 = TS + 1, m2 = 2 * TS + 2, m3 = 3 * TS + 3;

const EPS = f(1e-5);
const EPSSQ = f(1e-10);
const ARTHRESH = 0.75;

const GAUSS_ODD0 = f(0.14659727707323927), GAUSS_ODD1 = f(0.103592713382435), GAUSS_ODD2 = f(0.0732036125103057), GAUSS_ODD3 = f(0.0365543548389495);
const GAUSS_GRAD0 = f(0.5 * f(0.07384411893421103)), GAUSS_GRAD1 = f(0.5 * f(0.06207511968171489)), GAUSS_GRAD2 = f(0.5 * f(0.0521818194747806));
const GAUSS_GRAD3 = f(0.5 * f(0.03687419286733595)), GAUSS_GRAD4 = f(0.5 * f(0.03099732204057846)), GAUSS_GRAD5 = f(0.5 * f(0.018413194161458882));
const GAUSS_EVEN0 = f(0.13719494435797422), GAUSS_EVEN1 = f(0.05640252782101291);
const GQUINC0 = f(0.169917), GQUINC1 = f(0.108947), GQUINC2 = f(0.069855), GQUINC3 = f(0.0287182);
const C1325 = f(1.325), C0175 = f(0.175), C0075 = f(0.075);

// RawTherapee carves every working buffer out of one allocation, several of
// them sharing space, writes a few border rows past the end of the tile's raw
// buffer and reads values a tile didn't compute (left by the previous tile).
// The same byte offsets in one ArrayBuffer, kept for the whole image, make
// those reads and writes land where they land in RawTherapee.
const FULL = 4 * TS * TS;
const HALF = 4 * TS * TSH;
const PAD = 128;
const RGBGREEN = 0;
const DELHVSQSUM = RGBGREEN + FULL + PAD;
const DIRWTS0 = DELHVSQSUM + FULL + PAD;
const DIRWTS1 = DIRWTS0 + FULL + PAD;
const VCD = DIRWTS1 + FULL + PAD;
const HCD = VCD + FULL + PAD;
const VCDALT = HCD + FULL + PAD;
const HCDALT = VCDALT + FULL + PAD;
const CDDIFFSQ = HCDALT + FULL + PAD;
const HVWT = CDDIFFSQ + FULL + 2 * PAD;
const DELM = CDDIFFSQ + HALF + PAD;
const DGRB2 = HVWT + HALF + PAD;
const DGINTH = DGRB2 + FULL + PAD;
const DGRBSQ1M = DGINTH + FULL + PAD;
const DGRBSQ1P = DGRBSQ1M + HALF + PAD;
const CFA = DGRBSQ1P + HALF + PAD;
const RBP = VCD + HALF + PAD;
const NYQUIST = CFA + FULL + PAD;
const NYQUTEST = NYQUIST + TS * TSH + PAD;
const BUFFER_BYTES = 14 * FULL + TS * TSH + 18 * PAD;

const bitsF = new Float32Array(1);
const bitsI = new Int32Array(bitsF.buffer);

/** sleef.h's exponent arithmetic, as bits, for the values where it isn't an
 *  exact power-of-two scaling (zero, subnormals, the extremes). */
function shiftExponent(d: number, n: number): number {
  bitsF[0] = d;
  if (bitsI[0] & 0x7fffffff) bitsI[0] += n * 0x800000;
  return bitsF[0];
}

const MAX_FLOAT = 3.4028234663852886e38;
const MIN_NORMAL = 2 ** -126;
const MIN_HALVABLE = 2 ** -125;
const MIN_QUARTERABLE = 2 ** -124;
const MAX_DOUBLABLE = 2 ** 127;

function xdiv2f(d: number): number {
  const a = Math.abs(d);
  return a >= MIN_HALVABLE && a <= MAX_FLOAT ? d * 0.5 : shiftExponent(d, -1);
}

/** xdivf(d, 2). */
function xdiv4f(d: number): number {
  const a = Math.abs(d);
  return a >= MIN_QUARTERABLE && a <= MAX_FLOAT ? d * 0.25 : shiftExponent(d, -2);
}

function xmul2f(d: number): number {
  const a = Math.abs(d);
  return a >= MIN_NORMAL && a < MAX_DOUBLABLE ? d * 2 : shiftExponent(d, 1);
}

/** median.h's median of three, with std::min and std::max's comparisons. */
function median(a: number, b: number, c: number): number {
  const lo = b < a ? b : a;
  const hi = a < b ? b : a;
  const mid = hi < c ? hi : c;
  return lo < mid ? mid : lo;
}

const sq = (x: number) => f(x * x);
const sum4 = (a: number, b: number, c: number, d: number) => f(f(f(a + b) + c) + d);

/** std::max(0.f, x): NaN and -0 give 0. */
const clampLow = (x: number) => (0 < x ? x : 0);

/** RawTherapee's working buffers, under its names. */
interface Workspace {
  rgbgreen: Float32Array;
  delhvsqsum: Float32Array;
  dirwts0: Float32Array;
  dirwts1: Float32Array;
  vcd: Float32Array;
  hcd: Float32Array;
  vcdalt: Float32Array;
  hcdalt: Float32Array;
  cddiffsq: Float32Array;
  hvwt: Float32Array;
  dgrb0: Float32Array;
  dgrb1: Float32Array;
  delp: Float32Array;
  delm: Float32Array;
  rbint: Float32Array;
  dgrb2: Float32Array;
  dgintv: Float32Array;
  dginth: Float32Array;
  dgrbsq1m: Float32Array;
  dgrbsq1p: Float32Array;
  cfa: Float32Array;
  pmwt: Float32Array;
  rbm: Float32Array;
  rbp: Float32Array;
  nyquist: Uint8Array;
  nyquist2: Uint8Array;
  nyqutest: Float32Array;
}

function workspace(): Workspace {
  const buffer = new ArrayBuffer(BUFFER_BYTES);
  const view = (offset: number) => new Float32Array(buffer, offset);
  const delhvsqsum = view(DELHVSQSUM);
  const vcd = view(VCD);
  const vcdalt = view(VCDALT);
  const cddiffsq = view(CDDIFFSQ);
  const delm = view(DELM);
  const dgrb2 = view(DGRB2);
  return {
    rgbgreen: view(RGBGREEN),
    delhvsqsum,
    dirwts0: view(DIRWTS0),
    dirwts1: view(DIRWTS1),
    vcd,
    hcd: view(HCD),
    vcdalt,
    hcdalt: view(HCDALT),
    cddiffsq,
    hvwt: view(HVWT),
    dgrb0: vcdalt,
    dgrb1: view(VCDALT + HALF),
    delp: cddiffsq,
    delm,
    rbint: delm,
    dgrb2,
    dgintv: dgrb2,
    dginth: view(DGINTH),
    dgrbsq1m: view(DGRBSQ1M),
    dgrbsq1p: view(DGRBSQ1P),
    cfa: view(CFA),
    pmwt: delhvsqsum,
    rbm: vcd,
    rbp: view(RBP),
    nyquist: new Uint8Array(buffer, NYQUIST),
    nyquist2: new Uint8Array(buffer, CDDIFFSQ),
    nyqutest: view(NYQUTEST),
  };
}

/** 1 where row `rr`'s even columns are green, else 0 (fc(rr, 2) & 1). */
const greenAtEven = (pattern: Cfa, rr: number) => pattern[(rr & 1) << 1] & 1;

/** Demosaics `mosaic` into `out`, every pixel. */
export function amaze(mosaic: Mosaic, out: Planes): void {
  const { width, height, cfa: pattern } = mosaic;
  const clipPt = f(1.0 / mosaic.clipGain);
  const clipPt8 = f(0.8 / mosaic.clipGain);
  const ws = workspace();

  for (let top = -16; top < height; top += TILE_STEP) {
    for (let left = -16; left < width; left += TILE_STEP) {
      ws.nyquist.fill(0, 3 * TSH, 3 * TSH + (TS - 6) * TSH);
      const rr1 = Math.min(top + TS, height + 16) - top;
      const cc1 = Math.min(left + TS, width + 16) - left;
      fillTile(ws, mosaic, top, left, rr1, cc1);
      gradients(ws, rr1, cc1);
      colourDifferences(ws, pattern, rr1, cc1, clipPt8);
      boundColourDifferences(ws, pattern, rr1, cc1, clipPt);
      directionWeights(ws, pattern, rr1, cc1);
      nyquistTest(ws, pattern, rr1, cc1);
      const ny = nyquistArea(ws, pattern, rr1, cc1);
      greenAtRedBlue(ws, pattern, rr1, cc1);
      if (ny) refineNyquist(ws, pattern, ny);
      diagonalGradients(ws, pattern, rr1, cc1);
      diagonalRedBlue(ws, pattern, rr1, cc1, clipPt);
      redPlusBlue(ws, pattern, rr1, cc1);
      greenFromRedPlusBlue(ws, pattern, rr1, cc1, clipPt);
      chrominance(ws, pattern, rr1, cc1);
      writeOut(ws, pattern, out, width, top, left, rr1, cc1);
    }
  }
}

function fillTile(ws: Workspace, mosaic: Mosaic, top: number, left: number, rr1: number, cc1: number): void {
  const { cfa, rgbgreen } = ws;
  const { width, height, data } = mosaic;
  const bottom = top + rr1;
  const right = left + cc1;
  const rrmin = top < 0 ? 16 : 0;
  const ccmin = left < 0 ? 16 : 0;
  const rrmax = bottom > height ? height - top : rr1;
  const ccmax = right > width ? width - left : cc1;

  if (rrmin > 0) {
    for (let rr = 0; rr < 16; rr++) {
      const row = 32 - rr + top;
      for (let cc = ccmin; cc < ccmax; cc++) {
        const i = rr * TS + cc;
        cfa[i] = data[row * width + cc + left] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
  for (let rr = rrmin; rr < rrmax; rr++) {
    const row = rr + top;
    for (let cc = ccmin; cc < ccmax; cc++) {
      const i = rr * TS + cc;
      cfa[i] = data[row * width + cc + left] / 65535;
      rgbgreen[i] = cfa[i];
    }
  }
  if (rrmax < rr1) {
    for (let rr = 0; rr < 16; rr++) {
      const row = height - rr - 2;
      for (let cc = ccmin; cc < ccmax; cc++) {
        const i = (rrmax + rr) * TS + cc;
        cfa[i] = data[row * width + left + cc] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
  if (ccmin > 0) {
    for (let rr = rrmin; rr < rrmax; rr++) {
      const row = rr + top;
      for (let cc = 0; cc < 16; cc++) {
        const i = rr * TS + cc;
        cfa[i] = data[row * width + 32 - cc + left] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
  if (ccmax < cc1) {
    for (let rr = rrmin; rr < rrmax; rr++) {
      for (let cc = 0; cc < 16; cc++) {
        const i = rr * TS + ccmax + cc;
        cfa[i] = data[(top + rr) * width + width - cc - 2] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
  if (rrmin > 0 && ccmin > 0) {
    for (let rr = 0; rr < 16; rr++) {
      for (let cc = 0; cc < 16; cc++) {
        const i = rr * TS + cc;
        cfa[i] = data[(32 - rr) * width + 32 - cc] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
  if (rrmax < rr1 && ccmax < cc1) {
    for (let rr = 0; rr < 16; rr++) {
      for (let cc = 0; cc < 16; cc++) {
        const i = (rrmax + rr) * TS + ccmax + cc;
        cfa[i] = data[(height - rr - 2) * width + width - cc - 2] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
  if (rrmin > 0 && ccmax < cc1) {
    for (let rr = 0; rr < 16; rr++) {
      for (let cc = 0; cc < 16; cc++) {
        const i = rr * TS + ccmax + cc;
        cfa[i] = data[(32 - rr) * width + width - cc - 2] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
  if (rrmax < rr1 && ccmin > 0) {
    for (let rr = 0; rr < 16; rr++) {
      for (let cc = 0; cc < 16; cc++) {
        const i = (rrmax + rr) * TS + cc;
        cfa[i] = data[(height - rr - 2) * width + 32 - cc] / 65535;
        rgbgreen[i] = cfa[i];
      }
    }
  }
}

function gradients(ws: Workspace, rr1: number, cc1: number): void {
  const { cfa, dirwts0, dirwts1, delhvsqsum } = ws;
  for (let rr = 2; rr < rr1 - 2; rr++) {
    for (let cc = 2, indx = rr * TS + cc; cc < cc1 - 2; cc++, indx++) {
      const c0 = cfa[indx];
      const delh = Math.abs(f(cfa[indx + 1] - cfa[indx - 1]));
      const delv = Math.abs(f(cfa[indx + v1] - cfa[indx - v1]));
      dirwts0[indx] = f(f(EPS + Math.abs(f(cfa[indx + v2] - c0))) + Math.abs(f(c0 - cfa[indx - v2]))) + delv;
      dirwts1[indx] = f(f(EPS + Math.abs(f(cfa[indx + 2] - c0))) + Math.abs(f(c0 - cfa[indx - 2]))) + delh;
      delhvsqsum[indx] = sq(delh) + sq(delv);
    }
  }
}

function colourDifferences(ws: Workspace, pattern: Cfa, rr1: number, cc1: number, clipPt8: number): void {
  const { cfa, dirwts0, dirwts1, vcd, hcd, vcdalt, hcdalt, dgintv, dginth } = ws;
  for (let rr = 4; rr < rr1 - 4; rr++) {
    let fcswitch = greenAtEven(pattern, rr) !== 0;
    for (let cc = 4, indx = rr * TS + cc; cc < cc1 - 4; cc++, indx++) {
      const c0 = cfa[indx];
      const e0 = f(EPS + c0);
      const dwU = dirwts0[indx - v2], dwD = dirwts0[indx + v2], dwC0 = dirwts0[indx];
      const dwL = dirwts1[indx - 2], dwR = dirwts1[indx + 2], dwC1 = dirwts1[indx];
      const cru = f(f(cfa[indx - v1] * f(dwU + dwC0)) / f(f(dwU * e0) + f(dwC0 * f(EPS + cfa[indx - v2]))));
      const crd = f(f(cfa[indx + v1] * f(dwD + dwC0)) / f(f(dwD * e0) + f(dwC0 * f(EPS + cfa[indx + v2]))));
      const crl = f(f(cfa[indx - 1] * f(dwL + dwC1)) / f(f(dwL * e0) + f(dwC1 * f(EPS + cfa[indx - 2]))));
      const crr = f(f(cfa[indx + 1] * f(dwR + dwC1)) / f(f(dwR * e0) + f(dwC1 * f(EPS + cfa[indx + 2]))));

      const guha = f(cfa[indx - v1] + xdiv2f(f(c0 - cfa[indx - v2])));
      const gdha = f(cfa[indx + v1] + xdiv2f(f(c0 - cfa[indx + v2])));
      const glha = f(cfa[indx - 1] + xdiv2f(f(c0 - cfa[indx - 2])));
      const grha = f(cfa[indx + 1] + xdiv2f(f(c0 - cfa[indx + 2])));

      let guar = Math.abs(f(1 - cru)) < ARTHRESH ? f(c0 * cru) : guha;
      let gdar = Math.abs(f(1 - crd)) < ARTHRESH ? f(c0 * crd) : gdha;
      let glar = Math.abs(f(1 - crl)) < ARTHRESH ? f(c0 * crl) : glha;
      let grar = Math.abs(f(1 - crr)) < ARTHRESH ? f(c0 * crr) : grha;

      const hwt = f(dirwts1[indx - 1] / f(dirwts1[indx - 1] + dirwts1[indx + 1]));
      const vwt = f(dirwts0[indx - v1] / f(dirwts0[indx + v1] + dirwts0[indx - v1]));
      const vwtc = f(1 - vwt);
      const hwtc = f(1 - hwt);

      const gintvha = f(f(vwt * gdha) + f(vwtc * guha));
      const ginthha = f(f(hwt * grha) + f(hwtc * glha));

      if (fcswitch) {
        vcd[indx] = c0 - f(f(vwt * gdar) + f(vwtc * guar));
        hcd[indx] = c0 - f(f(hwt * grar) + f(hwtc * glar));
        vcdalt[indx] = c0 - gintvha;
        hcdalt[indx] = c0 - ginthha;
      } else {
        vcd[indx] = f(f(vwt * gdar) + f(vwtc * guar)) - c0;
        hcd[indx] = f(f(hwt * grar) + f(hwtc * glar)) - c0;
        vcdalt[indx] = gintvha - c0;
        hcdalt[indx] = ginthha - c0;
      }
      fcswitch = !fcswitch;

      if (c0 > clipPt8 || gintvha > clipPt8 || ginthha > clipPt8) {
        guar = guha;
        gdar = gdha;
        glar = glha;
        grar = grha;
        vcd[indx] = vcdalt[indx];
        hcd[indx] = hcdalt[indx];
      }

      const dvHa = sq(f(guha - gdha)), dvAr = sq(f(guar - gdar));
      const dhHa = sq(f(glha - grha)), dhAr = sq(f(glar - grar));
      dgintv[indx] = dvAr < dvHa ? dvAr : dvHa;
      dginth[indx] = dhAr < dhHa ? dhAr : dhHa;
    }
  }
}

/** The smoother of each pair of colour differences, bounded where saturated. */
function boundColourDifferences(ws: Workspace, pattern: Cfa, rr1: number, cc1: number, clipPt: number): void {
  const { cfa, vcd, hcd, vcdalt, hcdalt, cddiffsq } = ws;
  for (let rr = 4; rr < rr1 - 4; rr++) {
    for (let cc = 4, indx = rr * TS + cc, c = greenAtEven(pattern, rr); cc < cc1 - 4; cc++, indx++) {
      const hL = hcd[indx - 2], hC = hcd[indx], hR = hcd[indx + 2];
      const hcdvar = f(f(3 * f(f(sq(hL) + sq(hC)) + sq(hR))) - sq(f(f(hL + hC) + hR)));
      const haL = hcdalt[indx - 2], haC = hcdalt[indx], haR = hcdalt[indx + 2];
      const hcdaltvar = f(f(3 * f(f(sq(haL) + sq(haC)) + sq(haR))) - sq(f(f(haL + haC) + haR)));
      const vU = vcd[indx - v2], vC = vcd[indx], vD = vcd[indx + v2];
      const vcdvar = f(f(3 * f(f(sq(vU) + sq(vC)) + sq(vD))) - sq(f(f(vU + vC) + vD)));
      const vaU = vcdalt[indx - v2], vaC = vcdalt[indx], vaD = vcdalt[indx + v2];
      const vcdaltvar = f(f(3 * f(f(sq(vaU) + sq(vaC)) + sq(vaD))) - sq(f(f(vaU + vaC) + vaD)));

      if (hcdaltvar < hcdvar) hcd[indx] = hcdalt[indx];
      if (vcdaltvar < vcdvar) vcd[indx] = vcdalt[indx];

      const c0 = cfa[indx];
      if (c) {
        const ginth = f(-hcd[indx] + c0);
        const gintv = f(-vcd[indx] + c0);

        if (hcd[indx] > 0) {
          const h = hcd[indx];
          if (f(3 * h) > f(ginth + c0)) {
            hcd[indx] = -median(ginth, cfa[indx - 1], cfa[indx + 1]) + c0;
          } else {
            const hwt = f(1 - f(f(3 * h) / f(f(EPS + ginth) + c0)));
            hcd[indx] = f(hwt * h) + f(f(1 - hwt) * f(-median(ginth, cfa[indx - 1], cfa[indx + 1]) + c0));
          }
        }
        if (vcd[indx] > 0) {
          const v = vcd[indx];
          if (f(3 * v) > f(gintv + c0)) {
            vcd[indx] = -median(gintv, cfa[indx - v1], cfa[indx + v1]) + c0;
          } else {
            const vwt = f(1 - f(f(3 * v) / f(f(EPS + gintv) + c0)));
            vcd[indx] = f(vwt * v) + f(f(1 - vwt) * f(-median(gintv, cfa[indx - v1], cfa[indx + v1]) + c0));
          }
        }
        if (ginth > clipPt) hcd[indx] = -median(ginth, cfa[indx - 1], cfa[indx + 1]) + c0;
        if (gintv > clipPt) vcd[indx] = -median(gintv, cfa[indx - v1], cfa[indx + v1]) + c0;
      } else {
        const ginth = f(hcd[indx] + c0);
        const gintv = f(vcd[indx] + c0);

        if (hcd[indx] < 0) {
          const h = hcd[indx];
          if (f(3 * h) < -f(ginth + c0)) {
            hcd[indx] = median(ginth, cfa[indx - 1], cfa[indx + 1]) - c0;
          } else {
            const hwt = f(1 + f(f(3 * h) / f(f(EPS + ginth) + c0)));
            hcd[indx] = f(hwt * h) + f(f(1 - hwt) * f(median(ginth, cfa[indx - 1], cfa[indx + 1]) - c0));
          }
        }
        if (vcd[indx] < 0) {
          const v = vcd[indx];
          if (f(3 * v) < -f(gintv + c0)) {
            vcd[indx] = median(gintv, cfa[indx - v1], cfa[indx + v1]) - c0;
          } else {
            const vwt = f(1 + f(f(3 * v) / f(f(EPS + gintv) + c0)));
            vcd[indx] = f(vwt * v) + f(f(1 - vwt) * f(median(gintv, cfa[indx - v1], cfa[indx + v1]) - c0));
          }
        }
        if (ginth > clipPt) hcd[indx] = median(ginth, cfa[indx - 1], cfa[indx + 1]) - c0;
        if (gintv > clipPt) vcd[indx] = median(gintv, cfa[indx - v1], cfa[indx + v1]) - c0;

        cddiffsq[indx] = sq(f(vcd[indx] - hcd[indx]));
      }
      c = c ? 0 : 1;
    }
  }
}

/** Weights between vertical and horizontal G at R and B sites. */
function directionWeights(ws: Workspace, pattern: Cfa, rr1: number, cc1: number): void {
  const { vcd, hcd, dirwts0, dirwts1, dgintv, dginth, hvwt } = ws;
  for (let rr = 6; rr < rr1 - 6; rr++) {
    for (let cc = 6 + greenAtEven(pattern, rr), indx = rr * TS + cc; cc < cc1 - 6; cc += 2, indx += 2) {
      const vC = vcd[indx], vU1 = vcd[indx - v1], vU2 = vcd[indx - v2], vU3 = vcd[indx - v3];
      const vD1 = vcd[indx + v1], vD2 = vcd[indx + v2], vD3 = vcd[indx + v3];
      const hC = hcd[indx], hL1 = hcd[indx - 1], hL2 = hcd[indx - 2], hL3 = hcd[indx - 3];
      const hR1 = hcd[indx + 1], hR2 = hcd[indx + 2], hR3 = hcd[indx + 3];
      const uave = sum4(vC, vU1, vU2, vU3);
      const dave = sum4(vC, vD1, vD2, vD3);
      const lave = sum4(hC, hL1, hL2, hL3);
      const rave = sum4(hC, hR1, hR2, hR3);

      let varu = sum4(sq(f(vC - uave)), sq(f(vU1 - uave)), sq(f(vU2 - uave)), sq(f(vU3 - uave)));
      let vard = sum4(sq(f(vC - dave)), sq(f(vD1 - dave)), sq(f(vD2 - dave)), sq(f(vD3 - dave)));
      let varl = sum4(sq(f(hC - lave)), sq(f(hL1 - lave)), sq(f(hL2 - lave)), sq(f(hL3 - lave)));
      let varr = sum4(sq(f(hC - rave)), sq(f(hR1 - rave)), sq(f(hR2 - rave)), sq(f(hR3 - rave)));

      const hwt = f(dirwts1[indx - 1] / f(dirwts1[indx - 1] + dirwts1[indx + 1]));
      const vwt = f(dirwts0[indx - v1] / f(dirwts0[indx + v1] + dirwts0[indx - v1]));
      const vwtc = f(1 - vwt);
      const hwtc = f(1 - hwt);

      const vcdvar = f(f(EPSSQ + f(vwt * vard)) + f(vwtc * varu));
      const hcdvar = f(f(EPSSQ + f(hwt * varr)) + f(hwtc * varl));

      varu = f(f(dgintv[indx] + dgintv[indx - v1]) + dgintv[indx - v2]);
      vard = f(f(dgintv[indx] + dgintv[indx + v1]) + dgintv[indx + v2]);
      varl = f(f(dginth[indx] + dginth[indx - 1]) + dginth[indx - 2]);
      varr = f(f(dginth[indx] + dginth[indx + 1]) + dginth[indx + 2]);

      const vcdvar1 = f(f(EPSSQ + f(vwt * vard)) + f(vwtc * varu));
      const hcdvar1 = f(f(EPSSQ + f(hwt * varr)) + f(hwtc * varl));

      const varwt = f(hcdvar / f(vcdvar + hcdvar));
      const diffwt = f(hcdvar1 / f(vcdvar1 + hcdvar1));

      if (f(f(0.5 - varwt) * f(0.5 - diffwt)) > 0 && Math.abs(f(0.5 - diffwt)) < Math.abs(f(0.5 - varwt))) {
        hvwt[indx >> 1] = varwt;
      } else {
        hvwt[indx >> 1] = diffwt;
      }
    }
  }
}

function nyquistTest(ws: Workspace, pattern: Cfa, rr1: number, cc1: number): void {
  const { cddiffsq, delhvsqsum, nyqutest } = ws;
  for (let rr = 6; rr < rr1 - 6; rr++) {
    for (let cc = 6 + greenAtEven(pattern, rr), indx = rr * TS + cc; cc < cc1 - 6; cc += 2, indx += 2) {
      let a = f(GAUSS_ODD0 * cddiffsq[indx]);
      a = f(a + f(GAUSS_ODD1 * sum4(cddiffsq[indx - m1], cddiffsq[indx + p1], cddiffsq[indx - p1], cddiffsq[indx + m1])));
      a = f(a + f(GAUSS_ODD2 * sum4(cddiffsq[indx - v2], cddiffsq[indx - 2], cddiffsq[indx + 2], cddiffsq[indx + v2])));
      a = f(a + f(GAUSS_ODD3 * sum4(cddiffsq[indx - m2], cddiffsq[indx + p2], cddiffsq[indx - p2], cddiffsq[indx + m2])));
      let b = f(GAUSS_GRAD0 * delhvsqsum[indx]);
      b = f(b + f(GAUSS_GRAD1 * sum4(delhvsqsum[indx - v1], delhvsqsum[indx + 1], delhvsqsum[indx - 1], delhvsqsum[indx + v1])));
      b = f(b + f(GAUSS_GRAD2 * sum4(delhvsqsum[indx - m1], delhvsqsum[indx + p1], delhvsqsum[indx - p1], delhvsqsum[indx + m1])));
      b = f(b + f(GAUSS_GRAD3 * sum4(delhvsqsum[indx - v2], delhvsqsum[indx - 2], delhvsqsum[indx + 2], delhvsqsum[indx + v2])));
      const s8 = f(f(f(f(sum4(delhvsqsum[indx - v2 - 1], delhvsqsum[indx - v2 + 1], delhvsqsum[indx - TS - 2], delhvsqsum[indx - TS + 2]) +
        delhvsqsum[indx + TS - 2]) + delhvsqsum[indx + TS + 2]) + delhvsqsum[indx + v2 - 1]) + delhvsqsum[indx + v2 + 1]);
      b = f(b + f(GAUSS_GRAD4 * s8));
      b = f(b + f(GAUSS_GRAD5 * sum4(delhvsqsum[indx - m2], delhvsqsum[indx + p2], delhvsqsum[indx - p2], delhvsqsum[indx + m2])));
      nyqutest[indx >> 1] = a - b;
    }
  }
}

/** The rows and columns of the tile's Nyquist texture, end exclusive. */
interface NyquistBounds {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

/** Flags Nyquist texture by majority vote and gives it area-interpolated
 *  weights; null when the tile has none. */
function nyquistArea(ws: Workspace, pattern: Cfa, rr1: number, cc1: number): NyquistBounds | null {
  const { nyqutest, nyquist, nyquist2, cfa, hvwt } = ws;
  let nystartrow = 0;
  let nyendrow = 0;
  let nystartcol = TS + 1;
  let nyendcol = 0;
  for (let rr = 6; rr < rr1 - 6; rr++) {
    for (let cc = 6 + greenAtEven(pattern, rr), indx = rr * TS + cc; cc < cc1 - 6; cc += 2, indx += 2) {
      if (nyqutest[indx >> 1] > 0) {
        nyquist[indx >> 1] = 1;
        nystartrow = nystartrow ? nystartrow : rr;
        nyendrow = rr;
        nystartcol = nystartcol > cc ? cc : nystartcol;
        nyendcol = nyendcol < cc ? cc : nyendcol;
      }
    }
  }
  if (nystartrow === nyendrow || nystartcol === nyendcol) return null;

  nyendrow++;
  nyendcol++;
  nystartcol -= nystartcol & 1;
  nystartrow = Math.max(8, nystartrow);
  nyendrow = Math.min(rr1 - 8, nyendrow);
  nystartcol = Math.max(8, nystartcol);
  nyendcol = Math.min(cc1 - 8, nyendcol);
  nyquist2.fill(0, 4 * TSH, 4 * TSH + (TS - 8) * TSH);

  for (let rr = nystartrow; rr < nyendrow; rr++) {
    for (let indx = rr * TS + nystartcol + greenAtEven(pattern, rr); indx < rr * TS + nyendcol; indx += 2) {
      const votes = nyquist[(indx - v2) >> 1] + nyquist[(indx - m1) >> 1] + nyquist[(indx + p1) >> 1] +
        nyquist[(indx - 2) >> 1] + nyquist[(indx + 2) >> 1] +
        nyquist[(indx - p1) >> 1] + nyquist[(indx + m1) >> 1] + nyquist[(indx + v2) >> 1];
      nyquist2[indx >> 1] = votes > 4 ? 1 : votes < 4 ? 0 : nyquist[indx >> 1];
    }
  }

  for (let rr = nystartrow; rr < nyendrow; rr++) {
    for (let indx = rr * TS + nystartcol + greenAtEven(pattern, rr); indx < rr * TS + nyendcol; indx += 2) {
      if (!nyquist2[indx >> 1]) continue;
      let sumcfa = 0, sumh = 0, sumv = 0, sumsqh = 0, sumsqv = 0, areawt = 0;
      for (let i = -6; i < 7; i += 2) {
        let indx1 = indx + i * TS - 6;
        for (let j = -6; j < 7; j += 2, indx1 += 2) {
          if (nyquist2[indx1 >> 1]) {
            const cfatemp = cfa[indx1];
            const l = cfa[indx1 - 1], r = cfa[indx1 + 1], u = cfa[indx1 - v1], d = cfa[indx1 + v1];
            sumcfa = f(sumcfa + cfatemp);
            sumh = f(sumh + f(l + r));
            sumv = f(sumv + f(u + d));
            sumsqh = f(sumsqh + f(sq(f(cfatemp - l)) + sq(f(cfatemp - r))));
            sumsqv = f(sumsqv + f(sq(f(cfatemp - u)) + sq(f(cfatemp - d))));
            areawt = f(areawt + 1);
          }
        }
      }
      sumh = f(sumcfa - xdiv2f(sumh));
      sumv = f(sumcfa - xdiv2f(sumv));
      areawt = xdiv2f(areawt);
      const hcdvar = f(EPSSQ + Math.abs(f(f(areawt * sumsqh) - f(sumh * sumh))));
      const vcdvar = f(EPSSQ + Math.abs(f(f(areawt * sumsqv) - f(sumv * sumv))));
      hvwt[indx >> 1] = hcdvar / f(vcdvar + hcdvar);
    }
  }
  return { startRow: nystartrow, endRow: nyendrow, startCol: nystartcol, endCol: nyendcol };
}

function greenAtRedBlue(ws: Workspace, pattern: Cfa, rr1: number, cc1: number): void {
  const { hvwt, hcd, vcd, cfa, rgbgreen, dgrb0, dgrb2, nyquist2 } = ws;
  for (let rr = 8; rr < rr1 - 8; rr++) {
    for (let indx = rr * TS + 8 + greenAtEven(pattern, rr); indx < rr * TS + cc1 - 8; indx += 2) {
      const k = indx >> 1;
      const hvwtalt = xdiv4f(sum4(hvwt[(indx - m1) >> 1], hvwt[(indx + p1) >> 1], hvwt[(indx - p1) >> 1], hvwt[(indx + m1) >> 1]));
      const own = hvwt[k];
      const hv = Math.abs(f(0.5 - own)) < Math.abs(f(0.5 - hvwtalt)) ? hvwtalt : own;
      hvwt[k] = hv;
      const hc = hcd[indx];
      dgrb0[k] = f(hv * f(vcd[indx] - hc)) + hc;
      rgbgreen[indx] = cfa[indx] + dgrb0[k];
      // nyquist2 shares bytes with cddiffsq: a tile without Nyquist texture reads those.
      if (nyquist2[k]) {
        const g = rgbgreen[indx];
        dgrb2[2 * k] = sq(f(g - xdiv2f(f(rgbgreen[indx - 1] + rgbgreen[indx + 1]))));
        dgrb2[2 * k + 1] = sq(f(g - xdiv2f(f(rgbgreen[indx - v1] + rgbgreen[indx + v1]))));
      } else {
        dgrb2[2 * k] = 0;
        dgrb2[2 * k + 1] = 0;
      }
    }
  }
}

/** G in Nyquist texture again, weighted by its curvatures. */
function refineNyquist(ws: Workspace, pattern: Cfa, ny: NyquistBounds): void {
  const { nyquist2, dgrb2, dgrb0, hcd, vcd, cfa, rgbgreen } = ws;
  for (let rr = ny.startRow; rr < ny.endRow; rr++) {
    for (let indx = rr * TS + ny.startCol + greenAtEven(pattern, rr); indx < rr * TS + ny.endCol; indx += 2) {
      const k = indx >> 1;
      if (!nyquist2[k]) continue;
      const a = 2 * ((indx - m1) >> 1), b = 2 * ((indx + p1) >> 1), c = 2 * ((indx - p1) >> 1), d = 2 * ((indx + m1) >> 1);
      const e = 2 * ((indx - v2) >> 1), g = 2 * ((indx - 2) >> 1), h = 2 * ((indx + 2) >> 1), i = 2 * ((indx + v2) >> 1);
      const j = 2 * ((indx - m2) >> 1), l = 2 * ((indx + p2) >> 1), m = 2 * ((indx - p2) >> 1), n = 2 * ((indx + m2) >> 1);
      const gvarh = f(EPSSQ + f(f(f(f(GQUINC0 * dgrb2[2 * k]) +
        f(GQUINC1 * sum4(dgrb2[a], dgrb2[b], dgrb2[c], dgrb2[d]))) +
        f(GQUINC2 * sum4(dgrb2[e], dgrb2[g], dgrb2[h], dgrb2[i]))) +
        f(GQUINC3 * sum4(dgrb2[j], dgrb2[l], dgrb2[m], dgrb2[n]))));
      const gvarv = f(EPSSQ + f(f(f(f(GQUINC0 * dgrb2[2 * k + 1]) +
        f(GQUINC1 * sum4(dgrb2[a + 1], dgrb2[b + 1], dgrb2[c + 1], dgrb2[d + 1]))) +
        f(GQUINC2 * sum4(dgrb2[e + 1], dgrb2[g + 1], dgrb2[h + 1], dgrb2[i + 1]))) +
        f(GQUINC3 * sum4(dgrb2[j + 1], dgrb2[l + 1], dgrb2[m + 1], dgrb2[n + 1]))));
      dgrb0[k] = f(f(hcd[indx] * gvarv) + f(vcd[indx] * gvarh)) / f(gvarv + gvarh);
      rgbgreen[indx] = cfa[indx] + dgrb0[k];
    }
  }
}

function diagonalGradients(ws: Workspace, pattern: Cfa, rr1: number, cc1: number): void {
  const { cfa, delp, delm, dgrbsq1p, dgrbsq1m } = ws;
  for (let rr = 6; rr < rr1 - 6; rr++) {
    if (greenAtEven(pattern, rr) === 0) {
      for (let cc = 6, indx = rr * TS + cc; cc < cc1 - 6; cc += 2, indx += 2) {
        const k = indx >> 1;
        delp[k] = Math.abs(f(cfa[indx + p1] - cfa[indx - p1]));
        delm[k] = Math.abs(f(cfa[indx + m1] - cfa[indx - m1]));
        const n = cfa[indx + 1];
        dgrbsq1p[k] = sq(f(n - cfa[indx + 1 - p1])) + sq(f(n - cfa[indx + 1 + p1]));
        dgrbsq1m[k] = sq(f(n - cfa[indx + 1 - m1])) + sq(f(n - cfa[indx + 1 + m1]));
      }
    } else {
      for (let cc = 6, indx = rr * TS + cc; cc < cc1 - 6; cc += 2, indx += 2) {
        const k = indx >> 1;
        const c0 = cfa[indx];
        dgrbsq1p[k] = sq(f(c0 - cfa[indx - p1])) + sq(f(c0 - cfa[indx + p1]));
        dgrbsq1m[k] = sq(f(c0 - cfa[indx - m1])) + sq(f(c0 - cfa[indx + m1]));
        delp[k] = Math.abs(f(cfa[indx + 1 + p1] - cfa[indx + 1 - p1]));
        delm[k] = Math.abs(f(cfa[indx + 1 + m1] - cfa[indx + 1 - m1]));
      }
    }
  }
}

/** R at B and B at R along both diagonals, and the weight between them. */
function diagonalRedBlue(ws: Workspace, pattern: Cfa, rr1: number, cc1: number, clipPt: number): void {
  const { cfa, delp, delm, dgrbsq1p, dgrbsq1m, rbm, rbp, pmwt } = ws;
  for (let rr = 8; rr < rr1 - 8; rr++) {
    for (let cc = 8 + greenAtEven(pattern, rr), indx = rr * TS + cc, indx1 = indx >> 1; cc < cc1 - 8; cc += 2, indx += 2, indx1++) {
      const c0 = cfa[indx];
      const e0 = f(EPS + c0);
      const crse = f(xmul2f(cfa[indx + m1]) / f(e0 + cfa[indx + m2]));
      const crnw = f(xmul2f(cfa[indx - m1]) / f(e0 + cfa[indx - m2]));
      const crne = f(xmul2f(cfa[indx + p1]) / f(e0 + cfa[indx + p2]));
      const crsw = f(xmul2f(cfa[indx - p1]) / f(e0 + cfa[indx - p2]));

      const rbse = Math.abs(f(1 - crse)) < ARTHRESH ? f(c0 * crse) : f(cfa[indx + m1] + xdiv2f(f(c0 - cfa[indx + m2])));
      const rbnw = Math.abs(f(1 - crnw)) < ARTHRESH ? f(c0 * crnw) : f(cfa[indx - m1] + xdiv2f(f(c0 - cfa[indx - m2])));
      const rbne = Math.abs(f(1 - crne)) < ARTHRESH ? f(c0 * crne) : f(cfa[indx + p1] + xdiv2f(f(c0 - cfa[indx + p2])));
      const rbsw = Math.abs(f(1 - crsw)) < ARTHRESH ? f(c0 * crsw) : f(cfa[indx - p1] + xdiv2f(f(c0 - cfa[indx - p2])));

      const wtse = f(f(f(EPS + delm[indx1]) + delm[(indx + m1) >> 1]) + delm[(indx + m2) >> 1]);
      const wtnw = f(f(f(EPS + delm[indx1]) + delm[(indx - m1) >> 1]) + delm[(indx - m2) >> 1]);
      const wtne = f(f(f(EPS + delp[indx1]) + delp[(indx + p1) >> 1]) + delp[(indx + p2) >> 1]);
      const wtsw = f(f(f(EPS + delp[indx1]) + delp[(indx - p1) >> 1]) + delp[(indx - p2) >> 1]);

      rbm[indx1] = f(f(wtse * rbnw) + f(wtnw * rbse)) / f(wtse + wtnw);
      rbp[indx1] = f(f(wtne * rbsw) + f(wtsw * rbne)) / f(wtne + wtsw);

      const rbvarm = f(EPSSQ + f(f(GAUSS_EVEN0 * sum4(dgrbsq1m[(indx - v1) >> 1], dgrbsq1m[(indx - 1) >> 1], dgrbsq1m[(indx + 1) >> 1], dgrbsq1m[(indx + v1) >> 1])) +
        f(GAUSS_EVEN1 * f(f(f(f(sum4(dgrbsq1m[(indx - v2 - 1) >> 1], dgrbsq1m[(indx - v2 + 1) >> 1], dgrbsq1m[(indx - 2 - v1) >> 1], dgrbsq1m[(indx + 2 - v1) >> 1]) +
          dgrbsq1m[(indx - 2 + v1) >> 1]) + dgrbsq1m[(indx + 2 + v1) >> 1]) + dgrbsq1m[(indx + v2 - 1) >> 1]) + dgrbsq1m[(indx + v2 + 1) >> 1]))));
      const rbvarp = f(EPSSQ + f(f(GAUSS_EVEN0 * sum4(dgrbsq1p[(indx - v1) >> 1], dgrbsq1p[(indx - 1) >> 1], dgrbsq1p[(indx + 1) >> 1], dgrbsq1p[(indx + v1) >> 1])) +
        f(GAUSS_EVEN1 * f(f(f(f(sum4(dgrbsq1p[(indx - v2 - 1) >> 1], dgrbsq1p[(indx - v2 + 1) >> 1], dgrbsq1p[(indx - 2 - v1) >> 1], dgrbsq1p[(indx + 2 - v1) >> 1]) +
          dgrbsq1p[(indx - 2 + v1) >> 1]) + dgrbsq1p[(indx + 2 + v1) >> 1]) + dgrbsq1p[(indx + v2 - 1) >> 1]) + dgrbsq1p[(indx + v2 + 1) >> 1]))));
      pmwt[indx1] = rbvarm / f(rbvarp + rbvarm);

      let p = rbp[indx1];
      if (p < c0) {
        if (xmul2f(p) < c0) {
          rbp[indx1] = median(p, cfa[indx - p1], cfa[indx + p1]);
        } else {
          const pwt = f(xmul2f(f(c0 - p)) / f(f(EPS + p) + c0));
          rbp[indx1] = f(pwt * p) + f(f(1 - pwt) * median(p, cfa[indx - p1], cfa[indx + p1]));
        }
      }
      let mm = rbm[indx1];
      if (mm < c0) {
        if (xmul2f(mm) < c0) {
          rbm[indx1] = median(mm, cfa[indx - m1], cfa[indx + m1]);
        } else {
          const mwt = f(xmul2f(f(c0 - mm)) / f(f(EPS + mm) + c0));
          rbm[indx1] = f(mwt * mm) + f(f(1 - mwt) * median(mm, cfa[indx - m1], cfa[indx + m1]));
        }
      }
      p = rbp[indx1];
      if (p > clipPt) rbp[indx1] = median(p, cfa[indx - p1], cfa[indx + p1]);
      mm = rbm[indx1];
      if (mm > clipPt) rbm[indx1] = median(mm, cfa[indx - m1], cfa[indx + m1]);
    }
  }
}

function redPlusBlue(ws: Workspace, pattern: Cfa, rr1: number, cc1: number): void {
  const { pmwt, cfa, rbm, rbp, rbint } = ws;
  for (let rr = 10; rr < rr1 - 10; rr++) {
    for (let cc = 10 + greenAtEven(pattern, rr), indx = rr * TS + cc, indx1 = indx >> 1; cc < cc1 - 10; cc += 2, indx += 2, indx1++) {
      const pmwtalt = xdiv4f(sum4(pmwt[(indx - m1) >> 1], pmwt[(indx + p1) >> 1], pmwt[(indx - p1) >> 1], pmwt[(indx + m1) >> 1]));
      if (Math.abs(f(0.5 - pmwt[indx1])) < Math.abs(f(0.5 - pmwtalt))) pmwt[indx1] = pmwtalt;
      const pm = pmwt[indx1];
      rbint[indx1] = xdiv2f(f(f(cfa[indx] + f(rbm[indx1] * f(1 - pm))) + f(rbp[indx1] * pm)));
    }
  }
}

/** G at R and B sites again, from R + B, where the diagonals discriminate better. */
function greenFromRedPlusBlue(ws: Workspace, pattern: Cfa, rr1: number, cc1: number, clipPt: number): void {
  const { hvwt, pmwt, rbint, cfa, dirwts0, dirwts1, rgbgreen, dgrb0 } = ws;
  for (let rr = 12; rr < rr1 - 12; rr++) {
    for (let cc = 12 + greenAtEven(pattern, rr), indx = rr * TS + cc, indx1 = indx >> 1; cc < cc1 - 12; cc += 2, indx += 2, indx1++) {
      const hv = hvwt[indx1];
      if (Math.abs(f(0.5 - pmwt[indx1])) < Math.abs(f(0.5 - hv))) continue;

      const rb = rbint[indx1];
      const e0 = f(EPS + rb);
      // As in RawTherapee: rbint is half width, so a step of v1 in it is two rows.
      const rbU = rbint[indx1 - v1], rbD = rbint[indx1 + v1], rbL = rbint[indx1 - 1], rbR = rbint[indx1 + 1];
      const cru = f((cfa[indx - v1] * 2) / f(e0 + rbU));
      const crd = f((cfa[indx + v1] * 2) / f(e0 + rbD));
      const crl = f((cfa[indx - 1] * 2) / f(e0 + rbL));
      const crr = f((cfa[indx + 1] * 2) / f(e0 + rbR));

      const gu = Math.abs(f(1 - cru)) < ARTHRESH ? f(rb * cru) : f(cfa[indx - v1] + xdiv2f(f(rb - rbU)));
      const gd = Math.abs(f(1 - crd)) < ARTHRESH ? f(rb * crd) : f(cfa[indx + v1] + xdiv2f(f(rb - rbD)));
      const gl = Math.abs(f(1 - crl)) < ARTHRESH ? f(rb * crl) : f(cfa[indx - 1] + xdiv2f(f(rb - rbL)));
      const gr = Math.abs(f(1 - crr)) < ARTHRESH ? f(rb * crr) : f(cfa[indx + 1] + xdiv2f(f(rb - rbR)));

      const dwU = dirwts0[indx - v1], dwD = dirwts0[indx + v1], dwL = dirwts1[indx - 1], dwR = dirwts1[indx + 1];
      let gintv = f(f(f(dwU * gd) + f(dwD * gu)) / f(dwD + dwU));
      let ginth = f(f(f(dwL * gr) + f(dwR * gl)) / f(dwL + dwR));

      if (gintv < rb) {
        if (f(2 * gintv) < rb) {
          gintv = median(gintv, cfa[indx - v1], cfa[indx + v1]);
        } else {
          const vwt = f((2 * f(rb - gintv)) / f(f(EPS + gintv) + rb));
          gintv = f(f(vwt * gintv) + f(f(1 - vwt) * median(gintv, cfa[indx - v1], cfa[indx + v1])));
        }
      }
      if (ginth < rb) {
        if (f(2 * ginth) < rb) {
          ginth = median(ginth, cfa[indx - 1], cfa[indx + 1]);
        } else {
          const hwt = f((2 * f(rb - ginth)) / f(f(EPS + ginth) + rb));
          ginth = f(f(hwt * ginth) + f(f(1 - hwt) * median(ginth, cfa[indx - 1], cfa[indx + 1])));
        }
      }
      if (ginth > clipPt) ginth = median(ginth, cfa[indx - 1], cfa[indx + 1]);
      if (gintv > clipPt) gintv = median(gintv, cfa[indx - v1], cfa[indx + v1]);

      rgbgreen[indx] = f(ginth * f(1 - hv)) + f(gintv * hv);
      dgrb0[indx1] = rgbgreen[indx] - cfa[indx];
    }
  }
}

/** G - B split out of G - R at B sites, then each interpolated at the other
 *  colour's sites. */
function chrominance(ws: Workspace, pattern: Cfa, rr1: number, cc1: number): void {
  const { dgrb0, dgrb1 } = ws;
  let ex: number, ey: number;
  if (pattern[0] === 1) {
    if (pattern[1] === 0) {
      ey = 0;
      ex = 1;
    } else {
      ey = 1;
      ex = 0;
    }
  } else if (pattern[0] === 0) {
    ey = 0;
    ex = 0;
  } else {
    ey = 1;
    ex = 1;
  }
  for (let rr = 13 - ey; rr < rr1 - 12; rr += 2) {
    for (let indx1 = (rr * TS + 13 - ex) >> 1; indx1 < (rr * TS + cc1 - 12) >> 1; indx1++) {
      dgrb1[indx1] = dgrb0[indx1];
      dgrb0[indx1] = 0;
    }
  }

  for (let rr = 14; rr < rr1 - 14; rr++) {
    const cc0 = 14 + greenAtEven(pattern, rr);
    const d = pattern[((rr & 1) << 1) | (cc0 & 1)] >> 1 === 0 ? dgrb1 : dgrb0;
    for (let cc = cc0, indx = rr * TS + cc; cc < cc1 - 14; cc += 2, indx += 2) {
      const nw = d[(indx - m1) >> 1], se = d[(indx + m1) >> 1], ne = d[(indx + p1) >> 1], sw = d[(indx - p1) >> 1];
      const nw3 = d[(indx - m3) >> 1], se3 = d[(indx + m3) >> 1], ne3 = d[(indx + p3) >> 1], sw3 = d[(indx - p3) >> 1];
      const wtnw = f(1 / f(f(f(EPS + Math.abs(f(nw - se))) + Math.abs(f(nw - nw3))) + Math.abs(f(se - nw3))));
      const wtne = f(1 / f(f(f(EPS + Math.abs(f(ne - sw))) + Math.abs(f(ne - ne3))) + Math.abs(f(sw - ne3))));
      const wtsw = f(1 / f(f(f(EPS + Math.abs(f(sw - ne))) + Math.abs(f(sw - se3))) + Math.abs(f(ne - sw3))));
      const wtse = f(1 / f(f(f(EPS + Math.abs(f(se - nw))) + Math.abs(f(se - sw3))) + Math.abs(f(nw - se3))));

      const tnw = f(f(f(f(C1325 * nw) - f(C0175 * nw3)) - f(C0075 * d[(indx - m1 - 2) >> 1])) - f(C0075 * d[(indx - m1 - v2) >> 1]));
      const tne = f(f(f(f(C1325 * ne) - f(C0175 * ne3)) - f(C0075 * d[(indx + p1 + 2) >> 1])) - f(C0075 * d[(indx + p1 + v2) >> 1]));
      const tsw = f(f(f(f(C1325 * sw) - f(C0175 * sw3)) - f(C0075 * d[(indx - p1 - 2) >> 1])) - f(C0075 * d[(indx - p1 - v2) >> 1]));
      const tse = f(f(f(f(C1325 * se) - f(C0175 * se3)) - f(C0075 * d[(indx + m1 + 2) >> 1])) - f(C0075 * d[(indx + m1 + v2) >> 1]));

      d[indx >> 1] = f(f(f(f(wtnw * tnw) + f(wtne * tne)) + f(wtsw * tsw)) + f(wtse * tse)) / sum4(wtnw, wtne, wtsw, wtse);
    }
  }
}

function weightNorm(hvwt: Float32Array, indx: number): number {
  return f(1 / f(f(f(f(hvwt[(indx - v1) >> 1] + 2) - hvwt[(indx + 1) >> 1]) - hvwt[(indx - 1) >> 1]) + hvwt[(indx + v1) >> 1]));
}

function weighted(hvwt: Float32Array, d: Float32Array, indx: number): number {
  const u = (indx - v1) >> 1, r = (indx + 1) >> 1, l = (indx - 1) >> 1, dn = (indx + v1) >> 1;
  return f(f(f(f(hvwt[u] * d[u]) + f(f(1 - hvwt[r]) * d[r])) + f(f(1 - hvwt[l]) * d[l])) + f(hvwt[dn] * d[dn]));
}

function writeOut(ws: Workspace, pattern: Cfa, out: Planes, width: number, top: number, left: number, rr1: number, cc1: number): void {
  const { rgbgreen, hvwt, dgrb0, dgrb1 } = ws;
  const { red, green, blue } = out;
  for (let rr = 16; rr < rr1 - 16; rr++) {
    let o = (rr + top) * width + left + 16;
    let indx = rr * TS + 16;
    const end = rr * TS + cc1 - 16 - (cc1 & 1);
    if (greenAtEven(pattern, rr) === 1) {
      for (; indx < end; indx++, o++) {
        const temp = weightNorm(hvwt, indx);
        red[o] = clampLow(f(65535 * f(rgbgreen[indx] - f(weighted(hvwt, dgrb0, indx) * temp))));
        blue[o] = clampLow(f(65535 * f(rgbgreen[indx] - f(weighted(hvwt, dgrb1, indx) * temp))));
        indx++;
        o++;
        red[o] = clampLow(f(65535 * f(rgbgreen[indx] - dgrb0[indx >> 1])));
        blue[o] = clampLow(f(65535 * f(rgbgreen[indx] - dgrb1[indx >> 1])));
      }
      if (cc1 & 1) {
        const temp = weightNorm(hvwt, indx);
        red[o] = clampLow(f(65535 * f(rgbgreen[indx] - f(weighted(hvwt, dgrb0, indx) * temp))));
        blue[o] = clampLow(f(65535 * f(rgbgreen[indx] - f(weighted(hvwt, dgrb1, indx) * temp))));
      }
    } else {
      for (; indx < end; indx++, o++) {
        red[o] = clampLow(f(65535 * f(rgbgreen[indx] - dgrb0[indx >> 1])));
        blue[o] = clampLow(f(65535 * f(rgbgreen[indx] - dgrb1[indx >> 1])));
        indx++;
        o++;
        const temp = weightNorm(hvwt, indx);
        red[o] = clampLow(f(65535 * f(rgbgreen[indx] - f(weighted(hvwt, dgrb0, indx) * temp))));
        blue[o] = clampLow(f(65535 * f(rgbgreen[indx] - f(weighted(hvwt, dgrb1, indx) * temp))));
      }
      if (cc1 & 1) {
        red[o] = clampLow(f(65535 * f(rgbgreen[indx] - dgrb0[indx >> 1])));
        blue[o] = clampLow(f(65535 * f(rgbgreen[indx] - dgrb1[indx >> 1])));
      }
    }
  }

  for (let rr = 16; rr < rr1 - 16; rr++) {
    const o = (rr + top) * width + left;
    for (let cc = 16; cc < cc1 - 16; cc++) green[o + cc] = clampLow(f(65535 * rgbgreen[rr * TS + cc]));
  }
}
