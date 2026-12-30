import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { ingest } from "@/lib/ingest";
import { parseEvents, validSignature } from "@/lib/meta";
import { db, instagram, wake } from "@/lib/server";

const reply = (status: number, body = "") => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

/** Meta checks once, at setup, that this address is ours. */
export function GET(request: Request) {
  if (!instagram) return reply(404);
  const query = new URL(request.url).searchParams;
  const got = Buffer.from(query.get("hub.verify_token") ?? "");
  const want = Buffer.from(instagram.WEBHOOK_VERIFY_TOKEN);
  const ok = query.get("hub.mode") === "subscribe" && got.length === want.length && timingSafeEqual(got, want);
  return ok ? reply(200, query.get("hub.challenge") ?? "") : reply(403);
}

export async function POST(request: Request) {
  if (!instagram) return reply(404);
  const raw = new Uint8Array(await request.arrayBuffer()); // Vercel refuses bodies over 4.5 MB
  if (!validSignature(raw, request.headers.get("x-hub-signature-256"), instagram.META_APP_SECRET)) return reply(401);

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return reply(400);
  }
  const now = new Date();
  // If this throws, the answer is a 500 and Meta sends the batch again.
  if (await ingest(db, parseEvents(body, instagram.IG_ACCOUNT_ID, now), now)) after(() => wake()); // the schedule covers a failed wake
  return reply(200);
}
