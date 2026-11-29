// Demosaic, a Safelight extension (GPL-3.0-or-later).
// RawTherapee 5.13's dual demosaic (rtengine/dual_demosaic_RT.cc, Copyright
// (c) 2018 Ingo Weyrich): a detail method where the image has contrast, VNG4
// where it is flat, blended by a mask built from the detail method's
// luminance (rtengine/rt_algo.cc buildBlendMask, calcContrastThreshold,
// tileAverage, tileVariance, calcBlendFactor, Copyright (c) 2017-2018 Ingo
// Weyrich), on the scalar path, in float as RawTherapee rounds it. All
// GPL-3.0-or-later.

import { blendFlat } from "./blend-planes";
import { gaussianBlur } from "./gauss";
import { rgbToL } from "./luminance";
import { planesOf, type Mosaic, type Planes } from "./types";
import { vng4 } from "./vng4";

const f = Math.fround;

const MIN_LUMINANCE = 2000;
const MAX_LUMINANCE = 20000;
const MIN_TILE_VARIANCE = 0.5;
const CONTRAST_SCALE = f(0.0625 / f(327.68));

/** calcBlendFactor: a sigmoid of `val`, 0.5 at `threshold`. */
function blendFactor(val: number, threshold: number): number {
  const x = f(-16 + f(f(16 / threshold) * val));
  return f(0.5 * f(1 + f(x / f(Math.sqrt(f(1 + f(x * x)))))));
}

/** The local contrast of `luminance` at (i, j), at least 2 from every edge. */
function contrastAt(luminance: Float32Array, width: number, j: number, i: number): number {
  const p = j * width + i;
  const a = f(luminance[p + 1] - luminance[p - 1]);
  const b = f(luminance[p + width] - luminance[p - width]);
  const c = f(luminance[p + 2] - luminance[p - 2]);
  const d = f(luminance[p + 2 * width] - luminance[p - 2 * width]);
  return f(f(Math.sqrt(f(f(f(f(a * a) + f(b * b)) + f(c * c)) + f(d * d)))) * CONTRAST_SCALE);
}

function tileAverage(luminance: Float32Array, width: number, tileY: number, tileX: number, size: number): number {
  let avg = 0;
  for (let y = tileY; y < tileY + size; y++) for (let x = tileX, p = y * width + x; x < tileX + size; x++, p++) avg = f(avg + luminance[p]);
  return f(avg / (size * size));
}

function tileVariance(luminance: Float32Array, width: number, tileY: number, tileX: number, size: number, avg: number): number {
  let variance = 0;
  for (let y = tileY; y < tileY + size; y++) {
    for (let x = tileX, p = y * width + x; x < tileX + size; x++, p++) {
      const d = f(luminance[p] - avg);
      variance = f(variance + f(d * d));
    }
  }
  return f(variance / f(size * size * avg));
}

/** The tile's variance, or Infinity for a tile too dark, too bright or too flat. */
function score(avg: number, variance: number): number {
  if (avg < MIN_LUMINANCE || avg > MAX_LUMINANCE) return Infinity;
  return variance < MIN_TILE_VARIANCE ? Infinity : variance;
}

function tileScore(luminance: Float32Array, width: number, tileY: number, tileX: number, size: number): number {
  const avg = tileAverage(luminance, width, tileY, tileX, size);
  if (avg < MIN_LUMINANCE || avg > MAX_LUMINANCE) return Infinity;
  return score(avg, tileVariance(luminance, width, tileY, tileX, size, avg));
}

/** tileScore of the `count` tiles at (tileY, j * skip) into `out`. Four
 *  tiles are summed side by side, each in its own order, so the sums don't
 *  wait on one another. */
function tileScores(luminance: Float32Array, width: number, tileY: number, size: number, skip: number, count: number, out: Float64Array): void {
  const n = size * size;
  let j = 0;
  for (; j + 4 <= count; j += 4) {
    let a0 = 0, a1 = 0, a2 = 0, a3 = 0;
    for (let y = tileY; y < tileY + size; y++) {
      for (let p = y * width + j * skip, end = p + size; p < end; p++) {
        a0 = f(a0 + luminance[p]);
        a1 = f(a1 + luminance[p + skip]);
        a2 = f(a2 + luminance[p + 2 * skip]);
        a3 = f(a3 + luminance[p + 3 * skip]);
      }
    }
    a0 = f(a0 / n);
    a1 = f(a1 / n);
    a2 = f(a2 / n);
    a3 = f(a3 / n);
    let v0 = 0, v1 = 0, v2 = 0, v3 = 0;
    for (let y = tileY; y < tileY + size; y++) {
      for (let p = y * width + j * skip, end = p + size; p < end; p++) {
        const d0 = f(luminance[p] - a0);
        const d1 = f(luminance[p + skip] - a1);
        const d2 = f(luminance[p + 2 * skip] - a2);
        const d3 = f(luminance[p + 3 * skip] - a3);
        v0 = f(v0 + f(d0 * d0));
        v1 = f(v1 + f(d1 * d1));
        v2 = f(v2 + f(d2 * d2));
        v3 = f(v3 + f(d3 * d3));
      }
    }
    out[j] = score(a0, f(v0 / f(n * a0)));
    out[j + 1] = score(a1, f(v1 / f(n * a1)));
    out[j + 2] = score(a2, f(v2 / f(n * a2)));
    out[j + 3] = score(a3, f(v3 / f(n * a3)));
  }
  for (; j < count; j++) out[j] = tileScore(luminance, width, tileY, j * skip, size);
}

/** The first of the threshold steps 0.01 to 0.99 at which no more than 1% of
 *  the tile would take the detail method, plus 0.01. */
function calcContrastThreshold(luminance: Float32Array, width: number, tileY: number, tileX: number, size: number): number {
  const inner = size - 4;
  const contrast = new Float32Array(inner * inner);
  for (let j = tileY + 2; j < tileY + size - 2; j++) {
    for (let i = tileX + 2; i < tileX + size - 2; i++) contrast[(j - tileY - 2) * inner + i - tileX - 2] = contrastAt(luminance, width, j, i);
  }
  const limit = f((inner * inner) / 100);
  let c = 1;
  for (; c < 100; c++) {
    const threshold = f(c / 100);
    let sum = 0;
    for (let k = 0; k < contrast.length; k++) sum = f(sum + blendFactor(contrast[k], threshold));
    if (sum <= limit) break;
  }
  return f((c + 1) / 100);
}

/** buildBlendMask's Auto threshold: from the flattest usable tile, 0 for none. */
function autoThreshold(luminance: Float32Array, width: number, height: number): number {
  for (let pass = 0; pass < 2; pass++) {
    const size = 80 / (pass + 1);
    const skip = pass === 0 ? size : size / 4;
    const tilesW = Math.max(0, Math.trunc(width / skip) - 3 * pass);
    const tilesH = Math.max(0, Math.trunc(height / skip) - 3 * pass);
    let minVar = Infinity;
    let minI = 0;
    let minJ = 0;
    const scores = new Float64Array(tilesW);
    for (let i = 0; i < tilesH; i++) {
      tileScores(luminance, width, i * skip, size, skip, tilesW, scores);
      for (let j = 0; j < tilesW; j++) {
        const v = scores[j];
        if (v < minVar) {
          minVar = v;
          minI = i;
          minJ = j;
        }
      }
    }
    if (!(minVar <= 1 || pass === 1)) continue;
    const minY = skip * minI;
    const minX = skip * minJ;
    if (pass === 0) return calcContrastThreshold(luminance, width, minY, minX, size);

    // Every tile position within `skip` of the best one on the grid.
    const yStart = Math.max(minY - skip, 0);
    const xStart = Math.max(minX - skip, 0);
    const yEnd = Math.min(minY + skip, height - size);
    const xEnd = Math.min(minX + skip, width - size);
    let bestVar = Infinity;
    let bestY = 0;
    let bestX = 0;
    for (let y = yStart; y <= yEnd; y++) {
      for (let x = xStart; x <= xEnd; x++) {
        const v = tileScore(luminance, width, y, x, size);
        if (v < bestVar) {
          bestVar = v;
          bestY = y - yStart;
          bestX = x - xStart;
        }
      }
    }
    return bestVar <= 8 ? calcContrastThreshold(luminance, width, yStart + bestY, xStart + bestX, size) : 0;
  }
  return 0;
}

/** buildBlendMask: the blend plane for `luminance` at `threshold` (float),
 *  or Auto's. Returns the plane and the threshold used. */
export function buildBlendMask(luminance: Float32Array, width: number, height: number, threshold: number, auto: boolean): { blend: Float32Array; threshold: number } {
  const used = maskThreshold(luminance, width, height, threshold, auto);
  const blend = new Float32Array(width * height);
  if (used === 0) {
    blend.fill(1);
    return { blend, threshold: used };
  }
  blendRows(luminance, blend, width, height, used, 0, height);
  blendEdges(blend, width, height);
  gaussianBlur(blend, width, height, 2.0);
  return { blend, threshold: used };
}

/** The threshold buildBlendMask works at (float, 0 to 1): `threshold`, or
 *  Auto's from the whole image. 0 makes the mask all 1. */
export function maskThreshold(luminance: Float32Array, width: number, height: number, threshold: number, auto: boolean): number {
  return auto ? autoThreshold(luminance, width, height) : threshold;
}

/** buildBlendMask's blend factors on rows `start` to `end` (those of them two
 *  or more rows inside the image), before its edges and blur. */
export function blendRows(luminance: Float32Array, blend: Float32Array, width: number, height: number, threshold: number, start: number, end: number): void {
  for (let j = Math.max(2, start); j < Math.min(height - 2, end); j++) {
    for (let i = 2, p = j * width + 2; i < width - 2; i++, p++) blend[p] = blendFactor(contrastAt(luminance, width, j, i), threshold);
  }
}

/** buildBlendMask's outer two rows and columns, copied from the nearest it computed. */
export function blendEdges(blend: Float32Array, width: number, height: number): void {
  for (let j = 0; j < 2; j++) blend.copyWithin(j * width + 2, 2 * width + 2, 3 * width - 2);
  for (let j = height - 2; j < height; j++) blend.copyWithin(j * width + 2, (height - 3) * width + 2, (height - 2) * width - 2);
  for (let j = 0; j < height; j++) {
    const row = j * width;
    blend[row] = blend[row + 1] = blend[row + 2];
    blend[row + width - 2] = blend[row + width - 1] = blend[row + width - 3];
  }
}

/** The contrast mask for the detail method's `detail` planes: 1 where the
 *  detail method stands, 0 where VNG4 does; null when the detail method
 *  stands everywhere (threshold 0, auto off). `contrast` 0 to 100; the
 *  threshold returned is the one used, 0 to 100. */
export function contrastMask(detail: Planes, width: number, height: number, contrast: number, auto: boolean): { mask: Float32Array | null; threshold: number } {
  if (contrast === 0 && !auto) return { mask: null, threshold: 0 };
  const luminance = new Float32Array(width * height);
  rgbToL(detail.red, detail.green, detail.blue, luminance);
  const { blend, threshold } = buildBlendMask(luminance, width, height, f(contrast / 100), auto);
  return { mask: blend, threshold: f(threshold * 100) };
}

/** The detail method's result blended with VNG4's by the contrast mask, into
 *  `out`. Returns the threshold used, 0 to 100. */
export function dual(mosaic: Mosaic, detail: (mosaic: Mosaic, out: Planes) => void, contrast: number, auto: boolean, out: Planes): number {
  detail(mosaic, out);
  const { mask, threshold } = contrastMask(out, mosaic.width, mosaic.height, contrast, auto);
  if (!mask) return threshold;
  const flat = planesOf(mosaic.width, mosaic.height);
  vng4(mosaic, flat);
  blendFlat(out, flat, mask, 0, mosaic.width * mosaic.height);
  return threshold;
}
