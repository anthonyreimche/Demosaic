// RawTherapee 5.13 oracle fixtures (test/fixtures, made by
// test/oracle/make-fixtures.mjs): a scene's mosaic and what RawTherapee's own
// demosaic functions made of it.

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

/** Colour (0 red, 1 green, 2 blue) at the 2x2 positions from the image
 *  origin, row-major: [0, 1, 1, 2] is RGGB. */
export type Cfa = [number, number, number, number];

/** What the oracle ran: the demosaic methods take the mosaic; rgb2l takes an
 *  interleaved RGB image and gives the L plane dual_demosaic_RT builds;
 *  blendmask takes that L plane and gives buildBlendMask's blend plane. */
export type OracleMethod = "amaze" | "rcd" | "vng4" | "lmmse" | "dual-amaze" | "dual-rcd" | "rgb2l" | "blendmask";

export interface FixtureScene {
  description: string;
  width: number;
  height: number;
  cfa: Cfa;
  mosaic: string;
}

export interface FixtureEntry {
  scene: string;
  /** Unique within the scene, e.g. "amaze", "lmmse-6", "dual-rcd-auto". */
  id: string;
  method: OracleMethod;
  /** lmmse: [iterations]; dual-*, blendmask: [contrast 0..100, auto 0|1]. */
  params: number[];
  /** Extra oracle switches, e.g. "--gain=2". */
  options: string[];
  channels: 1 | 3;
  file: string;
  /** The file the method read, when it is not the scene's mosaic. */
  input?: string;
  /** The contrast threshold (0..100) the dual demosaic or blend mask used. */
  threshold?: number;
}

export interface FixtureIndex {
  about: string;
  rawtherapee: string;
  scenes: Record<string, FixtureScene>;
  fixtures: FixtureEntry[];
}

export interface Fixture {
  scene: string;
  id: string;
  method: OracleMethod;
  params: number[];
  width: number;
  height: number;
  cfa: Cfa;
  /** The scene's mosaic: float32, row-major, RawTherapee's raw scale (65535 = white). */
  mosaic: Float32Array;
  /** What the method read: the mosaic itself for the demosaic methods. */
  input: Float32Array;
  /** 3 for interleaved RGB, 1 for a plane (rgb2l, blendmask). */
  channels: 1 | 3;
  /** RawTherapee's output: interleaved RGB, row-major, or one plane. */
  expected: Float32Array;
  /** RawImageSource::initialGain the run used (AMaZE clips at 1 / gain). */
  gain: number;
  /** Contrast threshold (0..100) the dual demosaic or blend mask used. */
  threshold?: number;
}

const FIXTURES = new URL("../fixtures/", import.meta.url);

let index: FixtureIndex | undefined;
const decoded = new Map<string, Float32Array>();

export function fixtureIndex(): FixtureIndex {
  index ??= JSON.parse(readFileSync(new URL("index.json", FIXTURES), "utf8")) as FixtureIndex;
  return index;
}

/** The float32 values of a fixture file. The file is gzip of the values'
 *  four little-endian byte planes: every value's byte 0, then 1, 2 and 3. */
export function readFixtureFile(file: string): Float32Array {
  const cached = decoded.get(file);
  if (cached) return cached;
  const planes = gunzipSync(readFileSync(new URL(file, FIXTURES)));
  if (planes.length % 4 !== 0) throw new Error(`${file}: ${planes.length} bytes is not a whole number of float32 values`);
  const n = planes.length / 4;
  const bytes = new Uint8Array(planes.length);
  for (let i = 0; i < n; i++) {
    bytes[i * 4] = planes[i];
    bytes[i * 4 + 1] = planes[n + i];
    bytes[i * 4 + 2] = planes[2 * n + i];
    bytes[i * 4 + 3] = planes[3 * n + i];
  }
  const values = new Float32Array(bytes.buffer);
  decoded.set(file, values);
  return values;
}

export function listFixtures(filter: Partial<Pick<FixtureEntry, "scene" | "method">> = {}): FixtureEntry[] {
  return fixtureIndex().fixtures.filter((f) => (filter.scene === undefined || f.scene === filter.scene) && (filter.method === undefined || f.method === filter.method));
}

/** loadFixture("composite", "amaze"), loadFixture("small-gbrg", "lmmse-6")… */
export function loadFixture(scene: string, id: string): Fixture {
  const { scenes, fixtures } = fixtureIndex();
  const sceneInfo = scenes[scene];
  if (!sceneInfo) throw new Error(`no fixture scene "${scene}" (have ${Object.keys(scenes).join(", ")})`);
  const entry = fixtures.find((f) => f.scene === scene && f.id === id);
  if (!entry) {
    const ids = fixtures.filter((f) => f.scene === scene).map((f) => f.id);
    throw new Error(`no fixture "${id}" for scene "${scene}" (have ${ids.join(", ")})`);
  }
  const { width, height, cfa } = sceneInfo;
  const mosaic = readFixtureFile(sceneInfo.mosaic);
  const input = entry.input ? readFixtureFile(entry.input) : mosaic;
  const expected = readFixtureFile(entry.file);
  if (expected.length !== width * height * entry.channels) {
    throw new Error(`${entry.file}: ${expected.length} values, expected ${width}x${height}x${entry.channels}`);
  }
  const gainOption = entry.options.find((o) => o.startsWith("--gain="));
  const fixture: Fixture = {
    scene,
    id,
    method: entry.method,
    params: entry.params,
    width,
    height,
    cfa,
    mosaic,
    input,
    channels: entry.channels,
    expected,
    gain: gainOption ? Number(gainOption.slice("--gain=".length)) : 1,
  };
  if (entry.threshold !== undefined) fixture.threshold = entry.threshold;
  return fixture;
}

export interface Difference {
  /** Largest |actual - expected|; Infinity when either side is not finite. */
  maxAbs: number;
  /** maxAbs / 65535 (RawTherapee's white). */
  maxRelative: number;
  /** Values that differ at all. */
  mismatches: number;
  /** Where maxAbs is, or null when the arrays are equal. */
  at: { x: number; y: number; channel: number; actual: number; expected: number } | null;
}

export interface CompareOptions {
  /** 3 for interleaved RGB (the default), 1 for a plane. */
  channels?: number;
  /** Pixels this close to any border are left out. */
  margin?: number;
}

/** Compares two images of the same size, value by value. */
export function compareImages(actual: ArrayLike<number>, expected: ArrayLike<number>, width: number, height: number, options: CompareOptions = {}): Difference {
  const channels = options.channels ?? 3;
  const margin = options.margin ?? 0;
  const size = width * height * channels;
  if (actual.length !== size || expected.length !== size) {
    throw new Error(`compareImages: ${actual.length} and ${expected.length} values for ${width}x${height}x${channels}`);
  }
  let maxAbs = 0;
  let mismatches = 0;
  let at: Difference["at"] = null;
  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      for (let c = 0; c < channels; c++) {
        const i = (y * width + x) * channels + c;
        const a = actual[i];
        const e = expected[i];
        if (a === e) continue;
        mismatches++;
        const d = Number.isFinite(a) && Number.isFinite(e) ? Math.abs(a - e) : Infinity;
        if (d > maxAbs || at === null) {
          maxAbs = d;
          at = { x, y, channel: c, actual: a, expected: e };
        }
      }
    }
  }
  return { maxAbs, maxRelative: maxAbs / 65535, mismatches, at };
}

/** One line for a failing assertion. */
export function describeDifference(d: Difference): string {
  if (!d.at) return "identical";
  const { x, y, channel, actual, expected } = d.at;
  return `max |err| ${d.maxAbs} (${(d.maxRelative * 100).toPrecision(3)}% of 65535) at x ${x}, y ${y}, channel ${channel}: got ${actual}, expected ${expected}; ${d.mismatches} values differ`;
}
