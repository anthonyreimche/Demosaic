// Builds the synthetic scenes, samples them through a Bayer filter, runs
// RawTherapee's own demosaic functions on them (rt-oracle) and writes the
// results to test/fixtures. Run test/oracle/build.sh first.
//
//   node test/oracle/make-fixtures.mjs
//
// Before writing anything it checks the oracle: a constant grey comes back
// grey from every method, the methods agree on a smooth gradient away from
// the borders, and the dual methods at contrast 0 with Auto off are the
// detail method alone.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const oracle = join(here, "build", "rt-oracle.exe");
const scratch = join(here, "build", "tmp");
const fixtures = join(here, "..", "fixtures");

const WHITE = 65535;

// ---------------------------------------------------------------- utilities

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random) {
  const u = 1 - random();
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const clampRaw = (v) => Math.min(WHITE, Math.max(0, v));

function cfaDigits(cfa) {
  return cfa.join("");
}

function writeF32(path, data) {
  writeFileSync(path, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
}

function readF32(path) {
  const bytes = readFileSync(path);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer);
}

/** Float32 values as their four byte planes (all low bytes, then the next…),
 *  gzipped: the sign/exponent bytes of image data compress far better apart. */
function encode(data) {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const n = data.length;
  const planes = new Uint8Array(bytes.length);
  for (let i = 0; i < n; i++) {
    for (let b = 0; b < 4; b++) planes[b * n + i] = bytes[i * 4 + b];
  }
  return gzipSync(planes, { level: 9 });
}

function runOracle(method, width, height, cfa, input, params = [], options = []) {
  const inPath = join(scratch, "in.f32");
  const outPath = join(scratch, "out.f32");
  writeF32(inPath, input);
  const stdout = execFileSync(oracle, [method, String(width), String(height), cfaDigits(cfa), inPath, outPath, ...params.map(String), ...options], {
    encoding: "utf8",
  });
  const output = readF32(outPath);
  const line = stdout.trim();
  const threshold = line ? JSON.parse(line).threshold : undefined;
  return { output, threshold };
}

function mosaicOf(width, height, cfa, scene) {
  const mosaic = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = cfa[(y & 1) * 2 + (x & 1)];
      mosaic[y * width + x] = clampRaw(scene(x, y)[c]);
    }
  }
  return mosaic;
}

// ------------------------------------------------------------------ scenes

const inBox = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;

function siemensStar(x, y, cx, cy, radius, spokes, light, dark) {
  const dx = x + 0.5 - cx;
  const dy = y + 0.5 - cy;
  if (dx * dx + dy * dy > radius * radius) return null;
  const sector = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * 2 * spokes);
  return sector % 2 === 0 ? light : dark;
}

function zonePlate(x, y, cx, cy, radius, edgeFrequency, base, amplitude, tint) {
  const dx = x + 0.5 - cx;
  const dy = y + 0.5 - cy;
  const r2 = dx * dx + dy * dy;
  if (r2 > radius * radius) return null;
  // Local frequency k * r cycles per pixel reaches edgeFrequency at the rim.
  const k = edgeFrequency / radius;
  const v = 0.5 + 0.5 * Math.cos(Math.PI * k * r2);
  return tint.map((t) => base * t + amplitude * t * v);
}

/** Rotated square: edges at `angle` and `angle` + 90 degrees. */
function rotatedSquare(x, y, cx, cy, half, angle) {
  const dx = x + 0.5 - cx;
  const dy = y + 0.5 - cy;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const u = dx * c + dy * s;
  const v = -dx * s + dy * c;
  return Math.abs(u) <= half && Math.abs(v) <= half;
}

const PATCHES = [
  [52000, 3000, 2500],
  [3000, 50000, 2800],
  [2500, 3500, 54000],
  [3000, 46000, 50000],
  [48000, 2600, 47000],
  [50000, 49000, 3200],
  [56000, 26000, 1500],
  [20000, 2500, 42000],
  [600, 700, 650],
  [44000, 30000, 24000],
  [9000, 26000, 6000],
  [30000, 30000, 30000],
];

function colourPatches(x, y, x0, y0, cols, size) {
  const i = Math.floor((x - x0) / size);
  const j = Math.floor((y - y0) / size);
  if (x < x0 || y < y0 || i >= cols || j * cols + i >= PATCHES.length) return null;
  return PATCHES[j * cols + i];
}

function noiseField(width, height, seed, sigma) {
  const random = mulberry32(seed);
  const field = new Float64Array(width * height * 3);
  for (let i = 0; i < field.length; i++) field[i] = sigma * gaussian(random);
  return field;
}

/** The large scene, 301x261: AMaZE's tiles meet at rows and columns 128 and
 *  256, RCD's at 185, and every kind of content crosses a seam. */
function compositeScene(width, height) {
  const noise = noiseField(width, height, 0x5eed, 1);
  return (x, y) => {
    const n = (c) => noise[(y * width + x) * 3 + c];
    let rgb = [3000 + 20000 * (x / width), 5000 + 15000 * (y / height), 4000 + 10000 * ((x + y) / (width + height))];

    const star = siemensStar(x, y, 58, 58, 52, 18, [42000, 36000, 30000], [2500, 3500, 6000]);
    if (star) rgb = star;
    const zone = zonePlate(x, y, 168, 58, 52, 0.48, 3000, 30000, [1, 0.95, 0.85]);
    if (zone) rgb = zone;
    const patch = colourPatches(x, y, 224, 6, 3, 25);
    if (patch) rgb = patch;

    // Edges at 0..165 degrees, 15 degrees apart.
    if (y >= 116 && y < 154) {
      const slot = Math.floor(x / 25);
      if (rotatedSquare(x, y, slot * 25 + 12.5, 135, 10, (slot % 12) * (Math.PI / 12))) {
        rgb = slot % 2 ? [38000, 30000, 9000] : [9000, 21000, 40000];
      }
    }

    // A flat tile on RawTherapee's 80 px Auto threshold grid, in its L range
    // (2000..20000), with enough noise that its tile variance clears 0.5.
    if (inBox(x, y, 160, 160, 240, 240)) {
      rgb = [9000 + 155 * n(0), 9400 + 155 * n(1), 8800 + 155 * n(2)];
    }

    // Highlights: a clipped disk with a soft rim, a patch clipped in red
    // only, and a ramp into the clip point.
    if (inBox(x, y, 0, 160, 160, height)) {
      const dx = x + 0.5 - 48;
      const dy = y + 0.5 - 210;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r < 40) {
        const t = Math.min(1, Math.max(0, (40 - r) / 14));
        rgb = [20000 + 52000 * t, 18000 + 50000 * t, 15000 + 54000 * t];
      }
      if (inBox(x, y, 96, 164, 156, 200)) rgb = [WHITE, 41000 + 800 * n(1), 21000 + 800 * n(2)];
      if (inBox(x, y, 96, 206, 156, height)) {
        const t = (x - 96) / 59;
        rgb = [52000 + 16000 * t, 50000 + 16000 * t, 47000 + 16000 * t];
      }
    }

    // Fine stripes near Nyquist: vertical, horizontal and diagonal.
    if (inBox(x, y, 244, 160, width, height)) {
      const u = x - 244;
      const v = y - 160;
      let s;
      if (v < 34) s = Math.cos((Math.PI * 2 * u) / 2.2);
      else if (v < 68) s = Math.cos((Math.PI * 2 * v) / 2.4);
      else s = Math.cos((Math.PI * 2 * (u + v)) / 2.9);
      rgb = [16000 + 12000 * s, 17000 + 12000 * s, 15000 + 12000 * s];
    }

    // Seeded noise on a strip of the gradient and over the disk's foot.
    if (inBox(x, y, 0, 111, width, 116) || inBox(x, y, 0, 248, 96, height)) {
      rgb = rgb.map((v, c) => v + 1800 * n(c));
    }
    return rgb;
  };
}

/** The small scene, laid out for 131x97 and cropped for smaller sizes. At
 *  131x97 the one 80 px Auto threshold tile holds the star, so the search
 *  falls to its 40 px pass, which finds the flat noisy block at the right. */
function smallScene(width, height, seed) {
  const noise = noiseField(width, height, seed, 1);
  return (x, y) => {
    const n = (c) => noise[(y * width + x) * 3 + c];
    let rgb = [4000 + 26000 * (x / width), 6000 + 18000 * (1 - y / height), 5000 + 9000 * (y / height)];
    const star = siemensStar(x, y, 24, 26, 22, 12, [40000, 38000, 31000], [3000, 3000, 5000]);
    if (star) rgb = star;
    const zone = zonePlate(x, y, 68, 26, 22, 0.46, 4000, 28000, [0.9, 1, 0.9]);
    if (zone) rgb = zone;
    const patch = colourPatches(x, y, 2, 52, 6, 10);
    if (patch) rgb = patch;
    if (inBox(x, y, 2, 74, 62, height)) rgb = rgb.map((v, c) => v + 2500 * n(c));
    if (inBox(x, y, 64, 50, 74, height)) rgb = [WHITE, 60000 + 3000 * (y / height), 30000];
    if (inBox(x, y, 76, 50, 86, height)) rgb = [WHITE, WHITE, WHITE];
    if (inBox(x, y, 88, 50, width, height)) rgb = [9000 + 300 * n(0), 9400 + 300 * n(1), 8800 + 300 * n(2)];
    return rgb;
  };
}

function constantScene(value) {
  return () => [value, value, value];
}

function gradientRgb(x, y, width, height) {
  return [5000 + 30000 * (x / width) + 8000 * (y / height), 8000 + 20000 * (y / height), 6000 + 10000 * ((x + y) / (width + height))];
}

// --------------------------------------------------------------- the plan

const RGGB = [0, 1, 1, 2];
const GRBG = [1, 0, 2, 1];
const GBRG = [1, 2, 0, 1];
const BGGR = [2, 1, 1, 0];

const SCENES = [
  {
    name: "composite",
    description:
      "301x261 RGGB (odd size): Siemens star, zone plate to 0.48 cycles/px, saturated patches, edges every 15 degrees, a flat noisy 80 px tile that Auto threshold finds on its first pass, clipped and near-clip highlights, fine stripes, noise; crosses AMaZE's and RCD's tile seams",
    width: 301,
    height: 261,
    cfa: RGGB,
    scene: compositeScene(301, 261),
    runs: [
      { id: "amaze", method: "amaze" },
      { id: "rcd", method: "rcd" },
      { id: "dual-amaze-auto", method: "dual-amaze", params: [20, 1] },
      { id: "dual-rcd-20", method: "dual-rcd", params: [20, 0] },
      { id: "rgb2l", method: "rgb2l", inputFrom: "amaze" },
      { id: "blendmask-auto", method: "blendmask", params: [20, 1], inputFrom: "rgb2l" },
    ],
  },
  {
    name: "small-gbrg",
    description:
      "131x97 GBRG (odd size): star, zone plate, patches, clipped strips, noise and a flat noisy block that Auto threshold finds on its 40 px pass; one tile for every method",
    width: 131,
    height: 97,
    cfa: GBRG,
    scene: smallScene(131, 97, 0xb0b),
    runs: [
      { id: "amaze", method: "amaze" },
      { id: "amaze-gain2", method: "amaze", options: ["--gain=2"] },
      { id: "rcd", method: "rcd" },
      { id: "vng4", method: "vng4" },
      { id: "lmmse-0", method: "lmmse", params: [0] },
      { id: "lmmse-2", method: "lmmse", params: [2] },
      { id: "lmmse-6", method: "lmmse", params: [6] },
      { id: "dual-amaze-20", method: "dual-amaze", params: [20, 0] },
      { id: "dual-rcd-auto", method: "dual-rcd", params: [20, 1] },
      { id: "rgb2l", method: "rgb2l", inputFrom: "amaze" },
      { id: "blendmask-35", method: "blendmask", params: [35, 0], inputFrom: "rgb2l" },
    ],
  },
  {
    name: "small-grbg",
    description: "80x60 GRBG: the small scene, cropped, at a third filter phase",
    width: 80,
    height: 60,
    cfa: GRBG,
    scene: smallScene(80, 60, 0xc0c),
    runs: [
      { id: "amaze", method: "amaze" },
      { id: "rcd", method: "rcd" },
      { id: "vng4", method: "vng4" },
      { id: "lmmse-2", method: "lmmse", params: [2] },
    ],
  },
  {
    name: "small-bggr",
    description: "81x61 BGGR (odd size): the small scene, cropped, at the fourth filter phase",
    width: 81,
    height: 61,
    cfa: BGGR,
    scene: smallScene(81, 61, 0xd0d),
    runs: [
      { id: "amaze", method: "amaze" },
      { id: "rcd", method: "rcd" },
      { id: "vng4", method: "vng4" },
      { id: "lmmse-2", method: "lmmse", params: [2] },
    ],
  },
];

// ----------------------------------------------------------- sanity checks

const DEMOSAIC_RUNS = [
  ["amaze", []],
  ["rcd", []],
  ["vng4", []],
  ["lmmse", [0]],
  ["lmmse", [2]],
  ["lmmse", [6]],
  ["dual-amaze", [20, 0]],
  ["dual-amaze", [20, 1]],
  ["dual-rcd", [20, 0]],
  ["dual-rcd", [20, 1]],
];

/** Largest |a - b| over pixels at least `margin` from every border. */
function maxDiffInside(a, b, width, height, margin, channels = 3) {
  let max = 0;
  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      for (let c = 0; c < channels; c++) {
        const i = (y * width + x) * channels + c;
        max = Math.max(max, Math.abs(a[i] - b[i]));
      }
    }
  }
  return max;
}

function expectFinite(label, data) {
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i])) throw new Error(`${label}: non-finite value at ${i}`);
  }
}

function sanityChecks() {
  const report = [];
  const width = 301;
  const height = 263;
  const grey = 12345;

  // Grey in, grey out. LMMSE's 10 px zero padding darkens its outer frame, so
  // LMMSE is held to that only inside it; its gamma tables round-trip to
  // within a few units.
  for (const cfa of [RGGB, GBRG]) {
    const mosaic = mosaicOf(width, height, cfa, constantScene(grey));
    for (const [method, params] of DEMOSAIC_RUNS) {
      const { output } = runOracle(method, width, height, cfa, mosaic, params, ["--prefill=nan"]);
      expectFinite(`grey ${method} ${params}`, output);
      const margin = method === "lmmse" ? 10 : 0;
      const expected = new Float32Array(output.length).fill(grey);
      const err = maxDiffInside(output, expected, width, height, margin);
      const limit = method === "lmmse" ? 4 : method.includes("rcd") ? 0.2 : 0;
      report.push(`grey ${cfaDigits(cfa)} ${method} ${params.join(" ")}: max |err| ${err} (margin ${margin})`);
      if (err > limit) throw new Error(`constant grey: ${method} ${params} is off by ${err}`);
    }
  }

  // A linear gradient, 12 px in from the borders: RCD, VNG4 and LMMSE give it
  // back to within float rounding and LMMSE's gamma tables. AMaZE's
  // ratio-corrected estimates leave red and blue a few units low, with
  // scattered pixels up to about 63 (0.1% of white).
  const mosaic = mosaicOf(width, height, RGGB, (x, y) => gradientRgb(x, y, width, height));
  const truth = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) truth.set(gradientRgb(x, y, width, height), (y * width + x) * 3);
  }
  for (const [method, params] of DEMOSAIC_RUNS) {
    const { output } = runOracle(method, width, height, RGGB, mosaic, params);
    const err = maxDiffInside(output, truth, width, height, 12);
    const limit = method.includes("amaze") ? 100 : method === "lmmse" ? 3 : 0.2;
    report.push(`gradient ${method} ${params.join(" ")} vs the exact gradient: max |err| ${err.toFixed(3)} (12 px in)`);
    if (err > limit) throw new Error(`smooth gradient: ${method} ${params} is off by ${err}`);
  }

  // Contrast 0 with Auto off is the detail method alone, bit for bit.
  const scene = SCENES[0];
  const sceneMosaic = mosaicOf(scene.width, scene.height, scene.cfa, scene.scene);
  for (const [dual, plain] of [
    ["dual-amaze", "amaze"],
    ["dual-rcd", "rcd"],
  ]) {
    const a = runOracle(dual, scene.width, scene.height, scene.cfa, sceneMosaic, [0, 0]);
    const b = runOracle(plain, scene.width, scene.height, scene.cfa, sceneMosaic);
    const err = maxDiffInside(a.output, b.output, scene.width, scene.height, 0);
    report.push(`${dual} 0 0 vs ${plain} on ${scene.name}: max |diff| ${err}, threshold ${a.threshold}`);
    if (err !== 0 || a.threshold !== 0) throw new Error(`${dual} at contrast 0 is not ${plain}`);
  }

  // Every pixel is written: outputs prefilled with NaN and with 0 agree.
  for (const [method, params] of DEMOSAIC_RUNS) {
    const a = runOracle(method, scene.width, scene.height, scene.cfa, sceneMosaic, params, ["--prefill=nan"]);
    const b = runOracle(method, scene.width, scene.height, scene.cfa, sceneMosaic, params, ["--prefill=0"]);
    expectFinite(`${method} ${params} on ${scene.name}`, a.output);
    const err = maxDiffInside(a.output, b.output, scene.width, scene.height, 0);
    if (err !== 0) throw new Error(`${method} ${params} reads its output planes before writing them`);
  }
  report.push("every method writes every output pixel (NaN prefill = 0 prefill)");
  return report;
}

// ------------------------------------------------------------------ write

function main() {
  mkdirSync(scratch, { recursive: true });
  mkdirSync(fixtures, { recursive: true });

  for (const line of sanityChecks()) console.log(line);

  const index = {
    about:
      "Expected outputs of RawTherapee 5.13's own demosaic functions (scalar path) on synthetic mosaics, from test/oracle. Each .f32.gz file is gzip of the float32 little-endian values stored as four byte planes (every value's byte 0, then byte 1, 2, 3); test/support/fixtures.ts decodes them.",
    rawtherapee: "5.13",
    scenes: {},
    fixtures: [],
  };

  for (const scene of SCENES) {
    const { name, width, height, cfa } = scene;
    const mosaic = mosaicOf(width, height, cfa, scene.scene);
    const mosaicFile = `${name}.mosaic.f32.gz`;
    writeFileSync(join(fixtures, mosaicFile), encode(mosaic));
    index.scenes[name] = { description: scene.description, width, height, cfa, mosaic: mosaicFile };

    const outputs = new Map();
    for (const run of scene.runs) {
      const input = run.inputFrom ? outputs.get(run.inputFrom) : mosaic;
      const { output, threshold } = runOracle(run.method, width, height, cfa, input, run.params ?? [], run.options ?? []);
      expectFinite(`${name} ${run.id}`, output);
      outputs.set(run.id, output);
      const file = `${name}.${run.id}.f32.gz`;
      writeFileSync(join(fixtures, file), encode(output));
      const channels = output.length / (width * height);
      const entry = {
        scene: name,
        id: run.id,
        method: run.method,
        params: run.params ?? [],
        options: run.options ?? [],
        channels,
        file,
      };
      if (run.inputFrom) entry.input = `${name}.${run.inputFrom}.f32.gz`;
      if (threshold !== undefined) entry.threshold = threshold;
      index.fixtures.push(entry);
      console.log(`${name} ${run.id}${threshold !== undefined ? ` threshold ${threshold}` : ""}`);
    }
  }

  writeFileSync(join(fixtures, "index.json"), JSON.stringify(index, null, 2) + "\n");
  rmSync(scratch, { recursive: true, force: true });

  const written = new Set(["index.json", ...Object.values(index.scenes).map((s) => s.mosaic), ...index.fixtures.map((f) => f.file)]);
  const stale = readdirSync(fixtures).filter((name) => !written.has(name));
  if (stale.length) console.warn(`not in index.json (left from an earlier plan?): ${stale.join(", ")}`);
}

main();
