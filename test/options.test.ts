// The options as read from Preferences, and the signature that files the
// decoder's output.

import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, METHODS, optionsSignature, readOptions, SETTING, SETTINGS_FIELDS, type DemosaicOptions } from "../src/options";

const reader = (values: Record<string, unknown>) => <T>(key: string, fallback: T): T => (key in values ? (values[key] as T) : fallback);

describe("readOptions", () => {
  it("defaults to AMaZE, two LMMSE steps and an auto threshold, as RawTherapee does", () => {
    expect(readOptions(reader({}))).toEqual({ method: "amaze", lmmseSteps: 2, autoThreshold: true, contrast: 20 });
    expect(DEFAULT_OPTIONS.method).toBe("amaze");
  });

  it("offers every method in the Method list", () => {
    const field = SETTINGS_FIELDS.find((f) => f.key === SETTING.method);
    expect(field?.type === "select" ? field.options.map((o) => o.value) : []).toEqual([...METHODS]);
  });

  it("keeps each value in its range and falls back on anything it can't read", () => {
    expect(readOptions(reader({ method: "ahd", lmmseSteps: 9.4, contrast: -3, autoThreshold: "yes" }))).toEqual({
      method: "amaze",
      lmmseSteps: 6,
      autoThreshold: true,
      contrast: 0,
    });
    expect(readOptions(reader({ lmmseSteps: 2.6, contrast: 41.5 }))).toMatchObject({ lmmseSteps: 3, contrast: 42 });
    expect(readOptions(reader({ lmmseSteps: Number.NaN })).lmmseSteps).toBe(2);
  });
});

describe("optionsSignature", () => {
  const sig = (o: Partial<DemosaicOptions>) => optionsSignature({ ...DEFAULT_OPTIONS, ...o });

  it("changes only with the options the chosen method reads", () => {
    expect(sig({ method: "amaze", lmmseSteps: 5, contrast: 70, autoThreshold: false })).toBe("amaze");
    expect(sig({ method: "vng4" })).toBe("vng4");
    expect(sig({ method: "lmmse", lmmseSteps: 4 })).toBe("lmmse4");
    expect(sig({ method: "rcd-vng4", contrast: 35 })).toBe("rcd-vng4-auto");
    expect(sig({ method: "amaze-vng4", autoThreshold: false, contrast: 35 })).toBe("amaze-vng4-c35");
  });

  it("tells every method apart", () => {
    expect(new Set(METHODS.map((method) => sig({ method }))).size).toBe(METHODS.length);
  });
});

describe("SETTINGS_FIELDS in the Preferences search", () => {
  // Safelight 3.2.8 shows a field under a search only when its own label, hint
  // or option labels hold the query; the section title and keywords don't count.
  const terms = (f: (typeof SETTINGS_FIELDS)[number]) =>
    [f.label, f.hint ?? "", ...(f.type === "select" ? f.options.map((o) => o.label) : [])].join(" ").toLowerCase();

  it("finds every field by the section's name", () => {
    expect(SETTINGS_FIELDS.filter((f) => !terms(f).includes("demosaic")).map((f) => f.key)).toEqual([]);
  });
});
