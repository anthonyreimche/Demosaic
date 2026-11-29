// Demosaic, a Safelight extension (GPL-3.0-or-later).
// Puts the decoder ahead of Safelight's own for the Bayer RAW formats, once,
// and only where Safelight's decoder doesn't lead by choice. Decoders already
// ahead of Safelight's (Pixel Shift Merge's, which reads only pixel-shift
// files) stay ahead of this one.

import type { SafelightAPI } from "./safelight";

/** The file extensions the decoder reads: every RAW format Safelight imports
 *  but X3F (Foveon only) and ARQ (four samples a pixel, no mosaic). */
export const DECODER_EXTENSIONS = [
  ".nef", ".cr2", ".cr3", ".arw", ".dng", ".orf", ".raf", ".pef", ".srw", ".rw2", ".iiq", ".3fr", ".nrw", ".kdc",
  ".mos", ".mrw", ".erf", ".sr2", ".srf", ".dcr", ".rwl", ".fff", ".gpr", ".mef", ".crw", ".raw", ".mdc",
] as const;

/** Format ids in Preferences ▸ File formats: the extension without its dot. */
export const LEAD_FORMATS: readonly string[] = DECODER_EXTENSIONS.map((ext) => ext.slice(1));

const CORE_DECODER = "libraw";
const PLACED = "placedDecoder";

/** `order` with `decoderId` just ahead of Safelight's decoder for each format
 *  that doesn't list it, or null when there is nothing to change. A format
 *  whose order puts Safelight's decoder first is left as it is. */
export function withDecoderAhead(order: Readonly<Record<string, string[]>>, decoderId: string): Record<string, string[]> | null {
  const next: Record<string, string[]> = { ...order };
  let changed = false;
  for (const format of LEAD_FORMATS) {
    const listed = order[format] ?? [];
    if (listed.includes(decoderId) || listed[0] === CORE_DECODER) continue;
    changed = true;
    if (listed.length === 0) {
      next[format] = [decoderId, CORE_DECODER];
      continue;
    }
    // An order without Safelight's decoder still ends with it: core appends
    // every decoder an order leaves out.
    const core = listed.indexOf(CORE_DECODER);
    const at = core === -1 ? listed.length : core;
    next[format] = [...listed.slice(0, at), decoderId, ...listed.slice(at)];
  }
  return changed ? next : null;
}

/** On the first start only: a person who moves the decoder back keeps it there. */
export function placeDecoderAhead(api: SafelightAPI, decoderId: string): void {
  if (api.settings.get(PLACED, false)) return;
  const next = withDecoderAhead(api.stores.useSettings.getState().decoderOrder ?? {}, decoderId);
  if (next) api.appSettings.update({ decoderOrder: next });
  api.settings.set(PLACED, true);
}
