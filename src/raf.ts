// Demosaic, a Safelight extension (GPL-3.0-or-later).
// Tells, from a Fujifilm RAF's header alone, the files whose sensor isn't a
// plain Bayer mosaic, so accepts() can leave them to Safelight's decoder
// without reading the image: X-Trans bodies (the model list RAW Denoise uses)
// and the FinePix compacts' SuperCCD and EXR sensors, whose samples LibRaw
// turns or bins on a diagonal grid. A body the lists miss is caught by the
// decode, which checks LibRaw's filter pattern.

const RAF_MAGIC = "FUJIFILMCCD-RAW";
const MODEL_OFFSET = 0x1c;
const MODEL_LENGTH = 32;

/** The header bytes rafModel reads. */
export const RAF_HEAD_LENGTH = MODEL_OFFSET + MODEL_LENGTH;

// Fujifilm's X-Trans bodies. The X-A series, X-T100, X-T200, XF10, the first
// X100 and GFX have Bayer sensors.
const XTRANS_MODEL = /^(?:FINEPIX\s+)?(?:X-PRO\d|X-E\d|X-T(?!100\b|200\b)\d+|X-H\d+S?|X-S\d+|X100(?:S|T|F|V|VI)|X70|XQ[12]|X-M[15]|X[23]0)\b/i;

// The first X100 is the one FinePix with a plain Bayer sensor.
const SUPER_CCD_MODEL = /^FINEPIX(?!\s*X100\b)/i;

const ascii = (bytes: Uint8Array): string => String.fromCharCode(...bytes);

/** The camera model a RAF header names, or null when `head` isn't a RAF's. */
export function rafModel(head: Uint8Array): string | null {
  if (head.length < RAF_HEAD_LENGTH) return null;
  if (ascii(head.subarray(0, RAF_MAGIC.length)) !== RAF_MAGIC) return null;
  const field = head.subarray(MODEL_OFFSET, RAF_HEAD_LENGTH);
  const end = field.indexOf(0);
  return ascii(end === -1 ? field : field.subarray(0, end)).trim();
}

/** Whether a Fujifilm body's RAFs hold something other than a Bayer mosaic. */
export const isNotBayerModel = (model: string): boolean => XTRANS_MODEL.test(model.trim()) || SUPER_CCD_MODEL.test(model.trim());

/** Whether `file` is a RAF whose header names a body without a Bayer mosaic. */
export async function isNonBayerRaf(file: Blob): Promise<boolean> {
  const model = rafModel(new Uint8Array(await file.slice(0, RAF_HEAD_LENGTH).arrayBuffer()));
  return model !== null && isNotBayerModel(model);
}
