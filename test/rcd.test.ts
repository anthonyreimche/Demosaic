// The RCD port against RawTherapee 5.13's own rcd_demosaic (test/oracle):
// bit for bit.

import { describe, expect, it } from "vitest";
import { rcd } from "../src/demosaic/rcd";
import { planesOf } from "../src/demosaic/types";
import { interleave } from "../src/finish";
import { compareImages, describeDifference, listFixtures, loadFixture } from "./support/fixtures";

describe.each(listFixtures({ method: "rcd" }).map((f) => [f.scene, f.id]))("RCD on %s (%s)", (scene, id) => {
  it("gives RawTherapee's result", () => {
    const f = loadFixture(scene, id);
    const out = planesOf(f.width, f.height);
    rcd({ width: f.width, height: f.height, cfa: f.cfa, data: f.mosaic, clipGain: f.gain }, out);
    const rgba = interleave(out.red, out.green, out.blue);
    const rgb = new Float32Array(f.width * f.height * 3);
    for (let p = 0; p < f.width * f.height; p++) for (let c = 0; c < 3; c++) rgb[p * 3 + c] = rgba[p * 4 + c];
    const d = compareImages(rgb, f.expected, f.width, f.height);
    expect(d.mismatches, describeDifference(d)).toBe(0);
  });
});
