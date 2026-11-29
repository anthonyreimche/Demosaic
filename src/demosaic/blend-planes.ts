// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The last step of RawTherapee's dual demosaic (dual_demosaic_RT.cc): each
// pixel the detail method's result where the contrast mask is 1, the flat
// method's where it is 0, in between by RawTherapee's intp. GPL-3.0-or-later.

import type { Planes } from "./types";

/** intp(a, b, c) = a * b + (1 - a) * c, as RawTherapee computes it, rounded
 *  to float as its float arithmetic rounds it. */
const intp = (a: number, b: number, c: number): number => Math.fround(Math.fround(a * Math.fround(b - c)) + c);

/** Blends `flat` into `detail` in place by `mask`, at indexes `from` to `to`
 *  of `detail` and `mask`; `flat` holds index i at i - `flatOffset`. */
export function blendFlat(detail: Planes, flat: Planes, mask: Float32Array, from: number, to: number, flatOffset = 0): void {
  for (const c of ["red", "green", "blue"] as const) {
    const d = detail[c];
    const f = flat[c];
    for (let i = from; i < to; i++) d[i] = intp(mask[i], d[i], f[i - flatOffset]);
  }
}
