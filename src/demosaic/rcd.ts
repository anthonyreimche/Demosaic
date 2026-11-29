// Demosaic, a Safelight extension (GPL-3.0-or-later).
// Ratio Corrected Demosaicing, ported from RawTherapee 5.13
// (rtengine/rcd_demosaic.cc, tiled version, scalar path) and the border fill
// it runs after (demosaic_algos.cc border_interpolate). Copyright (c)
// 2017-2020 Luis Sanz Rodriguez and Ingo Weyrich; GPL-3.0-or-later. Every
// operation is rounded to float in RawTherapee's order, so the result is
// RawTherapee's to the bit.

import { borderInterpolate } from "./border";
import type { Mosaic, Planes } from "./types";

const f = Math.fround;

const TILE_BORDER = 9;
const RCD_BORDER = 9;
const TILE = 194;
const TILE_N = TILE - 2 * TILE_BORDER;
const EPS = f(1e-5);
const EPSSQ = f(1e-10);
const SCALE = 65536;

/** The square of a vertical, horizontal or diagonal high pass at `indx`, `s` the step. */
function highPass(cfa: Float32Array, indx: number, s: number): number {
  const a = f(f(f(cfa[indx - 3 * s] - cfa[indx - s]) - cfa[indx + s]) + cfa[indx + 3 * s]);
  const b = f(3 * f(cfa[indx - 2 * s] + cfa[indx + 2 * s]));
  const t = f(f(a - b) + f(6 * cfa[indx]));
  return f(t * t);
}

/** RawTherapee's intp(a, b, c): a * (b - c) + c. */
const intp = (a: number, b: number, c: number): number => f(f(a * f(b - c)) + c);

/** std::max(epssq, x). */
const atLeastEpsSq = (x: number): number => (EPSSQ < x ? x : EPSSQ);

/** Demosaics `mosaic` into `out`. */
export function rcd(mosaic: Mosaic, out: Planes): void {
  const { width, height, cfa: pattern, data } = mosaic;
  const fc = (r: number, c: number) => pattern[((r & 1) << 1) | (c & 1)];
  const numTh = Math.ceil(height / TILE_N);
  const numTw = Math.ceil(width / TILE_N);
  const w1 = TILE, w2 = 2 * TILE, w3 = 3 * TILE, w4 = 4 * TILE;

  const cfa = new Float32Array(TILE * TILE);
  const rgb = [new Float32Array(TILE * TILE), new Float32Array(TILE * TILE), new Float32Array(TILE * TILE)];
  const rg = rgb[1];
  const vhDir = new Float32Array(TILE * TILE);
  const pqDir = new Float32Array((TILE * TILE) / 2);
  const lpf = pqDir;
  const pHpf = new Float32Array((TILE * TILE) / 2);
  const qHpf = new Float32Array((TILE * TILE) / 2);
  const bufferV = [new Float32Array(TILE - 8), new Float32Array(TILE - 8), new Float32Array(TILE - 8)];
  const bufferH = new Float32Array(TILE - 6);

  for (let tr = 0; tr < numTh; tr++) {
    for (let tc = 0; tc < numTw; tc++) {
      const rowStart = tr * TILE_N;
      const rowEnd = Math.min(rowStart + TILE, height);
      if (rowStart + TILE_BORDER === rowEnd - TILE_BORDER) continue;
      const colStart = tc * TILE_N;
      const colEnd = Math.min(colStart + TILE, width);
      if (colStart + TILE_BORDER === colEnd - TILE_BORDER) continue;
      const tileRows = Math.min(rowEnd - rowStart, TILE);
      const tileCols = Math.min(colEnd - colStart, TILE);

      for (let row = rowStart; row < rowEnd; row++) {
        const c0 = rgb[fc(row, colStart)];
        const c1 = rgb[fc(row, colStart + 1)];
        for (let col = colStart, indx = (row - rowStart) * TILE, at = row * width + colStart; col < colEnd; col++, indx++, at++) {
          const d = f(data[at] / SCALE);
          const v = d > 1 ? 1 : d > 0 ? d : 0;
          cfa[indx] = v;
          c0[indx] = v;
          c1[indx] = v;
        }
      }

      // Step 1: cardinal and diagonal interpolation directions.
      for (let row = 3; row < Math.min(tileRows - 3, 5); row++) {
        const v = bufferV[row - 3];
        for (let col = 4, indx = row * TILE + col; col < tileCols - 4; col++, indx++) v[col - 4] = highPass(cfa, indx, w1);
      }
      let V0 = bufferV[0], V1 = bufferV[1], V2 = bufferV[2];
      for (let row = 4; row < tileRows - 4; row++) {
        for (let col = 3, indx = row * TILE + col; col < tileCols - 3; col++, indx++) bufferH[col - 3] = highPass(cfa, indx, 1);
        for (let col = 4, indx = (row + 1) * TILE + col; col < tileCols - 4; col++, indx++) V2[col - 4] = highPass(cfa, indx, w1);
        for (let col = 4, indx = row * TILE + col; col < tileCols - 4; col++, indx++) {
          const vStat = atLeastEpsSq(f(f(V0[col - 4] + V1[col - 4]) + V2[col - 4]));
          const hStat = atLeastEpsSq(f(f(bufferH[col - 4] + bufferH[col - 3]) + bufferH[col - 2]));
          vhDir[indx] = vStat / f(vStat + hStat);
        }
        // Rows 0, 1, 2 become 1, 2, 0.
        const t = V0;
        V0 = V1;
        V1 = V2;
        V2 = t;
      }

      // Step 2: low pass filter of the raw samples.
      for (let row = 2; row < tileRows - 2; row++) {
        for (let col = 2 + (fc(row, 0) & 1), indx = row * TILE + col, lp = indx >> 1; col < tileCols - 2; col += 2, indx += 2, lp++) {
          const cross = f(f(f(cfa[indx - w1] + cfa[indx + w1]) + cfa[indx - 1]) + cfa[indx + 1]);
          const diagonal = f(f(f(cfa[indx - w1 - 1] + cfa[indx - w1 + 1]) + cfa[indx + w1 - 1]) + cfa[indx + w1 + 1]);
          lpf[lp] = f(f(cfa[indx] + f(0.5 * cross)) + f(0.25 * diagonal));
        }
      }

      // Step 3: green at red and blue positions.
      for (let row = 4; row < tileRows - 4; row++) {
        for (let col = 4 + (fc(row, 0) & 1), indx = row * TILE + col, lp = indx >> 1; col < tileCols - 4; col += 2, indx += 2, lp++) {
          const cfai = cfa[indx];
          const nsAbs = Math.abs(f(cfa[indx - w1] - cfa[indx + w1]));
          const weAbs = Math.abs(f(cfa[indx - 1] - cfa[indx + 1]));
          const nGrad = f(f(EPS + f(nsAbs + Math.abs(f(cfai - cfa[indx - w2])))) + f(Math.abs(f(cfa[indx - w1] - cfa[indx - w3])) + Math.abs(f(cfa[indx - w2] - cfa[indx - w4]))));
          const sGrad = f(f(EPS + f(nsAbs + Math.abs(f(cfai - cfa[indx + w2])))) + f(Math.abs(f(cfa[indx + w1] - cfa[indx + w3])) + Math.abs(f(cfa[indx + w2] - cfa[indx + w4]))));
          const wGrad = f(f(EPS + f(weAbs + Math.abs(f(cfai - cfa[indx - 2])))) + f(Math.abs(f(cfa[indx - 1] - cfa[indx - 3])) + Math.abs(f(cfa[indx - 2] - cfa[indx - 4]))));
          const eGrad = f(f(EPS + f(weAbs + Math.abs(f(cfai - cfa[indx + 2])))) + f(Math.abs(f(cfa[indx + 1] - cfa[indx + 3])) + Math.abs(f(cfa[indx + 2] - cfa[indx + 4]))));

          const lpfi = lpf[lp];
          const lpf2 = f(lpfi + lpfi);
          const epsLpf = f(EPS + lpfi);
          const nEst = f(f(cfa[indx - w1] * lpf2) / f(epsLpf + lpf[lp - w1]));
          const sEst = f(f(cfa[indx + w1] * lpf2) / f(epsLpf + lpf[lp + w1]));
          const wEst = f(f(cfa[indx - 1] * lpf2) / f(epsLpf + lpf[lp - 1]));
          const eEst = f(f(cfa[indx + 1] * lpf2) / f(epsLpf + lpf[lp + 1]));

          const vEst = f(f(f(sGrad * nEst) + f(nGrad * sEst)) / f(nGrad + sGrad));
          const hEst = f(f(f(wGrad * eEst) + f(eGrad * wEst)) / f(eGrad + wGrad));

          const vhCentral = vhDir[indx];
          const vhNeighbourhood = f(0.25 * f(f(vhDir[indx - w1 - 1] + vhDir[indx - w1 + 1]) + f(vhDir[indx + w1 - 1] + vhDir[indx + w1 + 1])));
          const vhDisc = Math.abs(f(0.5 - vhCentral)) < Math.abs(f(0.5 - vhNeighbourhood)) ? vhNeighbourhood : vhCentral;
          rg[indx] = intp(vhDisc, hEst, vEst);
        }
      }

      // Step 4.0: P/Q diagonal colour difference high pass, squared.
      for (let row = 3; row < tileRows - 3; row++) {
        for (let col = 3, indx = row * TILE + col, i2 = indx >> 1; col < tileCols - 3; col += 2, indx += 2, i2++) {
          pHpf[i2] = highPass(cfa, indx, w1 + 1);
          qHpf[i2] = highPass(cfa, indx, w1 - 1);
        }
      }

      // Step 4.1: P/Q diagonal discrimination.
      for (let row = 4; row < tileRows - 4; row++) {
        for (
          let col = 4 + (fc(row, 0) & 1), indx = row * TILE + col, i2 = indx >> 1, i3 = (indx - w1 - 1) >> 1, i4 = (indx + w1 - 1) >> 1;
          col < tileCols - 4;
          col += 2, indx += 2, i2++, i3++, i4++
        ) {
          const pStat = atLeastEpsSq(f(f(pHpf[i3] + pHpf[i2]) + pHpf[i4 + 1]));
          const qStat = atLeastEpsSq(f(f(qHpf[i3 + 1] + qHpf[i2]) + qHpf[i4]));
          pqDir[i2] = pStat / f(pStat + qStat);
        }
      }

      // Step 4.2: red at blue and blue at red.
      for (let row = 4; row < tileRows - 4; row++) {
        const startCol = 4 + (fc(row, 0) & 1);
        const rc = rgb[2 - fc(row, startCol)];
        for (
          let col = startCol, indx = row * TILE + col, pq = indx >> 1, pq2 = (indx - w1 - 1) >> 1, pq3 = (indx + w1 - 1) >> 1;
          col < tileCols - 4;
          col += 2, indx += 2, pq++, pq2++, pq3++
        ) {
          const pqCentral = pqDir[pq];
          const pqNeighbourhood = f(0.25 * f(f(f(pqDir[pq2] + pqDir[pq2 + 1]) + pqDir[pq3]) + pqDir[pq3 + 1]));
          const pqDisc = Math.abs(f(0.5 - pqCentral)) < Math.abs(f(0.5 - pqNeighbourhood)) ? pqNeighbourhood : pqCentral;

          const g = rg[indx];
          const nw = rc[indx - w1 - 1];
          const ne = rc[indx - w1 + 1];
          const sw = rc[indx + w1 - 1];
          const se = rc[indx + w1 + 1];
          const nwseAbs = Math.abs(f(nw - se));
          const neswAbs = Math.abs(f(ne - sw));
          const nwGrad = f(f(f(EPS + nwseAbs) + Math.abs(f(nw - rc[indx - w3 - 3]))) + Math.abs(f(g - rg[indx - w2 - 2])));
          const neGrad = f(f(f(EPS + neswAbs) + Math.abs(f(ne - rc[indx - w3 + 3]))) + Math.abs(f(g - rg[indx - w2 + 2])));
          const swGrad = f(f(f(EPS + neswAbs) + Math.abs(f(sw - rc[indx + w3 - 3]))) + Math.abs(f(g - rg[indx + w2 - 2])));
          const seGrad = f(f(f(EPS + nwseAbs) + Math.abs(f(se - rc[indx + w3 + 3]))) + Math.abs(f(g - rg[indx + w2 + 2])));

          const nwEst = f(nw - rg[indx - w1 - 1]);
          const neEst = f(ne - rg[indx - w1 + 1]);
          const swEst = f(sw - rg[indx + w1 - 1]);
          const seEst = f(se - rg[indx + w1 + 1]);

          const pEst = f(f(f(nwGrad * seEst) + f(seGrad * nwEst)) / f(nwGrad + seGrad));
          const qEst = f(f(f(neGrad * swEst) + f(swGrad * neEst)) / f(neGrad + swGrad));
          rc[indx] = g + intp(pqDisc, qEst, pEst);
        }
      }

      // Step 4.3: red and blue at green positions.
      for (let row = 4; row < tileRows - 4; row++) {
        for (let col = 4 + (fc(row, 1) & 1), indx = row * TILE + col; col < tileCols - 4; col += 2, indx += 2) {
          const vhCentral = vhDir[indx];
          const vhNeighbourhood = f(0.25 * f(f(vhDir[indx - w1 - 1] + vhDir[indx - w1 + 1]) + f(vhDir[indx + w1 - 1] + vhDir[indx + w1 + 1])));
          const vhDisc = Math.abs(f(0.5 - vhCentral)) < Math.abs(f(0.5 - vhNeighbourhood)) ? vhNeighbourhood : vhCentral;
          const rgb1 = rg[indx];
          const n1 = f(EPS + Math.abs(f(rgb1 - rg[indx - w2])));
          const s1 = f(EPS + Math.abs(f(rgb1 - rg[indx + w2])));
          const w1g = f(EPS + Math.abs(f(rgb1 - rg[indx - 2])));
          const e1 = f(EPS + Math.abs(f(rgb1 - rg[indx + 2])));
          const gN = rg[indx - w1];
          const gS = rg[indx + w1];
          const gW = rg[indx - 1];
          const gE = rg[indx + 1];
          for (let c = 0; c <= 2; c += 2) {
            const rc = rgb[c];
            const n = rc[indx - w1];
            const s = rc[indx + w1];
            const w = rc[indx - 1];
            const e = rc[indx + 1];
            const snAbs = Math.abs(f(n - s));
            const ewAbs = Math.abs(f(w - e));
            const nGrad = f(f(n1 + snAbs) + Math.abs(f(n - rc[indx - w3])));
            const sGrad = f(f(s1 + snAbs) + Math.abs(f(s - rc[indx + w3])));
            const wGrad = f(f(w1g + ewAbs) + Math.abs(f(w - rc[indx - 3])));
            const eGrad = f(f(e1 + ewAbs) + Math.abs(f(e - rc[indx + 3])));

            const nEst = f(n - gN);
            const sEst = f(s - gS);
            const wEst = f(w - gW);
            const eEst = f(e - gE);

            const vEst = f(f(f(nGrad * sEst) + f(sGrad * nEst)) / f(nGrad + sGrad));
            const hEst = f(f(f(eGrad * wEst) + f(wGrad * eEst)) / f(eGrad + wGrad));
            rc[indx] = rgb1 + intp(vhDisc, hEst, vEst);
          }
        }
      }

      // The outermost tiles keep a smaller margin.
      const firstVertical = rowStart + (tr === 0 ? RCD_BORDER : TILE_BORDER);
      const lastVertical = rowEnd - (tr === numTh - 1 ? RCD_BORDER : TILE_BORDER);
      const firstHorizontal = colStart + (tc === 0 ? RCD_BORDER : TILE_BORDER);
      const lastHorizontal = colEnd - (tc === numTw - 1 ? RCD_BORDER : TILE_BORDER);
      for (let row = firstVertical; row < lastVertical; row++) {
        for (let col = firstHorizontal, idx = (row - rowStart) * TILE + col - colStart, o = row * width + col; col < lastHorizontal; col++, idx++, o++) {
          const r = rgb[0][idx] * SCALE;
          const g = rg[idx] * SCALE;
          const b = rgb[2][idx] * SCALE;
          out.red[o] = r > 0 ? r : 0;
          out.green[o] = g > 0 ? g : 0;
          out.blue[o] = b > 0 ? b : 0;
        }
      }
    }
  }
  borderInterpolate(mosaic, RCD_BORDER, out);
}
