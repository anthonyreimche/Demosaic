// Demosaic, a Safelight extension (GPL-3.0-or-later).
// RawTherapee's border_interpolate (rtengine/demosaic_algos.cc), which the
// demosaic methods run on the pixels within `border` of the edge they leave:
// each missing colour the mean of its samples in the 3x3 around the pixel,
// the pixel's own colour its sample. Summed and divided in float, in
// RawTherapee's order. GPL-3.0-or-later.

import type { Cfa } from "../mosaic";
import type { Mosaic, Planes } from "./types";

const f = Math.fround;

function fill(data: Float32Array, width: number, height: number, cfa: Cfa, out: Planes, i: number, j: number): void {
  let s0 = 0, s1 = 0, s2 = 0;
  let n0 = 0, n1 = 0, n2 = 0;
  const rowFrom = i > 0 ? i - 1 : 0;
  const rowTo = i + 2 < height ? i + 2 : height;
  const colFrom = j > 0 ? j - 1 : 0;
  const colTo = j + 2 < width ? j + 2 : width;
  for (let i1 = rowFrom; i1 < rowTo; i1++) {
    const phase = (i1 & 1) << 1;
    for (let j1 = colFrom; j1 < colTo; j1++) {
      const v = data[i1 * width + j1];
      const c = cfa[phase | (j1 & 1)];
      if (c === 0) {
        s0 = f(s0 + v);
        n0++;
      } else if (c === 1) {
        s1 = f(s1 + v);
        n1++;
      } else {
        s2 = f(s2 + v);
        n2++;
      }
    }
  }
  const at = i * width + j;
  const own = cfa[((i & 1) << 1) | (j & 1)];
  out.red[at] = own === 0 ? data[at] : s0 / n0;
  out.green[at] = own === 1 ? data[at] : s1 / n1;
  out.blue[at] = own === 2 ? data[at] : s2 / n2;
}

export function borderInterpolate(mosaic: Mosaic, border: number, out: Planes): void {
  const { width, height, cfa, data } = mosaic;
  for (let i = 0; i < height; i++) {
    for (let j = 0; j < border; j++) fill(data, width, height, cfa, out, i, j);
    for (let j = width - border; j < width; j++) fill(data, width, height, cfa, out, i, j);
  }
  for (let i = 0; i < border; i++) for (let j = border; j < width - border; j++) fill(data, width, height, cfa, out, i, j);
  for (let i = height - border; i < height; i++) for (let j = border; j < width - border; j++) fill(data, width, height, cfa, out, i, j);
}
