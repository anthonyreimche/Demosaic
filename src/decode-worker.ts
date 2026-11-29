// Demosaic, a Safelight extension (GPL-3.0-or-later).
// The worker a decode's pixel work runs in (job.ts). Built inline into the
// bundle, so it loads wherever the extension does.

import { mayPass } from "./errors";
import { runJob, type DecodeJob, type DecodeReply } from "./job";

onmessage = (e: MessageEvent<DecodeJob>) => {
  let reply: DecodeReply;
  try {
    reply = { output: runJob(e.data) };
  } catch (err) {
    reply = { error: err instanceof Error ? err.message : String(err), transient: mayPass(err) };
  }
  postMessage(reply, { transfer: "output" in reply ? [reply.output.data.buffer] : [] });
};
