// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The demosaic options: the person's Preferences, read into one value the
// decoder holds for as long as it is registered.

import type { SettingsField } from "./safelight";

export const EXT_ID = "demosaic";

export const METHODS = ["amaze", "rcd", "lmmse", "vng4", "amaze-vng4", "rcd-vng4"] as const;
export type Method = (typeof METHODS)[number];

/** The methods that keep one demosaic on detail and VNG4 on flat areas. */
export type DualMethod = Extract<Method, "amaze-vng4" | "rcd-vng4">;

export const METHOD_LABELS: Record<Method, string> = {
  amaze: "AMaZE",
  rcd: "RCD",
  lmmse: "LMMSE",
  vng4: "VNG4",
  "amaze-vng4": "AMaZE + VNG4",
  "rcd-vng4": "RCD + VNG4",
};

export interface DemosaicOptions {
  method: Method;
  /** LMMSE's refinement passes, 0 to MAX_LMMSE_STEPS. */
  lmmseSteps: number;
  /** Dual methods: measure the contrast threshold from the image's flattest tile. */
  autoThreshold: boolean;
  /** Dual methods with autoThreshold off: 0 to 100; 0 is the detail method alone. */
  contrast: number;
}

export const MAX_LMMSE_STEPS = 6;

export const DEFAULT_OPTIONS: DemosaicOptions = {
  method: "amaze",
  lmmseSteps: 2,
  autoThreshold: true,
  contrast: 20,
};

export const SETTING = {
  method: "method",
  lmmseSteps: "lmmseSteps",
  autoThreshold: "autoThreshold",
  contrast: "contrast",
} as const;

export const SETTINGS_FIELDS: SettingsField[] = [
  {
    key: SETTING.method,
    label: "Method",
    type: "select",
    default: DEFAULT_OPTIONS.method,
    options: METHODS.map((value) => ({ value, label: METHOD_LABELS[value] })),
    hint: "How the demosaic works out each pixel's two missing colours from its neighbours. A two-method choice keeps the first on detail and VNG4 on flat areas.",
  },
  {
    key: SETTING.lmmseSteps,
    label: "LMMSE enhancement steps",
    type: "number",
    default: DEFAULT_OPTIONS.lmmseSteps,
    min: 0,
    max: MAX_LMMSE_STEPS,
    step: 1,
    hint: "LMMSE only. More steps smooth away more demosaic artifacts, and some fine detail with them.",
  },
  {
    key: SETTING.autoThreshold,
    label: "Auto threshold",
    type: "boolean",
    default: DEFAULT_OPTIONS.autoThreshold,
    hint: "Two-method choices only. Measure the contrast threshold between the two demosaic methods from the photo's flattest area.",
  },
  {
    key: SETTING.contrast,
    label: "Contrast threshold",
    type: "number",
    default: DEFAULT_OPTIONS.contrast,
    min: 0,
    max: 100,
    step: 1,
    hint: "Two-method choices with Auto threshold off. Areas below this contrast get the VNG4 demosaic; 0 uses the first method everywhere.",
  },
];

type Read = <T>(key: string, fallback: T) => T;

const isMethod = (v: unknown): v is Method => typeof v === "string" && (METHODS as readonly string[]).includes(v);

export const isDual = (method: Method): method is DualMethod => method === "amaze-vng4" || method === "rcd-vng4";

function wholeOf(read: Read, key: string, fallback: number, max: number): number {
  const v = read<unknown>(key, fallback);
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : fallback;
}

/** The options the person set, each in its range. */
export function readOptions(read: Read): DemosaicOptions {
  const method = read<unknown>(SETTING.method, DEFAULT_OPTIONS.method);
  const auto = read<unknown>(SETTING.autoThreshold, DEFAULT_OPTIONS.autoThreshold);
  return {
    method: isMethod(method) ? method : DEFAULT_OPTIONS.method,
    lmmseSteps: wholeOf(read, SETTING.lmmseSteps, DEFAULT_OPTIONS.lmmseSteps, MAX_LMMSE_STEPS),
    autoThreshold: typeof auto === "boolean" ? auto : DEFAULT_OPTIONS.autoThreshold,
    contrast: wholeOf(read, SETTING.contrast, DEFAULT_OPTIONS.contrast, 100),
  };
}

/** A short text that changes whenever the decode's output would, and only
 *  then: it goes into the decoder's version, which files the RAW cache's
 *  decodes, so an option the chosen method ignores keeps the cache. */
export function optionsSignature(o: DemosaicOptions): string {
  if (o.method === "lmmse") return `lmmse${o.lmmseSteps}`;
  if (!isDual(o.method)) return o.method;
  return o.autoThreshold ? `${o.method}-auto` : `${o.method}-c${o.contrast}`;
}
