// Demosaic, a Safelight extension (GPL-3.0-or-later).
// A worker of a decode split across workers (band-job.ts). Built inline into
// the bundle, so it loads wherever the extension does.

import { BandWorker, type BandReply, type BandRequest } from "./band-job";
import { mayPass } from "./errors";

const state = new BandWorker();

onmessage = (e: MessageEvent<BandRequest>) => {
  let reply: BandReply;
  try {
    reply = state.handle(e.data);
  } catch (err) {
    reply = { op: "error", error: err instanceof Error ? err.message : String(err), transient: mayPass(err) };
  }
  postMessage(reply, { transfer: reply.op === "finished" ? [reply.data.buffer] : [] });
};
