// Bands of rows demosaiced each with its halo give exactly what one pass over
// the whole image gives, for every method: what makes the decode's split
// across workers safe.

import { describe, expect, it } from "vitest";
import { BAND_ALIGN, bandsOf, demosaicBand, HALO } from "../src/bands";
import { demosaicLocal } from "../src/demosaic";
import { planesOf } from "../src/demosaic/types";
import { colourAt } from "../src/mosaic";
import { DEFAULT_OPTIONS, METHODS, type Method } from "../src/options";
import { GBRG } from "./support/libraw-image";

/** A mosaic with edges, fine stripes, colour and seeded noise: every method's
 *  direction tests and ratios have something to bite on. */
function testMosaic(width: number, height: number): Float32Array {
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32 - 0.5) * 900;
  const data = new Float32Array(width * height);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const colour = colourAt(GBRG, r, c);
      const edge = (r * 3 + c * 2) % 97 < 40 ? 30000 : 9000;
      const stripes = 6000 * Math.sin((c * c + r * r) / 900);
      data[r * width + c] = Math.max(0, Math.min(65535, edge + stripes + 2500 * colour + noise()));
    }
  }
  return data;
}

describe("bandsOf", () => {
  it("covers every row once, each band but the last a multiple of the alignment", () => {
    for (const [height, count] of [[4000, 8], [4001, 7], [300, 8], [1033, 3]] as const) {
      const bands = bandsOf(height, count);
      expect(bands[0].start).toBe(0);
      expect(bands.at(-1)?.end).toBe(height);
      for (let i = 1; i < bands.length; i++) expect(bands[i].start).toBe(bands[i - 1].end);
      for (const b of bands.slice(0, -1)) expect((b.end - b.start) % BAND_ALIGN).toBe(0);
      expect(bands.length).toBeLessThanOrEqual(count);
    }
  });

  it("keeps a short image in one band", () => {
    expect(bandsOf(300, 8)).toEqual([{ start: 0, end: 300 }]);
  });
});

const LOCAL_METHODS: Method[] = METHODS.filter((m) => m !== "amaze-vng4" && m !== "rcd-vng4");

describe.each(LOCAL_METHODS)("%s in bands", (method) => {
  it("equals one pass over the whole image", () => {
    const width = 203;
    const height = 3 * 256 + 37;
    const data = testMosaic(width, height);
    const options = { ...DEFAULT_OPTIONS, method, lmmseSteps: 6 };
    const whole = planesOf(width, height);
    demosaicLocal({ width, height, cfa: GBRG, data, clipGain: 2 }, options, whole);
    const banded = planesOf(width, height);
    const bands = bandsOf(height, 3);
    expect(bands.length).toBe(3);
    for (const band of bands) demosaicBand(data, width, height, GBRG, 2, band, options, banded);
    for (const c of ["red", "green", "blue"] as const) {
      let differ = 0;
      for (let i = 0; i < whole[c].length; i++) if (whole[c][i] !== banded[c][i]) differ++;
      expect(differ, `${c} values that differ (halo ${HALO[method]})`).toBe(0);
    }
  });
});

describe.each(["amaze", "rcd"] as const)("%s in a band whose rows end just past a tile step", (method) => {
  // AMaZE's border fill writes up to 15 rows past a tile when the image's
  // height is 1 to 15 rows past a multiple of its step: a band's rows must
  // never end there unless the image does.
  it("still equals one pass over the whole image", () => {
    const width = 403;
    const height = 1200;
    const data = testMosaic(width, height);
    const options = { ...DEFAULT_OPTIONS, method };
    const whole = planesOf(width, height);
    demosaicLocal({ width, height, cfa: GBRG, data, clipGain: 2 }, options, whole);
    for (const band of [{ start: 728, end: 984 }, { start: 856, end: 1112 }, { start: 256, end: 472 }]) {
      const banded = planesOf(width, height);
      demosaicBand(data, width, height, GBRG, 2, band, options, banded);
      let differ = 0;
      for (let i = band.start * width; i < band.end * width; i++) if (whole.red[i] !== banded.red[i] || whole.green[i] !== banded.green[i] || whole.blue[i] !== banded.blue[i]) differ++;
      expect(differ, `rows ${band.start} to ${band.end}`).toBe(0);
    }
  });
});

