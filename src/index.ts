// Demosaic, a Safelight extension (GPL-3.0-or-later).
// Safelight imports dist/index.js (built from this file) and calls activate()
// once with the API, scoped to this extension.

import { DECODER_ID, demosaicDecoder, type DecoderRuntime } from "./decoder";
import { EXT_ID, SETTINGS_FIELDS, optionsSignature, readOptions } from "./options";
import { placeDecoderAhead } from "./placement";
import { appRuntime } from "./runtime";
import type { SafelightAPI } from "./safelight";

declare const __EXT_VERSION__: string;

export const REREGISTER_DELAY_MS = 400;

/** The decoder's version: the extension's, and the options its output follows. */
export function decoderVersion(signature: string): string {
  const v = typeof __EXT_VERSION__ === "string" ? __EXT_VERSION__ : "0";
  return `${v}+${signature}`;
}

export function activate(api: SafelightAPI, runtime: DecoderRuntime = appRuntime(api)): void {
  api.registerSettings({
    title: "Demosaic",
    fields: SETTINGS_FIELDS,
    keywords: ["demosaic", "debayer", "AMaZE", "RCD", "LMMSE", "VNG4", "dual demosaic", "RAW"],
  });
  const register = () => {
    const options = readOptions((key, fallback) => api.settings.get(key, fallback));
    api.library.registerDecoder(demosaicDecoder(options, decoderVersion(optionsSignature(options)), runtime));
  };
  register();
  // A slider writes its setting on every step; each new version decodes the
  // open photo again, so the decoder is filed anew once the slider rests.
  let pending: ReturnType<typeof setTimeout> | undefined;
  api.settings.onChange(() => {
    clearTimeout(pending);
    pending = setTimeout(register, REREGISTER_DELAY_MS);
  });
  placeDecoderAhead(api, `${EXT_ID}/${DECODER_ID}`);
}
