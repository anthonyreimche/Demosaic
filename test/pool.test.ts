// A decode split across workers gives what one worker gives, and ends every
// worker when it is given up on or one fails. The workers here run in place.

import { describe, expect, it } from "vitest";
import { BandWorker, type BandRequest } from "../src/band-job";
import { runJob, type DecodeJob } from "../src/job";
import { DEFAULT_OPTIONS } from "../src/options";
import { decodeInBands, splits, type BandPort } from "../src/pool";
import { interactiveWorkers } from "../src/runtime";
import { mosaicImage, RGGB, type Scene } from "./support/libraw-image";

const W = 96;
const H = 900;

const scene: Scene = (r, c, colour) => 4000 + 9000 * colour + ((r * 5 + c * 3) % 61 < 25 ? 15000 : 0) + 3000 * Math.sin((r + c) / 7);

function job(over: Partial<DecodeJob> = {}): DecodeJob {
  return {
    image: mosaicImage(scene, W, H, RGGB),
    binned: false,
    cfa: RGGB,
    unitsPerLevel: 4,
    options: { ...DEFAULT_OPTIONS, method: "rcd" },
    mul: [2, 1, 1.5],
    rgbCam: [1.6, -0.5, -0.1, -0.2, 1.4, -0.2, 0, -0.4, 1.4],
    gain: 1,
    ...over,
  };
}

interface Ports {
  start: () => BandPort;
  started: number;
  ended: number;
  requests: BandRequest["op"][];
}

/** Ports whose workers run in place, a turn of the event loop apart. */
function inPlace(fail?: BandRequest["op"]): Ports {
  const ports: Ports = {
    started: 0,
    ended: 0,
    requests: [],
    start: () => {
      ports.started++;
      const worker = new BandWorker();
      return {
        request: async (request) => {
          await new Promise((r) => setTimeout(r, 0));
          ports.requests.push(request.op);
          if (request.op === fail) return { op: "error", error: "Aborted(OOM)", transient: true };
          return worker.handle(request);
        },
        end: () => void ports.ended++,
      };
    },
  };
  return ports;
}

describe("decodeInBands", () => {
  it("gives what one worker gives", async () => {
    const one = runJob(job());
    const ports = inPlace();
    const split = await decodeInBands(job(), 3, ports.start, new AbortController().signal);
    expect(ports.started).toBe(3);
    expect(split).toMatchObject({ width: W, height: H });
    let worst = 0;
    for (let i = 0; i < one.data.length; i++) worst = Math.max(worst, Math.abs(one.data[i] - split.data[i]));
    expect(worst).toBeLessThan(1e-6);
    expect(split.data.buffer).toBeInstanceOf(ArrayBuffer);
    expect(ports.ended).toBe(3);
  });

  it.each([
    ["rcd-vng4", false, 30],
    ["rcd-vng4", true, 20],
    ["amaze-vng4", false, 0],
  ] as const)("gives what one worker gives for %s (auto %s, contrast %s)", async (method, autoThreshold, contrast) => {
    const options = { ...DEFAULT_OPTIONS, method, autoThreshold, contrast };
    const one = runJob(job({ options }));
    const split = await decodeInBands(job({ options }), 3, inPlace().start, new AbortController().signal);
    expect(split.threshold).toBe(one.threshold);
    let worst = 0;
    for (let i = 0; i < one.data.length; i++) worst = Math.max(worst, Math.abs(one.data[i] - split.data[i]));
    expect(worst).toBeLessThan(1e-6);
  });

  it("goes through its phases in order, the lead sharing the image first and finishing last", async () => {
    const ports = inPlace();
    await decodeInBands(job(), 3, ports.start, new AbortController().signal);
    expect(ports.requests[0]).toBe("share");
    expect(ports.requests.at(-1)).toBe("finish");
    expect(ports.requests.filter((op) => op === "demosaic")).toHaveLength(3);
    expect(ports.requests).not.toContain("threshold");
  });

  it("ends every worker at once when the decode is given up on", async () => {
    const ports = inPlace();
    const ctl = new AbortController();
    const decoding = decodeInBands(job(), 3, ports.start, ctl.signal);
    await new Promise((r) => setTimeout(r, 2));
    ctl.abort();
    await expect(decoding).rejects.toMatchObject({ name: "AbortError" });
    expect(ports.ended).toBe(ports.started);
  });

  it("passes on a worker's failure as it was, transient or not, ending every worker", async () => {
    const ports = inPlace("demosaic");
    await expect(decodeInBands(job(), 3, ports.start, new AbortController().signal)).rejects.toMatchObject({ transient: true });
    expect(ports.ended).toBe(3);
  });
});

describe("how many workers", () => {
  it("leaves two threads to the app and stops at 8", () => {
    expect(interactiveWorkers(32)).toBe(8);
    expect(interactiveWorkers(6)).toBe(4);
    expect(interactiveWorkers(2)).toBe(1);
  });

  it("splits only an image tall enough for two bands", () => {
    expect(splits(4000, 8)).toBe(true);
    expect(splits(300, 8)).toBe(false);
    expect(splits(4000, 1)).toBe(false);
  });
});
