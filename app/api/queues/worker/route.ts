import { handleCallback } from "@vercel/queue";
import { safeError } from "@/lib/meta";
import { wake, workerDeps } from "@/lib/server";
import { work } from "@/lib/worker";

export const maxDuration = 300;

// Private: vercel.json makes this a queue consumer, so it has no public address.
export const POST = handleCallback(async () => {
  if (!workerDeps) return console.log("worker: Instagram isn't connected");
  const next = await work(workerDeps).catch((e) => {
    throw new Error(safeError(e)); // the queue logs this and tries again
  });
  if (next !== null && next < 3_600_000) await wake(next); // the 15-minute schedule covers anything later
});
