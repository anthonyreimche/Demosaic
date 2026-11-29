// The dual demosaic port against RawTherapee 5.13's own (test/oracle): the
// luminance it builds, the blend mask, and the blended result, bit for bit.
// Then the split the band workers make of it against one pass.

import { describe, expect, it } from "vitest";
import { bandsOf, HALO, mosaicOfRows, reachOf, TILE_ROWS } from "../src/bands";
import { amaze } from "../src/demosaic/amaze";
import { blendFlat } from "../src/demosaic/blend-planes";
import { buildBlendMask, contrastMask, dual } from "../src/demosaic/dual";
import { rgbToL } from "../src/demosaic/luminance";
import { rcd } from "../src/demosaic/rcd";
import { planesOf, type Mosaic, type Planes } from "../src/demosaic/types";
import { vng4 } from "../src/demosaic/vng4";
import { compareImages, describeDifference, listFixtures, loadFixture, type Fixture } from "./support/fixtures";

/** Whether the AMaZE port is still the placeholder that throws. */
function amazeIsPlaceholder(): boolean {
  try {
    amaze({ width: 8, height: 8, cfa: [0, 1, 1, 2], data: new Float32Array(64), clipGain: 1 }, planesOf(8, 8));
    return false;
  } catch (error) {
    return error instanceof Error && error.message.includes("isn't ported yet");
  }
}

const mosaicOf = (f: Fixture): Mosaic => ({ width: f.width, height: f.height, cfa: f.cfa, data: f.mosaic, clipGain: f.gain });

function interleaved(p: Planes, n: number): Float32Array {
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    rgb[i * 3] = p.red[i];
    rgb[i * 3 + 1] = p.green[i];
    rgb[i * 3 + 2] = p.blue[i];
  }
  return rgb;
}

describe.each(listFixtures({ method: "rgb2l" }).map((f) => [f.scene, f.id]))("RGB2L on %s (%s)", (scene, id) => {
  it("gives RawTherapee's L", () => {
    const f = loadFixture(scene, id);
    const n = f.width * f.height;
    const red = new Float32Array(n), green = new Float32Array(n), blue = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      red[i] = f.input[i * 3];
      green[i] = f.input[i * 3 + 1];
      blue[i] = f.input[i * 3 + 2];
    }
    const L = new Float32Array(n);
    rgbToL(red, green, blue, L);
    const d = compareImages(L, f.expected, f.width, f.height, { channels: 1 });
    expect(d.mismatches, describeDifference(d)).toBe(0);
  });
});

describe.each(listFixtures({ method: "blendmask" }).map((f) => [f.scene, f.id]))("Blend mask on %s (%s)", (scene, id) => {
  it("gives RawTherapee's mask and threshold", () => {
    const f = loadFixture(scene, id);
    const [contrast, auto] = f.params;
    const { blend, threshold } = buildBlendMask(f.input, f.width, f.height, Math.fround(contrast / 100), auto === 1);
    expect(Math.fround(threshold * 100)).toBe(f.threshold);
    const d = compareImages(blend, f.expected, f.width, f.height, { channels: 1 });
    expect(d.mismatches, describeDifference(d)).toBe(0);
  });
});

const amazePending = amazeIsPlaceholder();

describe.each([
  ...listFixtures({ method: "dual-rcd" }).map((f) => [f.scene, f.id, "rcd"] as const),
  ...listFixtures({ method: "dual-amaze" }).map((f) => [f.scene, f.id, "amaze"] as const),
])("Dual demosaic on %s (%s)", (scene, id, method) => {
  it.skipIf(method === "amaze" && amazePending)("gives RawTherapee's result and threshold", () => {
    const f = loadFixture(scene, id);
    const [contrast, auto] = f.params;
    const out = planesOf(f.width, f.height);
    const threshold = dual(mosaicOf(f), method === "amaze" ? amaze : rcd, contrast, auto === 1, out);
    expect(threshold).toBe(f.threshold);
    const d = compareImages(interleaved(out, f.width * f.height), f.expected, f.width, f.height);
    expect(d.mismatches, describeDifference(d)).toBe(0);
  });
});

describe("Dual demosaic", () => {
  it("is the detail method alone at threshold 0 with Auto off", () => {
    const f = loadFixture("small-gbrg", "rcd");
    const alone = planesOf(f.width, f.height);
    rcd(mosaicOf(f), alone);
    expect(contrastMask(alone, f.width, f.height, 0, false).mask).toBeNull();
    const out = planesOf(f.width, f.height);
    expect(dual(mosaicOf(f), rcd, 0, false, out)).toBe(0);
    expect(out).toEqual(alone);
  });

  it("gives the same result with VNG4 run in bands, as the workers run it", () => {
    const f = loadFixture("composite", "dual-rcd-20");
    const [contrast, auto] = f.params;
    const { width, height } = f;
    const whole = planesOf(width, height);
    dual(mosaicOf(f), rcd, contrast, auto === 1, whole);

    const banded = planesOf(width, height);
    rcd(mosaicOf(f), banded);
    const { mask } = contrastMask(banded, width, height, contrast, auto === 1);
    if (!mask) throw new Error("expected a mask");
    const bands = bandsOf(height, 3, 64);
    expect(bands.length).toBe(3);
    for (const band of bands) {
      const rows = reachOf(band, height, HALO.vng4, TILE_ROWS.vng4);
      const flat = planesOf(width, rows.end - rows.start);
      vng4(mosaicOfRows(f.mosaic, width, f.cfa, f.gain, rows), flat);
      blendFlat(banded, flat, mask, band.start * width, band.end * width, rows.start * width);
    }
    expect(banded).toEqual(whole);
  });
});
