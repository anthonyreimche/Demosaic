// LibRaw's output as the decoder gets it, built from a scene of known linear
// colours: three 16-bit channels a pixel, Rec. 709 encoded, only the colour
// of the pixel's filter set (or, binned, all three).

import { colourAt, linearOfCode, type Cfa, type LibRawImage } from "../../src/mosaic";

export const RGGB: Cfa = [0, 1, 1, 2];
export const GBRG: Cfa = [1, 2, 0, 1];

/** A scene: the linear value, 0 to 65535 at white, of `colour` at (row, col). */
export type Scene = (row: number, col: number, colour: number) => number;

export const flat = (r: number, g: number, b: number): Scene => (_row, _col, colour) => [r, g, b][colour];

/** The 16-bit code LibRaw's output carries for linear `v`: the nearest the
 *  decoder's table takes back. */
export function encode(v: number): number {
  const table = linearOfCode();
  let lo = 0;
  let hi = 65535;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (table[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && Math.abs(table[lo - 1] - v) < Math.abs(table[lo] - v) ? lo - 1 : lo;
}

/** LibRaw's no-interpolation output of `scene` through `cfa`. */
export function mosaicImage(scene: Scene, width: number, height: number, cfa: Cfa): LibRawImage {
  const data = new Uint16Array(width * height * 3);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const c = colourAt(cfa, row, col);
      data[(row * width + col) * 3 + c] = encode(scene(row, col, c));
    }
  }
  return { width, height, colors: 3, data };
}

/** LibRaw's half-size output of `scene`: every colour at every pixel. */
export function binnedImage(scene: Scene, width: number, height: number): LibRawImage {
  const data = new Uint16Array(width * height * 3);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      for (let c = 0; c < 3; c++) data[(row * width + col) * 3 + c] = encode(scene(row, col, c));
    }
  }
  return { width, height, colors: 3, data };
}
