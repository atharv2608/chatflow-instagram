import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, gte, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { hashBody, type MetaEvent } from "./meta";
import * as schema from "./schema";
import { automations, automationVersions, messages, runs, settings } from "./schema";
import { goneId } from "./privacy";
import { hasPhrase, normalize } from "./text";
import { confirm } from "./worker";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** After this many failed runs in a day, a person's comments are ignored, so they can't use up the hourly limit. */
const FAILED_RUNS_A_DAY = 3;

const newRunId = () => randomBytes(16).toString("base64url"); // 22 characters

const liveAutomations = async (db: Db, accountId: string) =>
  (
    await db
      .select({
        id: automations.id,
        versionId: automationVersions.id,
        mediaId: automations.mediaId,
        anyComment: automations.anyComment,
        keywords: automations.keywords,
        excluded: automations.excluded,
        dmKeyword: automations.dmKeyword,
        liveSince: automations.liveSince,
      })
      .from(automations)
      .innerJoin(automationVersions, eq(automationVersions.id, automations.versionId))
      .where(and(eq(automations.accountId, accountId), eq(automations.status, "live")))
      .orderBy(automations.createdAt)
  ).map((a) => ({ ...a, keywords: a.keywords.map(normalize), excluded: a.excluded.map(normalize) }));

type Automation = Awaited<ReturnType<typeof liveAutomations>>[number];

/** This post before any post, and a keyword before "any comment". */
export function matchComment(live: Automation[], mediaIds: string[], text: string) {
  const words = normalize(text);
  const candidates = live.filter(
    (a) => (a.mediaId === null || (a.mediaId !== "" && mediaIds.includes(a.mediaId))) && !a.excluded.some((k) => hasPhrase(words, k)),
  );
  const rank = (a: Automation) => (a.mediaId ? 0 : 2) + (a.anyComment ? 1 : 0);
  return candidates
    .filter((a) => a.anyComment || a.keywords.some((k) => hasPhrase(words, k)))
    .sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * Saves the work a batch of one account's events creates, all or nothing. Message text is used for matching
 * and never saved. Returns true if a worker should be woken. Late means we went looking for these comments: any from
 * before the automation went live are left alone.
 */
export async function ingest(db: Db, accountId: string, batch: MetaEvent[], now: Date, { late = false } = {}): Promise<boolean> {
  for (const e of batch) if (e.type === "echo") await confirmEcho(db, accountId, e, now);
  const incoming = batch.filter((e) => e.type !== "echo");
  if (!incoming.length) return false;

  const live = incoming.some((e) => e.type !== "tap") ? await liveAutomations(db, accountId) : [];
  const matched = incoming.flatMap((e) => {
    const a = e.type === "comment" ? matchComment(live, e.mediaIds, e.text) : undefined;
    return e.type === "comment" && a && (!late || (a.liveSince && e.at >= a.liveSince)) ? [{ ...e, a }] : [];
  });

  const unreachable = matched.length
    ? await db
        .select({ personId: runs.personId })
        .from(runs)
        .where(and(eq(runs.accountId, accountId), inArray(runs.personId, matched.map((c) => c.personId)), gt(runs.failedAt, new Date(now.getTime() - 86_400_000))))
        .groupBy(runs.personId)
        .having(gte(count(), FAILED_RUNS_A_DAY))
    : [];
  const comments = matched.filter((c) => !unreachable.some((u) => u.personId === c.personId));

  const created = await db.transaction(async (tx) => {
    let added = 0;
    const answer = async (runId: string, e: { key: string; at: Date }) => {
      await tx.update(runs).set({ tappedAt: sql`coalesce(${runs.tappedAt}, ${e.at.toISOString()}::timestamptz)` }).where(eq(runs.id, runId));
      const rows = await tx
        .insert(messages)
        .values({ accountId, runId, trigger: e.key, step: "answer", eventAt: e.at, dueAt: now })
        .onConflictDoNothing() // already handled
        .returning({ id: messages.id });
      added += rows.length;
    };

    if (comments.length) {
      // Unique indexes allow one run per comment, and one open run per person and automation. The rest are skipped.
      const started = await tx
        .insert(runs)
        .values(
          comments.map((c) => ({
            id: newRunId(),
            accountId,
            automationId: c.a.id,
            versionId: c.a.versionId,
            source: "comment" as const,
            personId: c.personId,
            username: c.username,
            commentId: c.commentId,
            missed: late,
            startedAt: c.at,
          })),
        )
        .onConflictDoNothing()
        .returning({ runId: runs.id, eventAt: runs.startedAt, commentId: runs.commentId });
      if (started.length)
        await tx.insert(messages).values(
          started.map(({ runId, eventAt, commentId }) => ({
            accountId, runId, eventAt, trigger: `c:${commentId}`, step: "first_dm" as const, dueAt: now,
          })),
        );
      added += started.length;
    }

    const ownedBy = (personId: string) => and(eq(runs.accountId, accountId), or(eq(runs.personId, personId), eq(runs.recipientId, personId)));

    for (const e of incoming) {
      if (e.type === "tap") {
        const [run] = await tx.select().from(runs).where(and(eq(runs.id, e.runId), eq(runs.accountId, accountId), or(ownedBy(e.personId), eq(runs.personId, goneId(e.runId)))));
        if (!run) continue;
        if (run.personId !== goneId(run.id)) {
          await answer(run.id, e);
          continue;
        }
        // An old button, from before this person's data was removed. The random ID in it shows that it was sent to them.
        const [newer] = await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.automationId, run.automationId), ownedBy(e.personId), isNull(runs.failedAt))).limit(1);
        if (!newer) await tx.update(runs).set({ personId: e.personId }).where(eq(runs.id, run.id));
        await answer(newer?.id ?? run.id, e);
      }
      if (e.type === "text") {
        const words = normalize(e.text);
        const a = live.find((x) => x.dmKeyword && x.keywords.some((k) => hasPhrase(words, k)));
        if (a) {
          // Delivered twice: without this, a repeat after a failure would open a run that has no message.
          const [seen] = await tx.select({ id: messages.id }).from(messages).where(eq(messages.trigger, e.key)).limit(1);
          if (seen) continue;
          await tx
            .insert(runs)
            .values({ id: newRunId(), accountId, automationId: a.id, versionId: a.versionId, source: "dm", personId: e.personId, startedAt: e.at })
            .onConflictDoNothing();
          const [run] = await tx
            .select({ id: runs.id })
            .from(runs)
            .where(and(eq(runs.automationId, a.id), ownedBy(e.personId), isNull(runs.failedAt)))
            .orderBy(desc(runs.startedAt))
            .limit(1);
          if (run) await answer(run.id, e);
          continue;
        }
        // "Yes" or the button's own words count as a tap, but only from someone in progress.
        const open = await tx
          .select({ id: runs.id, first: automationVersions.buttonLabel, follow: automationVersions.followLabel })
          .from(runs)
          .innerJoin(automationVersions, eq(automationVersions.id, runs.versionId))
          .where(and(ownedBy(e.personId), isNull(runs.deliveredAt), isNull(runs.failedAt)))
          .orderBy(desc(runs.startedAt))
          .limit(10);
        const run = open.find((r) => words === "yes" || words === normalize(r.first) || words === normalize(r.follow));
        if (words && run) await answer(run.id, e);
      }
    }
    return added;
  });
  if (!created) return false;

  // Read after the commit. A worker that is finishing clears worker_until and then looks for work
  // once more, so either it sees these rows or we see that it has gone.
  const [s] = await db.select({ until: settings.workerUntil }).from(settings).where(eq(settings.accountId, accountId));
  return !s?.until || s.until < now;
}

/** Meta sends back a copy of our own messages. It settles any send whose answer never reached us. */
async function confirmEcho(db: Db, accountId: string, e: Extract<MetaEvent, { type: "echo" }>, now: Date) {
  const theirs = and(eq(runs.accountId, accountId), or(eq(runs.personId, e.personId), eq(runs.recipientId, e.personId)));
  const find = (which: SQL | undefined) =>
    db
      .select({ id: messages.id })
      .from(messages)
      .innerJoin(runs, eq(runs.id, messages.runId))
      .where(and(theirs, which))
      .orderBy(desc(messages.startedAt))
      .limit(1);
  // Already matched, so it says nothing about an identical message sent later.
  if ((await find(eq(messages.metaId, e.metaId))).length) return;
  const [match] = await find(and(inArray(messages.status, ["sending", "unknown"]), eq(messages.bodyHash, hashBody(e.text))));
  if (match) await confirm(db, match.id, { metaId: e.metaId, recipientId: e.personId }, now);
}
