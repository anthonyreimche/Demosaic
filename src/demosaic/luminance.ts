// Demosaic, a Safelight extension (GPL-3.0-or-later).
// RawTherapee 5.13's Color::RGB2L on its scalar path (rtengine/color.cc, with
// color.h computeXYZ2LabY, the cachefy table Color::init fills and LUT.h's
// linear interpolation), with the XYZ matrix dual_demosaic_RT.cc passes: CIE
// L* times 327.68 of the luminance Y, 65535 at white. The cube root above
// white is SLEEF's xcbrtf (rtengine/sleef.h). GPL-3.0-or-later.

const f = Math.fround;

const MAXVALF = 65535;
const KAPPA = 24389.0 / 27.0;
const EPS_MAX = Math.trunc(MAXVALF * (216.0 / 24389.0));
const F327_68 = f(327.68);
const RY = f(0.212671);
const GY = f(0.71516);
const BY = f(0.072169);

let cachefy: Float32Array | null = null;

/** Color::cachefy: L* * 327.68 at every whole Y from 0 to 65535. */
function cachefyTable(): Float32Array {
  if (cachefy) return cachefy;
  const table = new Float32Array(65536);
  let i = 0;
  for (; i <= EPS_MAX; i++) table[i] = 327.68 * ((KAPPA * i) / MAXVALF);
  for (; i < 65536; i++) table[i] = 327.68 * (116.0 * Math.cbrt(i / MAXVALF) - 16.0);
  cachefy = table;
  return table;
}

const bits = new DataView(new ArrayBuffer(4));
const floatBits = (x: number): number => {
  bits.setFloat32(0, x);
  return bits.getInt32(0);
};
const bitsFloat = (i: number): number => {
  bits.setInt32(0, i);
  return bits.getFloat32(0);
};

function ilogbp1f(d: number): number {
  const m = d < f(5.421010862427522e-20);
  const scaled = m ? f(f(1.8446744073709552e19) * d) : d;
  const q = (floatBits(scaled) >> 23) & 0xff;
  return m ? q - (64 + 0x7e) : q - 0x7e;
}

function ldexpkf(x: number, q: number): number {
  let m = q >> 31;
  m = (((m + q) >> 6) - m) << 4;
  const rest = q - (m << 2);
  let u = bitsFloat((m + 0x7f) << 23);
  u = f(u * u);
  const scaled = f(f(x * u) * u);
  return f(scaled * bitsFloat((rest + 0x7f) << 23));
}

const CBRT_2 = f(1.2599210498948731647672106);
const CBRT_4 = f(1.5874010519681994747517056);
const TWO_THIRDS = f(2 / 3);

/** SLEEF's xcbrtf, in float. */
function xcbrtf(value: number): number {
  const e = ilogbp1f(value);
  let d = ldexpkf(value, -e);
  const r = (e + 6144) % 3;
  let q = r === 1 ? CBRT_2 : r === 2 ? CBRT_4 : 1;
  q = ldexpkf(q, Math.trunc((e + 6144) / 3) - 2048);
  q = bitsFloat(floatBits(q) ^ (floatBits(d) & (1 << 31)));
  d = Math.abs(d);
  let x = f(-0.601564466953277587890625);
  x = f(f(x * d) + f(2.8208892345428466796875));
  x = f(f(x * d) + f(-5.532182216644287109375));
  x = f(f(x * d) + f(5.898262500762939453125));
  x = f(f(x * d) + f(-3.8095417022705078125));
  x = f(f(x * d) + f(2.2241256237030029296875));
  let y = f(f(d * x) * x);
  y = f(f(y - f(f(TWO_THIRDS * y) * f(f(y * x) - 1))) * q);
  return y;
}

/** Color::computeXYZ2LabY. */
function labY(y: number, table: Float32Array): number {
  if (y < 0) return f(F327_68 * ((KAPPA * y) / MAXVALF));
  if (y > 65535) return f(F327_68 * f(f(116 * xcbrtf(f(y / MAXVALF))) - 16));
  let idx = Math.trunc(y);
  if (y > 65534) idx = 65534;
  const p1 = table[idx];
  return f(p1 + f(f(table[idx + 1] - p1) * f(y - idx)));
}

/** L of each pixel of `red`, `green` and `blue` into `out`. */
export function rgbToL(red: Float32Array, green: Float32Array, blue: Float32Array, out: Float32Array): void {
  const table = cachefyTable();
  for (let i = 0; i < out.length; i++) {
    out[i] = labY(f(f(f(RY * red[i]) + f(GY * green[i])) + f(BY * blue[i])), table);
  }
}
