// The decode's pieces on their own: the RAF header check, the mosaic as
// LibRaw hands it over, the pre-demosaic white balance, the camera's details
// and the gains to the delivered balance.

import { describe, expect, it } from "vitest";
import { cameraDetails, greenOne } from "../src/camera";
import { channelGains } from "../src/job";
import { cfaFromFilters, isMosaic, linearOfCode, rgbaOf, samplesOf } from "../src/mosaic";
import { isNonBayerRaf, isNotBayerModel, rafModel, RAF_HEAD_LENGTH } from "../src/raf";
import { autoMultipliers, scaleByColour } from "../src/wb";
import { binnedImage, flat, GBRG, mosaicImage, RGGB } from "./support/libraw-image";

function rafHead(model: string): Uint8Array<ArrayBuffer> {
  const head = new Uint8Array(RAF_HEAD_LENGTH + 16);
  head.set(new TextEncoder().encode("FUJIFILMCCD-RAW 0201FF383501"));
  head.set(new TextEncoder().encode(model), 0x1c);
  return head;
}

describe("the RAF header check", () => {
  it("reads the model a RAF names, and nothing from any other file", () => {
    expect(rafModel(rafHead("X-T10"))).toBe("X-T10");
    expect(rafModel(rafHead("FinePix S5Pro  "))).toBe("FinePix S5Pro");
    expect(rafModel(new Uint8Array(RAF_HEAD_LENGTH))).toBeNull();
    expect(rafModel(rafHead("X-T10").subarray(0, 40))).toBeNull();
  });

  it("passes on X-Trans bodies and the FinePix SuperCCD and EXR sensors, keeping the Bayer ones", () => {
    for (const model of ["X-T10", "X-E2", "X-Pro1", "X100S", "X20", "XQ1", "X-H2S", "X-S20", "X-M5", "FinePix S5Pro", "FinePixS2Pro", "FinePix HS20EXR", "FinePix F700"]) {
      expect(isNotBayerModel(model), model).toBe(true);
    }
    for (const model of ["X-A2", "X-T100", "X-T200", "XF10", "FinePix X100", "GFX 50S", "GFX100 II"]) {
      expect(isNotBayerModel(model), model).toBe(false);
    }
  });

  it("reads a file's head only", async () => {
    expect(await isNonBayerRaf(new Blob([rafHead("X-T10")]))).toBe(true);
    expect(await isNonBayerRaf(new Blob([rafHead("X-A2")]))).toBe(false);
    expect(await isNonBayerRaf(new Blob([new Uint8Array(8)]))).toBe(false);
  });
});

describe("the mosaic", () => {
  it("reads LibRaw's filter pattern at the visible origin, refusing anything but a 2x2 Bayer one", () => {
    expect(cfaFromFilters(0x94949494)).toEqual([0, 1, 1, 2]);
    expect(cfaFromFilters(0x16161616)).toEqual([2, 1, 1, 0]);
    expect(cfaFromFilters(0x61616161)).toEqual([1, 0, 2, 1]);
    expect(cfaFromFilters(0x49494949)).toEqual([1, 2, 0, 1]);
    expect(cfaFromFilters(9)).toBeNull();
    expect(cfaFromFilters(0)).toBeNull();
    expect(cfaFromFilters(0x94949416)).toBeNull();
  });

  it("takes LibRaw's Rec. 709 codes back to linear, 0 to white", () => {
    const table = linearOfCode();
    expect(table[0]).toBe(0);
    expect(table[65535]).toBeCloseTo(65535, -1);
    for (let i = 1; i < 65536; i += 97) expect(table[i]).toBeGreaterThan(table[i - 1]);
  });

  it("keeps each pixel's own colour, linear", () => {
    const image = mosaicImage((r, c, colour) => 1000 + 100 * r + 10 * c + colour, 6, 4, GBRG);
    expect(isMosaic(image, GBRG)).toBe(true);
    expect(isMosaic(image, RGGB)).toBe(false);
    const samples = samplesOf(image, GBRG);
    expect(samples[0]).toBeCloseTo(1001, 0);
    expect(samples[1]).toBeCloseTo(1012, 0);
    expect(samples[6]).toBeCloseTo(1100, 0);
    expect(samples[3 * 6 + 5]).toBeCloseTo(1351, 0);
  });

  it("refuses an image whose pixels carry colours their filter doesn't pass", () => {
    const image = binnedImage(flat(500, 600, 700), 4, 4);
    expect(isMosaic(image, RGGB)).toBe(false);
    expect(isMosaic({ ...image, colors: 1 }, RGGB)).toBe(false);
  });

  it("reads LibRaw's half size as linear RGBA", () => {
    const rgba = rgbaOf(binnedImage(flat(500, 6000, 30000), 2, 2));
    expect([...rgba.subarray(0, 4)].map((v) => Math.round(v))).toEqual([500, 6000, 30000, 1]);
  });
});

describe("the pre-demosaic white balance", () => {
  it("is each colour's mean over usable blocks, inverted, the greens averaged", () => {
    const samples = samplesOf(mosaicImage(flat(8000, 16000, 4000), 32, 32, RGGB), RGGB);
    const mul = autoMultipliers(samples, RGGB, 32, 32, 1);
    expect(mul).not.toBeNull();
    const [r, g, b] = mul ?? [0, 0, 0];
    expect(r / g).toBeCloseTo(2, 2);
    expect(b / g).toBeCloseTo(4, 2);
  });

  it("skips blocks near black or white, and gives up when a colour has none", () => {
    const scene = (row: number, col: number, colour: number) => (row < 8 && col < 8 ? 65535 : [8000, 16000, 4000][colour]);
    const samples = samplesOf(mosaicImage(scene, 32, 32, RGGB), RGGB);
    const [r, g] = autoMultipliers(samples, RGGB, 32, 32, 1) ?? [0, 0];
    expect(r / g).toBeCloseTo(2, 2);
    const dark = samplesOf(mosaicImage(flat(2, 2, 2), 16, 16, RGGB), RGGB);
    expect(autoMultipliers(dark, RGGB, 16, 16, 4)).toBeNull();
  });

  it("scales each colour by its multiplier over the largest", () => {
    const samples = new Float32Array([100, 100, 100, 100]);
    scaleByColour(samples, RGGB, 2, 0, 2, [2, 1, 4]);
    expect([...samples]).toEqual([50, 25, 25, 100]);
  });
});

const IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
const META = {
  camera_make: "Nikon",
  camera_model: "D3100",
  filters: 0x94949494,
  colors: 3,
  cdesc: "RGBG",
  pixel_aspect: 1,
  color_data: { black: 0, maximum: 16383, cam_mul: [2, 1, 1.5, 0], pre_mul: [1.8, 1, 1.4, 0], rgb_cam: IDENTITY },
};

describe("the camera's details", () => {
  it("reads the pattern, multipliers, matrix and levels", () => {
    const d = cameraDetails(META);
    expect(d).toMatchObject({ make: "Nikon", model: "D3100", cfa: [0, 1, 1, 2], mul: [2, 1, 1.5], rgbCam: [1, 0, 0, 0, 1, 0, 0, 0, 1], exposureBias: 0 });
    expect(d?.unitsPerLevel).toBeCloseTo(65535 / 16383, 6);
  });

  it("takes the file's own matrix over LibRaw's table, and daylight where the camera's balance is missing", () => {
    const cmatrix = [[1.5, -0.4, -0.1, 0], [-0.2, 1.3, -0.1, 0], [0, -0.3, 1.3, 0]];
    const d = cameraDetails({ ...META, color_data: { ...META.color_data, cam_mul: [0, 0, 0, 0], cmatrix } });
    expect(d?.mul).toEqual([1.8, 1, 1.4]);
    expect(d?.rgbCam.slice(0, 3)).toEqual([1.5, -0.4, -0.1]);
  });

  it("leaves to Safelight anything but a three-colour 2x2 Bayer sensor of square pixels", () => {
    expect(cameraDetails({ ...META, filters: 9 })).toBeNull();
    expect(cameraDetails({ ...META, is_foveon: 1 })).toBeNull();
    expect(cameraDetails({ ...META, colors: 4, cdesc: "CYGM" })).toBeNull();
    expect(cameraDetails({ ...META, cdesc: "GMCY" })).toBeNull();
    expect(cameraDetails({ ...META, colors: 1 })).toBeNull();
    expect(cameraDetails({ ...META, pixel_aspect: 2 })).toBeNull();
    expect(cameraDetails({ ...META, color_data: { ...META.color_data, maximum: 0 } })).toBeNull();
  });

  it("reads a Fujifilm DR mode's bias as Safelight's decode does", () => {
    expect(cameraDetails({ ...META, metadata_common: { ExposureCalibrationShift: -0.72 } })?.exposureBias).toBe(-0.72);
    expect(cameraDetails({ ...META, fuji: { DevelopmentDynamicRange: 400 } })?.exposureBias).toBe(-2);
    expect(cameraDetails({ ...META, fuji: { DevelopmentDynamicRange: 65535, AutoDynamicRange: 200 } })?.exposureBias).toBe(-1);
  });

  it("reports multipliers with green at 1", () => {
    expect(greenOne([2, 0.5, 1])).toEqual([4, 1, 2]);
  });
});

describe("channelGains", () => {
  it("takes the demosaic's balance to the delivered one, the most amplified channel at white", () => {
    expect(channelGains([1, 1, 1], [2, 1, 1.5])).toEqual([1, 0.5, 0.75]);
    const [r, g, b] = channelGains([4, 2, 1], [2, 1, 1.5]);
    expect(r * (4 / 4)).toBeCloseTo(1, 9);
    expect(g * (2 / 4)).toBeCloseTo(0.5, 9);
    expect(b * (1 / 4)).toBeCloseTo(0.75, 9);
  });
});
