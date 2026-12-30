import { and, asc, eq, gt, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { MetaError } from "./meta";
import { lanes, runs, settings } from "./schema";
import type { Deps } from "./worker";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How long after someone was confirmed as a follower to ask again. Instagram doesn't tell us when a person unfollows. */
const CHECKS = [HOUR, DAY, 7 * DAY, 30 * DAY];
const BATCH = 5;
const BUDGET_MS = 30_000;
const ENOUGH_USED = 50; // percent of Meta's limit. The rest is for messages

export function nextCheck(followedAt: Date, now: Date) {
  const at = CHECKS.map((ms) => followedAt.getTime() + ms).find((t) => t > now.getTime());
  return at ? new Date(at) : null;
}

/** If Instagram has stopped or slowed this account, only messages should use what's left. */
export async function isHeld(db: Deps["db"], accountId: string, now: Date) {
  const [stopped] = await db.select({ id: settings.accountId }).from(settings).where(and(eq(settings.accountId, accountId), isNotNull(settings.pauseReason)));
  const [held] = await db.select({ name: lanes.name }).from(lanes).where(and(eq(lanes.accountId, accountId), gt(lanes.blockedUntil, now))).limit(1);
  return Boolean(stopped || held);
}

/** Asks Instagram whether one account's confirmed followers still follow. Sends nothing. Anything left over waits for the next run. */
export async function checkFollows(d: Pick<Deps, "db" | "accountId" | "meta" | "now">): Promise<void> {
  const { db, accountId } = d;
  const clock = d.now ?? (() => new Date());
  const stopAt = Date.now() + BUDGET_MS;

  if (await isHeld(db, accountId, clock())) return;

  while (Date.now() < stopAt) {
    const now = clock();
    const due = db.select({ id: runs.id }).from(runs).where(and(eq(runs.accountId, accountId), lte(runs.followCheckAt, now))).orderBy(asc(runs.followCheckAt)).limit(BATCH).for("update", { skipLocked: true });
    // Moved ahead first, so another worker doesn't ask too, and one that dies is made up for in an hour.
    const batch = await db.update(runs).set({ followCheckAt: new Date(now.getTime() + HOUR) }).where(inArray(runs.id, due)).returning();
    if (!batch.length) return;
    const stop = await Promise.all(batch.map((run) => check(d, run, clock)));
    if (stop.includes(true)) return;
  }
}

/** Returns true if the rest should wait. */
async function check({ db, accountId, meta }: Pick<Deps, "db" | "accountId" | "meta">, run: typeof runs.$inferSelect, clock: () => Date): Promise<boolean> {
  // The second condition is for someone deleted while we were asking.
  const save = (set: Partial<Record<keyof typeof run, unknown>>) => db.update(runs).set(set as Partial<typeof runs.$inferInsert>).where(and(eq(runs.id, run.id), eq(runs.personId, run.personId)));
  const next = () => nextCheck(run.followedAt!, clock());
  try {
    const { follows, percent } = await meta.person(run.recipientId ?? run.personId);
    if (follows === undefined) await save({ followCheckAt: next(), followUnknown: true });
    else await save({ followCheckAt: next(), followUnknown: false, unfollowedAt: follows ? null : sql`coalesce(${runs.unfollowedAt}, ${clock().toISOString()}::timestamptz)` });
    return percent >= ENOUGH_USED;
  } catch (e) {
    if (!(e instanceof MetaError)) throw e;
    if (e.kind === "permanent") await save({ followCheckAt: next(), followUnknown: true }); // for example, they blocked the account
    if (e.kind === "limited") {
      const until = new Date(clock().getTime() + e.retryMs);
      await db.update(runs).set({ followCheckAt: until }).where(and(eq(runs.accountId, accountId), lt(runs.followCheckAt, until)));
    }
    // No clear answer: it's tried again in an hour, but not for ever.
    if ((e.kind === "temporary" || e.kind === "unknown") && clock().getTime() - run.followedAt!.getTime() > 31 * DAY) await save({ followCheckAt: null, followUnknown: true });
    return e.kind !== "permanent";
  }
}
