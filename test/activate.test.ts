// What activate() registers, how a settings change re-files the decoder, and
// the one-time placement ahead of Safelight's decoder.

import { afterEach, describe, expect, it, vi } from "vitest";
import manifest from "../safelight.json";
import { activate, REREGISTER_DELAY_MS } from "../src/index";
import { DECODER_ID, type DecoderRuntime } from "../src/decoder";
import { EXT_ID, SETTING } from "../src/options";
import { LEAD_FORMATS, withDecoderAhead } from "../src/placement";
import { fakeApi } from "./support/fake-api";

const runtime: DecoderRuntime = {
  libraw: () => {
    throw new Error("LibRaw isn't started at activation");
  },
  run: () => Promise.reject(new Error("no decode at activation")),
};

const FULL_ID = `${EXT_ID}/${DECODER_ID}`;
const PIXEL_SHIFT = "pixel-shift-merge/pixel-shift";

describe("activate", () => {
  it("uses the manifest's id", () => {
    expect(EXT_ID).toBe(manifest.id);
  });

  it("registers its settings and the decoder, filed under the method", () => {
    const rig = fakeApi();
    activate(rig.api, runtime);
    expect(rig.settingsSections).toHaveLength(1);
    expect(rig.settingsSections[0].fields.map((f) => f.key)).toEqual([SETTING.method, SETTING.lmmseSteps, SETTING.autoThreshold, SETTING.contrast]);
    expect(rig.decoders.at(-1)?.id).toBe(DECODER_ID);
    expect(rig.decoders.at(-1)?.version).toMatch(/\+amaze$/);
  });

  afterEach(() => void vi.useRealTimers());

  it("files the decoder anew once an option rests, not on every step of a slider", () => {
    vi.useFakeTimers();
    const rig = fakeApi();
    rig.setSetting(SETTING.method, "amaze-vng4");
    rig.setSetting(SETTING.autoThreshold, false);
    activate(rig.api, runtime);
    const registered = rig.decoders.length;
    for (const v of [21, 22, 23, 24]) {
      rig.setSetting(SETTING.contrast, v);
      vi.advanceTimersByTime(REREGISTER_DELAY_MS / 4);
    }
    expect(rig.decoders).toHaveLength(registered);
    vi.advanceTimersByTime(REREGISTER_DELAY_MS);
    expect(rig.decoders).toHaveLength(registered + 1);
    expect(rig.decoders.at(-1)?.version).toMatch(/\+amaze-vng4-c24$/);
  });

  it("goes ahead of Safelight's decoder on the first start only", () => {
    const rig = fakeApi({ decoderOrder: { pef: [PIXEL_SHIFT, "libraw"] } });
    activate(rig.api, runtime);
    const order = rig.decoderOrder();
    expect(order.pef).toEqual([PIXEL_SHIFT, FULL_ID, "libraw"]);
    expect(order.nef).toEqual([FULL_ID, "libraw"]);
    rig.setDecoderOrder({});
    activate(rig.api, runtime);
    expect(rig.decoderOrder()).toEqual({});
  });
});

describe("withDecoderAhead", () => {
  it("covers every Bayer RAW format, never X3F or ARQ", () => {
    const placed = withDecoderAhead({}, FULL_ID) ?? {};
    expect(Object.keys(placed).sort()).toEqual([...LEAD_FORMATS].sort());
    expect(placed.x3f).toBeUndefined();
    expect(placed.arq).toBeUndefined();
    expect(placed.cr3).toEqual([FULL_ID, "libraw"]);
  });

  it("leaves a format alone where Safelight's decoder leads by choice, or this one is listed", () => {
    const order = { nef: ["libraw", "other/nef"], cr2: ["libraw", FULL_ID], dng: [FULL_ID] };
    const placed = withDecoderAhead(order, FULL_ID) ?? {};
    expect(placed.nef).toEqual(["libraw", "other/nef"]);
    expect(placed.cr2).toEqual(["libraw", FULL_ID]);
    expect(placed.dng).toEqual([FULL_ID]);
  });

  it("goes just ahead of Safelight's decoder behind decoders already ahead of it, or last where the order leaves it out", () => {
    const placed = withDecoderAhead({ pef: [PIXEL_SHIFT, "libraw", "other/pef"], dng: [PIXEL_SHIFT] }, FULL_ID) ?? {};
    expect(placed.pef).toEqual([PIXEL_SHIFT, FULL_ID, "libraw", "other/pef"]);
    expect(placed.dng).toEqual([PIXEL_SHIFT, FULL_ID]);
  });

  it("says when there is nothing to do", () => {
    const all = Object.fromEntries(LEAD_FORMATS.map((f) => [f, ["libraw"]]));
    expect(withDecoderAhead(all, FULL_ID)).toBeNull();
  });
});
