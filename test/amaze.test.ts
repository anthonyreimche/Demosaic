// The AMaZE port against RawTherapee 5.13's own amaze_demosaic_RT (test/oracle).

import { describe, expect, it } from "vitest";
import { amaze } from "../src/demosaic/amaze";
import { planesOf } from "../src/demosaic/types";
import { compareImages, describeDifference, listFixtures, loadFixture } from "./support/fixtures";

describe.each(listFixtures({ method: "amaze" }).map((f) => [f.scene, f.id]))("AMaZE on %s (%s)", (scene, id) => {
  it("gives RawTherapee's result bit for bit", () => {
    const f = loadFixture(scene, id);
    const out = planesOf(f.width, f.height);
    amaze({ width: f.width, height: f.height, cfa: f.cfa, data: f.mosaic, clipGain: f.gain }, out);
    const rgb = new Float32Array(f.width * f.height * 3);
    for (let p = 0; p < f.width * f.height; p++) {
      rgb[p * 3] = out.red[p];
      rgb[p * 3 + 1] = out.green[p];
      rgb[p * 3 + 2] = out.blue[p];
    }
    const d = compareImages(rgb, f.expected, f.width, f.height);
    expect(d.mismatches, describeDifference(d)).toBe(0);
  });
});
