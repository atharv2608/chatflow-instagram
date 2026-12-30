import { handleCallback } from "@vercel/queue";
import { runWorker } from "@/lib/server";

export const maxDuration = 300;

// Private: vercel.json makes this a queue consumer, so it has no public address.
export const POST = handleCallback(runWorker);
