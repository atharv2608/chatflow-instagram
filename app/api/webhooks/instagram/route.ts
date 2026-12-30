import { timingSafeEqual } from "node:crypto";
import { and, inArray, isNull, lt, or } from "drizzle-orm";
import { after } from "next/server";
import { ingest } from "@/lib/ingest";
import { parseEvents, safeError, validSignature } from "@/lib/meta";
import { settings } from "@/lib/schema";
import { accounts, db, instagram, wake } from "@/lib/server";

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

  let body: any;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return reply(400);
  }
  const now = new Date();
  // One delivery can hold events for several accounts. A failure in one must not hold up the others.
  const ids = accounts.map((a) => a.id).filter((id) => Array.isArray(body?.entry) && body.entry.some((e: any) => e?.id === id));
  let work = false;
  let failed = false;
  for (const id of ids) {
    try {
      if (await ingest(db, id, parseEvents(body, id, now), now)) work = true;
    } catch (e) {
      console.error("webhook:", safeError(e));
      failed = true;
    }
  }
  // The schedule covers a failed wake-up.
  if (work) after(() => wake().catch((e) => console.error("webhook: wake", safeError(e))));
  if (failed) return reply(500); // Meta sends the batch again. What was saved isn't saved twice
  after(() =>
    db
      .update(settings)
      .set({ lastEventAt: now })
      .where(and(inArray(settings.accountId, ids), or(isNull(settings.lastEventAt), lt(settings.lastEventAt, new Date(now.getTime() - 60_000)))))
      .catch((e) => console.error("webhook: last event", safeError(e))),
  );
  return reply(200);
}
