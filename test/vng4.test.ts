// The VNG4 port against RawTherapee 5.13's own vng4_demosaic (test/oracle):
// bit for bit.

import { describe, expect, it } from "vitest";
import { planesOf } from "../src/demosaic/types";
import { vng4 } from "../src/demosaic/vng4";
import { compareImages, describeDifference, listFixtures, loadFixture } from "./support/fixtures";

describe.each(listFixtures({ method: "vng4" }).map((f) => [f.scene, f.id]))("VNG4 on %s (%s)", (scene, id) => {
  it("gives RawTherapee's result", () => {
    const f = loadFixture(scene, id);
    const out = planesOf(f.width, f.height);
    vng4({ width: f.width, height: f.height, cfa: f.cfa, data: f.mosaic, clipGain: f.gain }, out);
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
