import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { TIME_ZONE } from "./format";
import type { Db } from "./ingest";
import { automations, automationVersions, lanes, media, messages, runs, settings } from "./schema";
import type { Lane } from "./worker";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const INDIA = 5.5 * HOUR; // no daylight saving, so a fixed offset is right

export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];
export const parseRange = (value: unknown): Range => RANGES.find((r) => String(r) === value) ?? 30;

/** Midnight in India at the start of the range, today included. */
export const rangeStart = (days: number, now: Date) => new Date(Math.floor((now.getTime() + INDIA) / DAY) * DAY - INDIA - (days - 1) * DAY);

// Every number counts the people who started in the range, however long the rest took. So the steps can be compared.
const totals = {
  started: count(),
  firstDm: count(runs.firstDmAt),
  tapped: count(runs.tappedAt),
  followed: count(runs.followedAt),
  unfollowed: count(runs.unfollowedAt),
  delivered: count(runs.deliveredAt),
  clicked: count(runs.clickedAt),
  failed: count(runs.failedAt),
  fromComments: sql<number>`count(*) filter (where ${runs.source} = 'comment')`.mapWith(Number),
  missed: sql<number>`count(*) filter (where ${runs.missed})`.mapWith(Number),
  missedSent: sql<number>`count(${runs.firstDmAt}) filter (where ${runs.missed})`.mapWith(Number),
  // Matches FILTERS.new_follower.
  newFollowers: sql<number>`count(*) filter (where ${runs.followedAt} is not null and ${runs.promptedAt} is not null and ${runs.unfollowedAt} is null)`.mapWith(Number),
  // The click rate only makes sense for people who were sent a link.
  withLink: sql<number>`count(${runs.deliveredAt}) filter (where ${automationVersions.linkUrl} is not null)`.mapWith(Number),
};
export type Totals = Record<keyof typeof totals, number>;

/** Whose numbers: a whole account's, or one automation's. */
export type Scope = { accountId: string } | { automationId: string };
const within = (s: Scope) => ("automationId" in s ? eq(runs.automationId, s.automationId) : eq(runs.accountId, s.accountId));
const inRange = (days: Range, now: Date, scope: Scope) => and(gte(runs.startedAt, rangeStart(days, now)), within(scope));

export async function getTotals(db: Db, scope: Scope, days: Range, now: Date): Promise<Totals> {
  const [row] = await db.select(totals).from(runs).innerJoin(automationVersions, eq(automationVersions.id, runs.versionId)).where(inRange(days, now, scope));
  return row!;
}

/** One row per day, including days when nothing happened. */
export async function getDaily(db: Db, scope: Scope, days: Range, now: Date) {
  const day = sql<string>`to_char(${runs.startedAt} at time zone ${sql.raw(`'${TIME_ZONE}'`)}, 'YYYY-MM-DD')`;
  const rows = await db.select({ day, started: count(), delivered: count(runs.deliveredAt) }).from(runs).where(inRange(days, now, scope)).groupBy(day);
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const first = rangeStart(days, now).getTime() + INDIA;
  return Array.from({ length: days }, (_, i) => {
    const key = new Date(first + i * DAY).toISOString().slice(0, 10);
    return byDay.get(key) ?? { day: key, started: 0, delivered: 0 };
  });
}

export const getTop = (db: Db, accountId: string, days: Range, now: Date) =>
  db
    .select({ id: automations.id, name: automations.name, status: automations.status, thumbnailUrl: media.thumbnailUrl, keywords: automations.keywords, anyComment: automations.anyComment, started: count(), delivered: count(runs.deliveredAt) })
    .from(runs)
    .innerJoin(automations, eq(automations.id, runs.automationId))
    .leftJoin(media, eq(media.id, automations.mediaId))
    .where(inRange(days, now, { accountId }))
    .groupBy(automations.id, media.id)
    .orderBy(desc(count(runs.deliveredAt)), desc(count()))
    .limit(5);

/** Everything that decides whether an account's messages are going out. */
export async function getHealth(db: Db, accountId: string, now: Date) {
  const [s] = await db.select().from(settings).where(eq(settings.accountId, accountId));
  const blocked = await db.select().from(lanes).where(and(eq(lanes.accountId, accountId), gt(lanes.blockedUntil, now)));
  const waiting = await db.select({ step: messages.step, n: count() }).from(messages).where(and(eq(messages.accountId, accountId), eq(messages.status, "queued"))).groupBy(messages.step);
  const [live] = await db.select({ n: count() }).from(automations).where(and(eq(automations.accountId, accountId), eq(automations.status, "live")));
  const [failed] = await db.select({ n: count() }).from(runs).where(and(eq(runs.accountId, accountId), gt(runs.failedAt, new Date(now.getTime() - DAY))));
  const queued = (...steps: string[]) => waiting.filter((w) => steps.includes(w.step)).reduce((sum, w) => sum + w.n, 0);
  return {
    paused: s?.paused ?? true,
    pauseReason: s?.pauseReason ?? null,
    forceAsk: s?.forceAsk ?? false,
    lastEventAt: s?.lastEventAt ?? null,
    quiet: Boolean(s?.lastEventAt && now.getTime() - s.lastEventAt.getTime() > 2 * DAY),
    live: live!.n,
    failedToday: failed!.n,
    waiting: { answers: queued("answer", "follow_ask"), first: queued("first_dm"), public: queued("public_reply") } satisfies Record<Lane, number>,
    // A limit set by Instagram ends by itself. Only a stop after repeated failures waits for the owner.
    blocked: blocked.map((l) => ({ name: l.name, until: l.blockedUntil!, reason: l.reason, needsOwner: Boolean(l.reason?.includes("failures in a row")) })),
  };
}
export type Health = Awaited<ReturnType<typeof getHealth>>;

const STATES = {
  clicked: isNotNull(runs.clickedAt),
  delivered: and(isNotNull(runs.deliveredAt), isNull(runs.clickedAt)),
  failed: and(isNotNull(runs.failedAt), isNull(runs.deliveredAt)),
  follow: and(isNotNull(runs.promptedAt), isNull(runs.deliveredAt), isNull(runs.failedAt)),
  sent: and(or(isNotNull(runs.firstDmAt), isNotNull(runs.tappedAt)), isNull(runs.promptedAt), isNull(runs.deliveredAt), isNull(runs.failedAt)),
  waiting: and(isNull(runs.firstDmAt), isNull(runs.tappedAt), isNull(runs.promptedAt), isNull(runs.deliveredAt), isNull(runs.failedAt)),
} satisfies Record<string, SQL | undefined>;
export type RunState = keyof typeof STATES;

// Someone is only asked to follow after Instagram said they didn't, so "asked, then confirmed" means a new follower.
const FILTERS = {
  new_follower: and(isNotNull(runs.followedAt), isNotNull(runs.promptedAt), isNull(runs.unfollowedAt)),
  following: and(isNotNull(runs.followedAt), isNull(runs.promptedAt), isNull(runs.unfollowedAt)),
  unfollowed: isNotNull(runs.unfollowedAt),
  missed: eq(runs.missed, true),
  ...STATES,
} satisfies Record<string, SQL | undefined>;
export type RunFilter = keyof typeof FILTERS;
export const isRunFilter = (value: unknown): value is RunFilter => typeof value === "string" && Object.hasOwn(FILTERS, value);

/** Matches FILTERS. Null means Instagram hasn't confirmed anything, because they haven't tapped or no follow is required. */
export function followOf(r: Pick<typeof runs.$inferSelect, "followedAt" | "promptedAt" | "unfollowedAt">): "new_follower" | "following" | "unfollowed" | "not_yet" | null {
  if (r.unfollowedAt) return "unfollowed";
  if (r.followedAt) return r.promptedAt ? "new_follower" : "following";
  return r.promptedAt ? "not_yet" : null;
}

/** Each run is in exactly one state. Matches STATES. */
export function stateOf(r: Pick<typeof runs.$inferSelect, "clickedAt" | "deliveredAt" | "failedAt" | "promptedAt" | "firstDmAt" | "tappedAt">): RunState {
  if (r.clickedAt) return "clicked";
  if (r.deliveredAt) return "delivered";
  if (r.failedAt) return "failed";
  if (r.promptedAt) return "follow";
  return r.firstDmAt || r.tappedAt ? "sent" : "waiting";
}

/** How many people each filter shows. */
export async function countRuns(db: Db, scope: Scope): Promise<Record<RunFilter | "all", number>> {
  const n = (which: SQL | undefined) => sql<number>`count(*) filter (where ${which})`.mapWith(Number);
  const each = Object.fromEntries(Object.entries(FILTERS).map(([k, which]) => [k, n(which)])) as Record<RunFilter, ReturnType<typeof n>>;
  const [row] = await db.select({ all: count(), ...each }).from(runs).where(within(scope));
  return row!;
}

const PAGE = 50;
export async function listRuns(db: Db, scope: Scope, now: Date, { filter, page = 1 }: { filter?: RunFilter; page?: number } = {}) {
  // ponytail: offset paging. Switch to a cursor if pages in the thousands get slow
  const rows = await db
    .select({ run: runs, automation: automations.name, retryUntil: lastTry(db) })
    .from(runs)
    .innerJoin(automations, eq(automations.id, runs.automationId))
    .where(and(filter ? FILTERS[filter] : undefined, within(scope)))
    .orderBy(desc(runs.startedAt), desc(runs.id))
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  return {
    more: rows.length > PAGE,
    rows: rows.slice(0, PAGE).map(({ run, automation, retryUntil }) => ({
      ...run,
      automation,
      state: stateOf(run),
      follow: followOf(run),
      canRetry: Boolean(run.failedAt && !run.deliveredAt && !run.personId.startsWith("gone:") && retryUntil && new Date(retryUntil) > now),
    })),
  };
}

/** Until when Instagram allows another try: 7 days after a comment, 24 hours after a tap. */
const lastTry = (db: Db) =>
  sql<string | null>`(${db
    .select({ at: sql`${messages.eventAt} + case when ${messages.step} = 'first_dm' then interval '6 days 23 hours' else interval '23 hours 55 minutes' end` })
    .from(messages)
    .where(and(eq(messages.runId, runs.id), inArray(messages.step, ["first_dm", "answer"])))
    .orderBy(desc(messages.id))
    .limit(1)})`;

/** Queues a failed run again. Returns what's wrong, or null. */
export async function retryRun(db: Db, id: string, now: Date): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [run] = await tx.select().from(runs).where(eq(runs.id, id)).for("update");
    if (!run?.failedAt || run.deliveredAt || run.personId.startsWith("gone:")) return "This one is no longer failed.";
    const [last] = await tx.select().from(messages).where(and(eq(messages.runId, id), inArray(messages.step, ["first_dm", "answer"]))).orderBy(desc(messages.id)).limit(1);
    const allowed = last?.step === "first_dm" ? 7 * DAY - HOUR : DAY - 5 * 60_000;
    if (!last || now.getTime() - last.eventAt.getTime() > allowed) return "It’s too late. Instagram no longer allows a DM for this.";
    const [open] = await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.automationId, run.automationId), eq(runs.personId, run.personId), isNull(runs.failedAt)));
    if (open) return "This person has already started again with a newer comment.";
    await tx.update(runs).set({ failedAt: null, failReason: null }).where(eq(runs.id, id));
    await tx.insert(messages).values({ accountId: run.accountId, runId: id, trigger: last.trigger, step: last.step, attempt: last.attempt + 1, eventAt: last.eventAt, dueAt: now });
    return null;
  });
}

/** Restarts a lane that stopped after repeated failures. Limits set by Instagram can't be skipped. */
export const resumeLane = (db: Db, accountId: string, name: Lane) =>
  db.update(lanes).set({ blockedUntil: null, reason: null, failures: 0 }).where(and(eq(lanes.accountId, accountId), eq(lanes.name, name), sql`${lanes.reason} like '%failures in a row%'`));
