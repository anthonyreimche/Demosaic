// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The camera's details from LibRaw's metadata(true), as far as the decode
// and its finish need them, read as Safelight's own decode reads them.

import { cfaFromFilters, type Cfa } from "./mosaic";

export interface CameraDetails {
  make: string;
  model: string;
  cfa: Cfa;
  /** LibRaw's as-shot multipliers, else its daylight ones: red, green, blue. */
  mul: [number, number, number];
  /** Camera to linear Rec. 709, row-major 3x3. */
  rgbCam: number[];
  /** How many 16-bit output units one sensor level above black is. */
  unitsPerLevel: number;
  /** EV the sensor sat below the tagged ISO (Fujifilm DR modes), or 0. */
  exposureBias: number;
}

// LibRaw's answer, crossing from its worker: plain objects and arrays whose
// fields are checked one by one.
type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (typeof v === "object" && v !== null ? (v as Loose) : {});
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map(num) : []);

/** A 3x3 (of LibRaw's 3x4) matrix, row-major, when its first value passes `floor`. */
function matrixOf(v: unknown, floor: number): number[] | null {
  const rows = Array.isArray(v) ? v.map(nums) : [];
  if (rows.length < 3 || rows.some((r) => r.length < 3)) return null;
  const m = rows.slice(0, 3).flatMap((r) => r.slice(0, 3));
  return m[0] > floor && m.some((x) => x !== 0) ? m : null;
}

/** Safelight's reading of a Fujifilm DR mode: the tagged RawExposureBias, or
 *  for bodies that predate the tag the DR mode they developed. */
function exposureBiasOf(meta: Loose): number {
  const common = obj(meta.metadata_common);
  const fuji = obj(meta.fuji);
  const tagged = num(common.ExposureCalibrationShift) || num(fuji.ExpoMidPointShift);
  if (tagged) return tagged;
  // An unset DR tag arrives as the 65535 sentinel; only the two real modes count.
  const developed = num(fuji.DevelopmentDynamicRange);
  const dr = developed === 200 || developed === 400 ? developed : num(fuji.AutoDynamicRange);
  return dr === 200 || dr === 400 ? -Math.log2(dr / 100) : 0;
}

/** The camera's details, or null for a sensor this decoder leaves to
 *  Safelight's: anything but a three-colour 2x2 Bayer mosaic of square
 *  pixels, or a file whose white balance, matrix or levels are missing. */
export function cameraDetails(meta: unknown): CameraDetails | null {
  const m = obj(meta);
  if (num(m.is_foveon) > 0) return null;
  if (m.colors !== undefined && num(m.colors) !== 3) return null;
  if (m.cdesc !== undefined && str(m.cdesc) !== "RGBG") return null;
  if (m.pixel_aspect !== undefined && num(m.pixel_aspect) !== 1) return null;
  const cfa = cfaFromFilters(num(m.filters));
  if (!cfa) return null;

  const colour = obj(m.color_data);
  const camMul = nums(colour.cam_mul);
  const preMul = nums(colour.pre_mul);
  const usable = camMul[0] > 0 && camMul[1] > 0 && camMul[2] > 0;
  const source = usable ? camMul : preMul;
  if (!(source[0] > 0 && source[1] > 0 && source[2] > 0)) return null;
  // Safelight's decode asks LibRaw for the camera's white balance, and with
  // it LibRaw takes the matrix the file carries (cmatrix) over its own
  // table's (dcraw's use_camera_matrix rule).
  const rgbCam = matrixOf(colour.cmatrix, 0.125) ?? matrixOf(colour.rgb_cam, 0);
  const range = num(colour.maximum) - num(colour.black);
  if (!rgbCam || range <= 0) return null;
  return {
    make: str(m.camera_make),
    model: str(m.camera_model),
    cfa,
    mul: [source[0], source[1], source[2]],
    rgbCam,
    unitsPerLevel: 65535 / range,
    exposureBias: exposureBiasOf(m),
  };
}

/** Multipliers with green at 1. */
export function greenOne(mul: readonly [number, number, number]): [number, number, number] {
  return [mul[0] / mul[1], 1, mul[2] / mul[1]];
}
