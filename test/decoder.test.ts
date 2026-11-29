// The decoder end to end, with LibRaw stood in for by a fake that serves a
// scene as LibRaw's no-interpolation (or half-size) output would carry it,
// and the pixel work run in place.

import { describe, expect, it } from "vitest";
import { demosaicDecoder, MAX_PIXELS, type DecoderRuntime } from "../src/decoder";
import { runJob } from "../src/job";
import type { LibRawSession, MosaicSettings } from "../src/libraw";
import type { LibRawImage } from "../src/mosaic";
import { DEFAULT_OPTIONS, type DemosaicOptions } from "../src/options";
import type { ImageDecodeRequest } from "../src/safelight";
import { binnedImage, flat, mosaicImage, RGGB, type Scene } from "./support/libraw-image";

const W = 48;
const H = 40;
const IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
const META = {
  camera_make: "Nikon",
  camera_model: "D3100",
  filters: 0x94949494,
  colors: 3,
  cdesc: "RGBG",
  width: W,
  height: H,
  color_data: { black: 0, maximum: 65535, cam_mul: [2, 1, 1.5, 0], pre_mul: [2, 1, 1.5, 0], rgb_cam: IDENTITY },
};

interface Rig {
  runtime: DecoderRuntime;
  opens: { bytes: Uint8Array; settings: MosaicSettings }[];
  disposed: number;
}

function rig(opts: { scene?: Scene; meta?: object; image?: (settings: MosaicSettings) => LibRawImage | null } = {}): Rig {
  const scene = opts.scene ?? flat(8000, 16000, 12000);
  const state: Rig = {
    opens: [],
    disposed: 0,
    runtime: {
      libraw: (): LibRawSession => {
        let settings: MosaicSettings | null = null;
        return {
          open: async (bytes, s) => {
            state.opens.push({ bytes, settings: s });
            settings = s;
          },
          metadata: async () => opts.meta ?? META,
          image: async () => {
            if (!settings) throw new Error("not open");
            if (opts.image) return opts.image(settings);
            return settings.halfSize ? binnedImage(scene, W / 2, H / 2) : mosaicImage(scene, W, H, RGGB);
          },
          dispose: () => void state.disposed++,
        };
      },
      run: async (job) => runJob(job),
    },
  };
  return state;
}

const file = () => new Blob([new Uint8Array(64)]);

function request(over: Partial<ImageDecodeRequest> = {}): ImageDecodeRequest {
  return { name: "a.nef", fullSize: true, background: false, signal: new AbortController().signal, ...over };
}

function decoder(r: Rig, options: Partial<DemosaicOptions> = {}) {
  return demosaicDecoder({ ...DEFAULT_OPTIONS, method: "rcd", ...options }, "1+rcd", r.runtime);
}

describe("the decoder", () => {
  it("reads LibRaw's mosaic as Safelight's decode settings would, but with no interpolation", async () => {
    const r = rig();
    await decoder(r).decode(file(), request());
    expect(r.opens).toHaveLength(1);
    expect(r.opens[0].settings).toEqual({
      outputBps: 16,
      outputColor: 0,
      useCameraWb: false,
      userMul: [1, 1, 1, 1],
      highlight: 0,
      noAutoBright: true,
      noInterpolation: true,
      userFlip: 0,
      halfSize: false,
    });
    expect(r.disposed).toBe(1);
  });

  it("answers linear Rec. 709 balanced at the as-shot multipliers, the least amplified channel's white at 1", async () => {
    const r = rig();
    const out = await decoder(r).decode(file(), request());
    expect(out).toMatchObject({ kind: "linear", width: W, height: H, oriented: false, asShotMultipliers: [2, 1, 1.5] });
    if (out?.kind !== "linear") throw new Error("no image");
    // Balanced at [2, 1, 1.5], green least: green's white is 1, so green 16000
    // of 65535 is 16000 / 65535, and red and blue are amplified by 2 and 1.5.
    const at = (20 * W + 20) * 4;
    expect(out.data[at]).toBeCloseTo((8000 * 2) / 65535, 3);
    expect(out.data[at + 1]).toBeCloseTo(16000 / 65535, 3);
    expect(out.data[at + 2]).toBeCloseTo((12000 * 1.5) / 65535, 3);
    expect(out.data[at + 3]).toBe(1);
  });

  it("balances at the multipliers Safelight knows the photo was shot at", async () => {
    const out = await decoder(rig()).decode(file(), request({ asShotMultipliers: [1, 1, 1] }));
    if (out?.kind !== "linear") throw new Error("no image");
    expect(out.asShotMultipliers).toEqual([1, 1, 1]);
    const at = (20 * W + 20) * 4;
    expect(out.data[at]).toBeCloseTo(8000 / 65535, 3);
    expect(out.data[at + 2]).toBeCloseTo(12000 / 65535, 3);
  });

  it("makes up for a Fujifilm DR mode and reports it, keeping highlights past white", async () => {
    const r = rig({ meta: { ...META, metadata_common: { ExposureCalibrationShift: -1 } }, scene: flat(65535, 65535, 65535) });
    const out = await decoder(r).decode(file(), request({ asShotMultipliers: [1, 1, 1] }));
    if (out?.kind !== "linear") throw new Error("no image");
    expect(out.rawExposureBias).toBe(-1);
    expect(out.data[(20 * W + 20) * 4 + 1]).toBeCloseTo(2, 2);
  });

  it("uses LibRaw's half size for a reduced request, reopening the file it first opened a copy of", async () => {
    const r = rig();
    const out = await decoder(r).decode(file(), request({ fullSize: false, targetEdge: 20 }));
    expect(r.opens.map((o) => o.settings.halfSize)).toEqual([false, true]);
    expect(r.opens[0].bytes).not.toBe(r.opens[1].bytes);
    expect(out).toMatchObject({ width: W / 2, height: H / 2, sourceWidth: W, sourceHeight: H });
    if (out?.kind !== "linear") throw new Error("no image");
    expect(out.data[1]).toBeCloseTo(16000 / 65535, 3);
  });

  it("decodes at full size when the target needs more than half", async () => {
    const r = rig();
    const out = await decoder(r).decode(file(), request({ fullSize: false, targetEdge: 30 }));
    expect(r.opens.map((o) => o.settings.halfSize)).toEqual([false]);
    expect(out).toMatchObject({ width: W, height: H });
    expect(out).not.toHaveProperty("sourceWidth");
  });

  it("leaves to Safelight a sensor that isn't a Bayer mosaic, an image LibRaw mixed, and a frame too large", async () => {
    expect(await decoder(rig({ meta: { ...META, filters: 9 } })).decode(file(), request())).toBeNull();
    const mixed = rig({ image: () => binnedImage(flat(100, 200, 300), W, H) });
    expect(await decoder(mixed).decode(file(), request())).toBeNull();
    const huge = rig({ meta: { ...META, width: 10_000, height: MAX_PIXELS / 10_000 + 1 } });
    expect(await decoder(huge).decode(file(), request())).toBeNull();
    expect(await decoder(rig({ image: () => null })).decode(file(), request())).toBeNull();
  });

  it("gives up at once when Safelight no longer needs the decode, ending LibRaw", async () => {
    const r = rig();
    const ctl = new AbortController();
    ctl.abort();
    await expect(decoder(r).decode(file(), request({ signal: ctl.signal }))).rejects.toMatchObject({ name: "AbortError" });
  });

  it("reports a LibRaw that didn't start as a failure that may pass", async () => {
    const runtime: DecoderRuntime = {
      libraw: () => {
        throw new Error("no SharedArrayBuffer");
      },
      run: async (job) => runJob(job),
    };
    await expect(demosaicDecoder(DEFAULT_OPTIONS, "1", runtime).decode(file(), request())).rejects.toMatchObject({ transient: true });
  });
});

describe("accepts", () => {
  const head = (model: string) => {
    const bytes = new Uint8Array(96);
    bytes.set(new TextEncoder().encode("FUJIFILMCCD-RAW 0201"));
    bytes.set(new TextEncoder().encode(model), 0x1c);
    return new Blob([bytes]);
  };
  const ask = (name: string) => ({ name, signal: new AbortController().signal });

  it("turns down X-Trans and SuperCCD RAFs from their header, and takes every other file", async () => {
    const d = decoder(rig());
    expect(await d.accepts?.(head("X-T10"), ask("a.RAF"))).toBe(false);
    expect(await d.accepts?.(head("FinePix S5Pro"), ask("a.raf"))).toBe(false);
    expect(await d.accepts?.(head("X-A2"), ask("a.raf"))).toBe(true);
    expect(await d.accepts?.(head("X-T10"), ask("a.nef"))).toBe(true);
  });

  it("reads every RAW format Safelight imports but X3F and ARQ", () => {
    const d = decoder(rig());
    expect(d.extensions).toContain(".cr3");
    expect(d.extensions).toContain(".raf");
    expect(d.extensions).not.toContain(".x3f");
    expect(d.extensions).not.toContain(".arq");
  });
});
