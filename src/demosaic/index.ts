// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The method the options name, run on one mosaic.

import { isDual, type DemosaicOptions } from "../options";
import { amaze } from "./amaze";
import { dual } from "./dual";
import { lmmse } from "./lmmse";
import { rcd } from "./rcd";
import { planesOf, type Mosaic, type Planes } from "./types";
import { vng4 } from "./vng4";

export interface DemosaicResult {
  planes: Planes;
  /** The contrast threshold a dual method used, 0 to 100. */
  threshold?: number;
}

/** The demosaic a pixel's result depends on its neighbours alone for: the
 *  method itself, or a dual method's detail method (its blend needs the whole
 *  image). */
export function demosaicLocal(mosaic: Mosaic, options: DemosaicOptions, out: Planes): void {
  switch (options.method) {
    case "amaze":
    case "amaze-vng4":
      return amaze(mosaic, out);
    case "rcd":
    case "rcd-vng4":
      return rcd(mosaic, out);
    case "lmmse":
      return lmmse(mosaic, options.lmmseSteps, out);
    case "vng4":
      return vng4(mosaic, out);
  }
}

/** The whole image demosaiced with `options`' method. */
export function demosaic(mosaic: Mosaic, options: DemosaicOptions): DemosaicResult {
  const planes = planesOf(mosaic.width, mosaic.height);
  if (!isDual(options.method)) {
    demosaicLocal(mosaic, options, planes);
    return { planes };
  }
  const detail = options.method === "amaze-vng4" ? amaze : rcd;
  const threshold = dual(mosaic, detail, options.contrast, options.autoThreshold, planes);
  return { planes, threshold };
}
