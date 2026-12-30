import { and, eq, gt, inArray, lt, ne, notExists, or, type SQL, sql } from "drizzle-orm";
import type { Db } from "./ingest";
import { automations, automationVersions, defaults, media, messages, rateLimit, runs, session, verification } from "./schema";

const DAY = 86_400_000;
export const KEEP_DAYS = 90;

/** What replaces a person's ID. Unique, so the one-open-run index still works. */
export const goneId = (runId: string) => `gone:${runId}`;
const isGone = sql`'gone:' || ${runs.id}`;

/** Removes everything that says who these runs belong to. The times stay, so the totals don't change. */
async function forget(tx: Db, which: SQL | undefined, limit: number) {
  const chosen = await tx.select({ id: runs.id }).from(runs).where(and(which, ne(runs.personId, isGone))).limit(limit).for("update");
  const ids = chosen.map((r) => r.id);
  if (!ids.length) return 0;
  await tx
    .update(messages)
    .set({ status: "skipped", reason: "person deleted", startedAt: null })
    .where(and(inArray(messages.runId, ids), inArray(messages.status, ["queued", "claimed"])));
  // Left by a worker that died. Without this it would be tried again.
  await tx.update(messages).set({ status: "unknown" }).where(and(inArray(messages.runId, ids), eq(messages.status, "sending")));
  // The trigger contains Instagram's ID for the comment or DM.
  await tx.update(messages).set({ trigger: sql`'gone:' || ${messages.id}`, metaId: null, bodyHash: null }).where(inArray(messages.runId, ids));
  await tx.update(runs).set({ personId: isGone, recipientId: null, username: null, commentId: null, followCheckAt: null }).where(inArray(runs.id, ids));
  return ids.length;
}

/** Runs on every schedule. Forgets people 90 days after their last activity, and removes old sign-in records. */
export async function cleanUp(db: Db, now: Date) {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY);
  await db.delete(session).where(lt(session.expiresAt, now));
  await db.delete(verification).where(lt(verification.expiresAt, now));
  await db.delete(rateLimit).where(lt(rateLimit.lastRequest, now.getTime() - DAY)); // contains IP addresses
  const recent = db.select({ id: messages.id }).from(messages).where(and(eq(messages.runId, runs.id), sql`${messages.eventAt} >= ${cutoff.toISOString()}::timestamptz`));
  // ponytail: 1,000 a time, every 15 minutes, is 96,000 a day
  return db.transaction((tx) => forget(tx, and(lt(runs.startedAt, cutoff), notExists(recent)), 1000));
}

/** Forgets one person everywhere, by username or Instagram ID. Returns how many runs were theirs, or "busy". */
export async function deletePerson(db: Db, input: string, now = new Date()): Promise<number | "busy"> {
  const who = input.trim().replace(/^@/, "").toLowerCase();
  if (!/^[\w.]{1,50}$/.test(who)) return 0;
  return db.transaction(async (tx) => {
    const found = await tx
      .select({ a: runs.personId, b: runs.recipientId })
      .from(runs)
      .where(and(ne(runs.personId, isGone), or(sql`lower(${runs.username}) = ${who}`, eq(runs.personId, who), eq(runs.recipientId, who))));
    // Someone may have changed their username since, so go by ID.
    const ids = [...new Set(found.flatMap((r) => [r.a, r.b]).filter((id) => id !== null))];
    if (!ids.length) return 0;
    const theirs = or(inArray(runs.personId, ids), inArray(runs.recipientId, ids));
    await tx.select({ id: runs.id }).from(runs).where(theirs).for("update");
    const [sending] = await tx
      .select({ id: messages.id })
      .from(messages)
      .innerJoin(runs, eq(runs.id, messages.runId))
      .where(and(theirs, eq(messages.status, "sending"), gt(messages.startedAt, new Date(now.getTime() - 90_000))))
      .limit(1);
    if (sending) return "busy"; // its result would write their IDs back
    // We're about to forget which comments were theirs, so never look back past this moment for missed ones.
    const mine = tx.select({ id: runs.accountId }).from(runs).where(theirs);
    await tx.update(automations).set({ liveSince: now }).where(and(inArray(automations.accountId, mine), eq(automations.status, "live")));
    return forget(tx, theirs, 100_000);
  });
}

/** Everything except sign-in records, as a backup the owner keeps. */
export async function exportAll(db: Db, now: Date) {
  return {
    exportedAt: now,
    automations: await db.select().from(automations),
    versions: await db.select().from(automationVersions),
    people: await db.select().from(runs),
    posts: await db.select().from(media),
    defaults: await db.select().from(defaults),
  };
}
