// Demosaic in the interface's language (Safelight 3.2.11, #326). Everything it
// shows is what it registers, Preferences ▸ Demosaic, which Safelight
// translates under the English text. Every locale file translates every key
// the extension shows.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "../safelight.json";
import type { DecoderRuntime } from "../src/decoder";
import { activate } from "../src/index";
import { fakeApi } from "./support/fake-api";

const LOCALES = join(dirname(fileURLToPath(import.meta.url)), "..", "locales");
const locale = (code: string): Record<string, string> => JSON.parse(readFileSync(join(LOCALES, `${code}.json`), "utf8"));
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const runtime: DecoderRuntime = {
  libraw: () => {
    throw new Error("LibRaw isn't started at activation");
  },
  run: () => Promise.reject(new Error("no decode at activation")),
};

/** Every key Demosaic shows: its name and its Preferences section. */
function shownKeys(): Set<string> {
  const keys = new Set<string>([manifest.name]);
  const rig = fakeApi();
  activate(rig.api, runtime);
  for (const s of rig.settingsSections) {
    if (s.title) keys.add(s.title);
    for (const f of s.fields) {
      keys.add(f.label);
      if (f.hint) keys.add(f.hint);
      if (f.type === "select") for (const o of f.options) keys.add(o.label);
    }
  }
  return keys;
}

describe("Demosaic in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.2.11");
  });

  it("translates every key it shows, in every language, with the same placeholders", () => {
    const keys = [...shownKeys()].sort();
    for (const code of manifest.languages.available) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) expect(placeholders(table[k]), `${code} ${k}`).toEqual(placeholders(k));
    }
  });

  it("names its settings in French, and keeps the method names as they are", () => {
    const fr = locale("fr");
    expect(fr.Demosaic).not.toBe("Demosaic");
    expect(fr["Contrast threshold"]).toBe("Seuil de contraste");
    expect(fr["AMaZE + VNG4"]).toBe("AMaZE + VNG4");
  });
});
