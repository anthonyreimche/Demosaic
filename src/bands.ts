// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The image split into bands of rows, one a worker. Each band is demosaiced
// with at least `halo` more rows above and below than it keeps, so the rows
// it keeps come out exactly as one pass over the whole image would make them:
// every method's result at a pixel depends only on samples closer than the
// halo, and each treats the edge of what it is given as the image's edge. The
// tiled methods' results also depend a little on where a pixel falls in its
// tile, so a band's rows start on the whole image's tile grid.

import { demosaicLocal } from "./demosaic";
import { planesOf, type Mosaic, type Planes } from "./demosaic/types";
import type { Cfa } from "./mosaic";
import type { DemosaicOptions, Method } from "./options";

/** Rows `start` (inclusive) to `end` (exclusive). */
export interface Band {
  start: number;
  end: number;
}

/** Bands start on a multiple of this: even rows keep the filter pattern's
 *  phase, and RawTherapee's pre-demosaic white balance sums 8x8 blocks. */
export const BAND_ALIGN = 8;

/** Rows each side of a band that its method needs to see. */
export const HALO: Record<Method, number> = {
  amaze: 48,
  rcd: 48,
  lmmse: 24,
  vng4: 8,
  "amaze-vng4": 48,
  "rcd-vng4": 48,
};

/** The row step of a method's tiles: what a band's first row aligns to. RCD
 *  steps 194 - 2 * 9 rows, AMaZE 160 - 2 * 16; the others aren't tiled. */
export const TILE_ROWS: Record<Method, number> = {
  amaze: 128,
  rcd: 176,
  lmmse: 2,
  vng4: 2,
  "amaze-vng4": 128,
  "rcd-vng4": 176,
};

/** `height` rows split into at most `count` bands, each but the last a
 *  multiple of BAND_ALIGN rows and none shorter than `minRows`. */
export function bandsOf(height: number, count: number, minRows = 256): Band[] {
  const most = Math.max(1, Math.min(count, Math.floor(height / minRows)));
  const step = Math.ceil(height / most / BAND_ALIGN) * BAND_ALIGN;
  const bands: Band[] = [];
  for (let start = 0; start < height; start += step) bands.push({ start, end: Math.min(height, start + step) });
  return bands;
}

/** AMaZE's last tile row fills its border up to this many rows past the tile
 *  when the image ends 1 to this many rows past a tile step, over buffers the
 *  next tiles read: RawTherapee does it, so a whole image has it, and a band
 *  that ends short of the image mustn't end there. */
const TILE_OVERRUN = 15;

/** The rows a band is demosaiced from: the band and its halo, inside the
 *  image, starting on a multiple of `tileRows`, and ending on the image's end
 *  or more than TILE_OVERRUN rows past a tile step. */
export function reachOf(band: Band, height: number, halo: number, tileRows: number): Band {
  const start = Math.max(0, Math.floor((band.start - halo) / tileRows) * tileRows);
  let end = Math.min(height, band.end + halo);
  const past = (end - start) % tileRows;
  if (end < height && past > 0 && past <= TILE_OVERRUN) end = Math.min(height, end + TILE_OVERRUN + 1 - past);
  return { start, end };
}

/** `samples` (the whole image's, `width` wide) rows `rows` as a mosaic of their
 *  own. `rows.start` is even, so the pattern's phase holds. */
export function mosaicOfRows(samples: Float32Array, width: number, cfa: Cfa, clipGain: number, rows: Band): Mosaic {
  return { width, height: rows.end - rows.start, cfa, clipGain, data: samples.subarray(rows.start * width, rows.end * width) };
}

/** The band's rows of the image demosaiced with `options`' method (a dual
 *  method's detail method alone: its blend needs the whole image), written
 *  into `out`, the whole image's planes. */
export function demosaicBand(samples: Float32Array, width: number, height: number, cfa: Cfa, clipGain: number, band: Band, options: DemosaicOptions, out: Planes): void {
  const rows = reachOf(band, height, HALO[options.method], TILE_ROWS[options.method]);
  const local = planesOf(width, rows.end - rows.start);
  demosaicLocal(mosaicOfRows(samples, width, cfa, clipGain, rows), options, local);
  const from = (band.start - rows.start) * width;
  const to = (band.end - rows.start) * width;
  out.red.set(local.red.subarray(from, to), band.start * width);
  out.green.set(local.green.subarray(from, to), band.start * width);
  out.blue.set(local.blue.subarray(from, to), band.start * width);
}
