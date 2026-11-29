// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The mosaic as LibRaw hands it over without interpolation: three 16-bit
// channels a pixel, Rec. 709 encoded, only the colour of the pixel's filter
// set. Taken back to linear here, one sample a pixel, 0 to 65535 at white.

/** The colour at each colour filter position, row-major 2x2: 0 red, 1 green, 2 blue. */
export type Cfa = readonly [number, number, number, number];

/** The colour at (row, col) of the visible area. */
export const colourAt = (cfa: Cfa, row: number, col: number): number => cfa[((row & 1) << 1) | (col & 1)];

/** LibRaw's `filters` read at the visible area's 2x2 origin, or null for
 *  anything but one red, two diagonal greens and one blue. */
export function cfaFromFilters(filters: number): Cfa | null {
  const at = (r: number, c: number) => {
    const v = (filters >>> ((((r << 1) & 14) | (c & 1)) << 1)) & 3;
    return v === 3 ? 1 : v;
  };
  const cfa: Cfa = [at(0, 0), at(0, 1), at(1, 0), at(1, 1)];
  const reds = cfa.filter((c) => c === 0).length;
  const greens = cfa.filter((c) => c === 1).length;
  const blues = cfa.filter((c) => c === 2).length;
  const diagonalGreens = (cfa[0] === 1 && cfa[3] === 1) || (cfa[1] === 1 && cfa[2] === 1);
  // A pattern that repeats every 2x2 has the same 4 bits in every byte.
  const repeats = filters !== 0 && ((filters >>> 0) & 0xff) * 0x01010101 === filters >>> 0;
  return repeats && reds === 1 && greens === 2 && blues === 1 && diagonalGreens ? cfa : null;
}

/** LibRaw's 16-bit output: `colors` samples a pixel, rows from the top. Its
 *  own buffer as LibRaw hands it over, or a shared copy (pool.ts). */
export interface LibRawImage<B extends ArrayBufferLike = ArrayBuffer> {
  width: number;
  height: number;
  colors: number;
  data: Uint16Array<B>;
}

// dcraw's gamma_curve() for its default transfer (power 0.45, toe slope 4.5),
// inverted and tabulated per 16-bit code, as Safelight's own decode does:
// libraw-wasm encodes its output with it whatever `gamm` says.
function dcrawInverseTransfer(power: number, toeSlope: number): Float32Array {
  let lo = 0;
  let hi = 1;
  let knee = 0;
  for (let i = 0; i < 48; i++) {
    knee = (lo + hi) / 2;
    if ((Math.pow(knee / toeSlope, -power) - 1) / power - 1 / knee > -1) hi = knee;
    else lo = knee;
  }
  const offset = knee * (1 / power - 1);
  const table = new Float32Array(65536);
  for (let code = 0; code < 65536; code++) {
    const y = code / 65536;
    table[code] = 65536 * (y < knee ? y / toeSlope : Math.pow((y + offset) / (1 + offset), 1 / power));
  }
  return table;
}

let linearTable: Float32Array | null = null;

/** The linear sample, 0 to 65535, of each 16-bit code of LibRaw's output. */
export function linearOfCode(): Float32Array {
  linearTable ??= dcrawInverseTransfer(0.45, 4.5);
  return linearTable;
}

/** Whether `image` is a mosaic of `cfa`: no pixel has a colour its filter
 *  doesn't pass. LibRaw turns and stretches some sensors (SuperCCD, pixels
 *  that aren't square) even without interpolation, mixing the colours. */
export function isMosaic(image: LibRawImage<ArrayBufferLike>, cfa: Cfa): boolean {
  const { width, height, colors, data } = image;
  if (colors < 3 || data.length < width * height * colors) return false;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const own = colourAt(cfa, row, col);
      const o = (row * width + col) * colors;
      for (let c = 0; c < 3; c++) if (c !== own && data[o + c] !== 0) return false;
    }
  }
  return true;
}

/** One linear sample a pixel, the colour of its filter: all of `image`, or
 *  rows `start` to `end` written into `out` (the whole image's). */
export function samplesOf(
  image: LibRawImage<ArrayBufferLike>,
  cfa: Cfa,
  out: Float32Array = new Float32Array(image.width * image.height),
  start = 0,
  end = image.height,
): Float32Array {
  const { width, colors, data } = image;
  const linear = linearOfCode();
  for (let row = start; row < end; row++) {
    const c0 = colourAt(cfa, row, 0);
    const c1 = colourAt(cfa, row, 1);
    for (let col = 0; col < width; col += 2) {
      const i = row * width + col;
      out[i] = linear[data[i * colors + c0]];
      if (col + 1 < width) out[i + 1] = linear[data[(i + 1) * colors + c1]];
    }
  }
  return out;
}

/** LibRaw's half size (each 2x2 block's red, mean green and blue) as linear
 *  RGBA, 0 to 65535 at white. */
export function rgbaOf(image: LibRawImage): Float32Array<ArrayBuffer> {
  const { width, height, colors, data } = image;
  const linear = linearOfCode();
  const out = new Float32Array(width * height * 4);
  for (let p = 0, o = 0; p < width * height; p++, o += 4) {
    const i = p * colors;
    out[o] = linear[data[i]];
    out[o + 1] = linear[data[i + 1]];
    out[o + 2] = linear[data[i + 2]];
    out[o + 3] = 1;
  }
  return out;
}
