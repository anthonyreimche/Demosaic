// The RawTherapee oracle fixtures load, have the sizes the index gives and
// hold only finite values. The ports are checked against them elsewhere.

import { describe, expect, it } from "vitest";
import { compareImages, describeDifference, fixtureIndex, listFixtures, loadFixture } from "./support/fixtures";

const BAYER = new Set(["0112", "1021", "1201", "2110"]);

describe("oracle fixtures", () => {
  const index = fixtureIndex();

  it("index every scene with a Bayer layout and a mosaic in RawTherapee's raw scale", () => {
    expect(Object.keys(index.scenes).length).toBeGreaterThan(0);
    for (const [name, scene] of Object.entries(index.scenes)) {
      expect(BAYER.has(scene.cfa.join("")), name).toBe(true);
      const { mosaic } = loadFixture(name, listFixtures({ scene: name })[0].id);
      expect(mosaic.length).toBe(scene.width * scene.height);
      for (const v of mosaic) {
        if (!(v >= 0 && v <= 65535)) throw new Error(`${name}: mosaic value ${v}`);
      }
    }
  });

  for (const entry of index.fixtures) {
    it(`${entry.scene} ${entry.id} loads, finite`, () => {
      const f = loadFixture(entry.scene, entry.id);
      expect(f.expected.length).toBe(f.width * f.height * f.channels);
      expect(f.input.length).toBe(f.width * f.height * (f.method === "rgb2l" ? 3 : 1));
      for (let i = 0; i < f.expected.length; i++) {
        if (!Number.isFinite(f.expected[i])) throw new Error(`${entry.file}: value ${i} is ${f.expected[i]}`);
      }
      const reportsThreshold = f.method === "dual-amaze" || f.method === "dual-rcd" || f.method === "blendmask";
      expect(f.threshold !== undefined).toBe(reportsThreshold);
      if (f.threshold !== undefined) {
        expect(f.threshold).toBeGreaterThanOrEqual(0);
        expect(f.threshold).toBeLessThanOrEqual(100);
      }
    });
  }

  it("exercise Auto threshold with a tile it accepts", () => {
    const auto = index.fixtures.filter((f) => f.method !== "rgb2l" && f.params[1] === 1);
    expect(auto.length).toBeGreaterThan(0);
    for (const f of auto) expect(f.threshold, `${f.scene} ${f.id}`).toBeGreaterThan(0);
  });

  it("compare images value by value", () => {
    const f = loadFixture("composite", "amaze");
    expect(compareImages(f.expected, f.expected, f.width, f.height)).toEqual({ maxAbs: 0, maxRelative: 0, mismatches: 0, at: null });
    const changed = f.expected.slice();
    const i = (10 * f.width + 7) * 3 + 2;
    changed[i] += 655.35;
    const d = compareImages(changed, f.expected, f.width, f.height);
    expect(d.mismatches).toBe(1);
    expect(d.at).toMatchObject({ x: 7, y: 10, channel: 2 });
    expect(d.maxRelative).toBeCloseTo(0.01, 6);
    expect(describeDifference(d)).toContain("x 7, y 10, channel 2");
    expect(compareImages(changed, f.expected, f.width, f.height, { margin: 11 }).mismatches).toBe(0);
  });
});
