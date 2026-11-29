// Demosaic, a Safelight extension (GPL-3.0-or-later).
// RawTherapee 5.13's Gaussian blur on its scalar path for sigma 0.6 to 25
// (rtengine/gauss.cc gaussianBlur: gaussHorizontal then gaussVertical): the
// Young-van Vliet recursive filter with Triggs-Sdika boundaries, along rows
// then columns, in double with each pass's result stored as float. gauss.cc:
// Copyright (c) 2004-2010 Gabor Horvath, GPL-3.0-or-later.

interface Coefficients {
  B: number;
  b1: number;
  b2: number;
  b3: number;
  /** Row-major 3x3. */
  M: Float64Array;
}

/** calculateYvVFactors<double>, with M divided as the scalar passes divide it. */
function coefficients(sigma: number): Coefficients {
  const q = sigma < 2.5 ? 3.97156 - 4.14554 * Math.sqrt(1.0 - 0.26891 * sigma) : 0.98711 * sigma - 0.9633;
  const b0 = 1.57825 + 2.44413 * q + 1.4281 * q * q + 0.422205 * q * q * q;
  let b1 = 2.44413 * q + 2.85619 * q * q + 1.26661 * q * q * q;
  let b2 = -1.4281 * q * q - 1.26661 * q * q * q;
  let b3 = 0.422205 * q * q * q;
  const B = 1.0 - (b1 + b2 + b3) / b0;
  b1 /= b0;
  b2 /= b0;
  b3 /= b0;
  const M = Float64Array.of(
    -b3 * b1 + 1.0 - b3 * b3 - b2,
    (b3 + b1) * (b2 + b3 * b1),
    b3 * (b1 + b3 * b2),
    b1 + b3 * b2,
    -(b2 - 1.0) * (b2 + b3 * b1),
    -(b3 * b1 + b3 * b3 + b2 - 1.0) * b3,
    b3 * b1 + b2 + b1 * b1 - b2 * b2,
    b1 * b2 + b3 * b2 * b2 - b1 * b3 * b3 - b3 * b3 * b3 - b3 * b2 + b3,
    b3 * (b1 + b3 * b2),
  );
  for (let i = 0; i < 9; i++) M[i] /= (1.0 + b1 - b2 + b3) * (1.0 + b2 + (b1 - b3) * b3);
  return { B, b1, b2, b3, M };
}

/** `lines` lines of `n` values blurred in place: value j of line k at
 *  `start + k + j * step`. `tmp` holds n * lines doubles. */
function blurLines(data: Float32Array, start: number, step: number, n: number, lines: number, k: Coefficients, tmp: Float64Array): void {
  const { B, b1, b2, b3, M } = k;
  const m00 = M[0], m01 = M[1], m02 = M[2], m10 = M[3], m11 = M[4], m12 = M[5], m20 = M[6], m21 = M[7], m22 = M[8];
  for (let l = 0; l < lines; l++) {
    const s0 = data[start + l];
    const t0 = B * s0 + b1 * s0 + b2 * s0 + b3 * s0;
    const t1 = B * data[start + l + step] + b1 * t0 + b2 * s0 + b3 * s0;
    tmp[l] = t0;
    tmp[lines + l] = t1;
    tmp[2 * lines + l] = B * data[start + l + 2 * step] + b1 * t1 + b2 * t0 + b3 * s0;
  }
  for (let j = 3; j < n; j++) {
    const row = j * lines;
    const src = start + j * step;
    for (let l = 0; l < lines; l++) {
      const t = row + l;
      tmp[t] = B * data[src + l] + b1 * tmp[t - lines] + b2 * tmp[t - 2 * lines] + b3 * tmp[t - 3 * lines];
    }
  }
  const last = (n - 1) * lines;
  for (let l = 0; l < lines; l++) {
    const s = data[start + (n - 1) * step + l];
    const d0 = tmp[last + l] - s;
    const d1 = tmp[last - lines + l] - s;
    const d2 = tmp[last - 2 * lines + l] - s;
    const wm1 = s + m00 * d0 + m01 * d1 + m02 * d2;
    const w = s + m10 * d0 + m11 * d1 + m12 * d2;
    const wp1 = s + m20 * d0 + m21 * d1 + m22 * d2;
    tmp[last + l] = wm1;
    const t2 = B * tmp[last - lines + l] + b1 * wm1 + b2 * w + b3 * wp1;
    tmp[last - lines + l] = t2;
    tmp[last - 2 * lines + l] = B * tmp[last - 2 * lines + l] + b1 * t2 + b2 * wm1 + b3 * w;
  }
  for (let j = n - 4; j >= 0; j--) {
    const row = j * lines;
    for (let l = 0; l < lines; l++) {
      const t = row + l;
      tmp[t] = B * tmp[t] + b1 * tmp[t + lines] + b2 * tmp[t + 2 * lines] + b3 * tmp[t + 3 * lines];
    }
  }
  for (let j = 0; j < n; j++) {
    const row = j * lines;
    const dst = start + j * step;
    for (let l = 0; l < lines; l++) data[dst + l] = tmp[row + l];
  }
}

/** Columns blurred together: the same sums as one at a time, in fewer passes over memory. */
export const COLUMN_BLOCK = 8;

function checkSigma(sigma: number): void {
  if (!(sigma >= 0.6 && sigma < 25)) throw new RangeError(`gaussianBlur takes sigma 0.6 to 25, not ${sigma}`);
}

/** The blur's first pass, along rows `start` to `end` of `plane` (`width` wide):
 *  each row on its own, so bands of rows can run apart. */
export function blurRows(plane: Float32Array, width: number, start: number, end: number, sigma: number): void {
  checkSigma(sigma);
  const k = coefficients(sigma);
  const tmp = new Float64Array(width);
  for (let i = start; i < end; i++) blurLines(plane, i * width, 1, width, 1, k, tmp);
}

/** The blur's second pass, down columns `start` to `end` (a multiple of
 *  COLUMN_BLOCK, or the last): each column on its own, so ranges of columns
 *  can run apart once every row is done. */
export function blurColumns(plane: Float32Array, width: number, height: number, start: number, end: number, sigma: number): void {
  checkSigma(sigma);
  const k = coefficients(sigma);
  const tmp = new Float64Array(height * COLUMN_BLOCK);
  for (let i = start; i < end; i += COLUMN_BLOCK) blurLines(plane, i, width, height, Math.min(COLUMN_BLOCK, end - i), k, tmp);
}

/** `plane` (`width` x `height`, each at least 3) blurred in place with
 *  `sigma` from 0.6 to 25. */
export function gaussianBlur(plane: Float32Array, width: number, height: number, sigma: number): void {
  blurRows(plane, width, 0, height, sigma);
  blurColumns(plane, width, height, 0, width, sigma);
}
