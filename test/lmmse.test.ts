// The LMMSE port against RawTherapee 5.13's own lmmse_interpolate_omp and
// refinement (test/oracle).

import { describe, expect, it } from "vitest";
import { lmmse } from "../src/demosaic/lmmse";
import { planesOf, type Planes } from "../src/demosaic/types";
import { compareImages, describeDifference, listFixtures, loadFixture, type Fixture } from "./support/fixtures";

function run(f: Fixture, out: Planes): Float32Array {
  lmmse({ width: f.width, height: f.height, cfa: f.cfa, data: f.mosaic, clipGain: f.gain }, f.params[0], out);
  const rgb = new Float32Array(f.width * f.height * 3);
  for (let p = 0; p < f.width * f.height; p++) {
    rgb[p * 3] = out.red[p];
    rgb[p * 3 + 1] = out.green[p];
    rgb[p * 3 + 2] = out.blue[p];
  }
  return rgb;
}

describe.each(listFixtures({ method: "lmmse" }).map((f) => [f.scene, f.id]))("LMMSE on %s (%s)", (scene, id) => {
  it("gives RawTherapee's result bit for bit", () => {
    const f = loadFixture(scene, id);
    const d = compareImages(run(f, planesOf(f.width, f.height)), f.expected, f.width, f.height);
    expect(d.mismatches, describeDifference(d)).toBe(0);
  });
});

describe("LMMSE", () => {
  it("writes every pixel", () => {
    const f = loadFixture("small-gbrg", "lmmse-6");
    const out = planesOf(f.width, f.height);
    out.red.fill(NaN);
    out.green.fill(NaN);
    out.blue.fill(NaN);
    const d = compareImages(run(f, out), f.expected, f.width, f.height);
    expect(d.mismatches, describeDifference(d)).toBe(0);
  });
});
