import { and, eq, isNull, lte, or } from "drizzle-orm";
import { isHeld } from "./follows";
import { ingest } from "./ingest";
import { listMedia, syncMedia } from "./media";
import { MetaError } from "./meta";
import { automations, settings } from "./schema";
import type { Deps } from "./worker";

const MINUTE = 60_000;
const SETTLE_MS = 2 * MINUTE; // a notification may still be on its way
const EVERY_MS = 5 * MINUTE; // the worker often runs more than once between schedules
const REACH_MS = 7 * 24 * 60 * MINUTE - 2 * 60 * MINUTE; // Instagram allows a DM for 7 days after a comment
const BUDGET_MS = 30_000;
const ENOUGH_USED = 50; // percent of Meta's limit. The rest is for messages
// ponytail: 1,000 comments a time, newest first. On a busier account, remember where each post's last sweep ended.
const PAGES = 20;
const NEWEST_POSTS = 25; // for "Any post". Older posts rely on notifications alone

/**
 * Instagram doesn't send a notification for every comment, so this reads the comments themselves and starts whatever
 * was missed. Returns true if a worker should be woken. Not covered: replies to other comments, and comments on ads.
 */
export async function sweepComments(d: Pick<Deps, "db" | "accountId" | "meta" | "now">): Promise<boolean> {
  const { db, accountId, meta } = d;
  const clock = d.now ?? (() => new Date());
  const stopAt = Date.now() + BUDGET_MS;
  const now = clock();
  if (await isHeld(db, accountId, now)) return false;

  const live = await db
    .select({ mediaId: automations.mediaId, since: automations.liveSince })
    .from(automations)
    .where(and(eq(automations.accountId, accountId), eq(automations.status, "live")));
  if (!live.length) return false;
  // Only one worker gets this turn.
  const next = (ms: number) => db.update(settings).set({ sweepAt: new Date(now.getTime() + ms) });
  const [mine] = await next(EVERY_MS)
    .where(and(eq(settings.accountId, accountId), eq(settings.paused, false), or(isNull(settings.sweepAt), lte(settings.sweepAt, now))))
    .returning({ id: settings.accountId });
  if (!mine) return false;

  let wake = false;
  try {
    const posts = new Set(live.flatMap((a) => a.mediaId || []));
    if (live.some((a) => a.mediaId === null)) {
      await syncMedia(db, accountId, meta, now);
      for (const m of (await listMedia(db, accountId)).slice(0, NEWEST_POSTS)) posts.add(m.id);
    }
    // The first page of every post, then the second, so a busy post doesn't hold up the others.
    const queue = [...posts].map((id) => ({ id, after: "" }));
    for (let i = 0; i < PAGES && queue.length && Date.now() < stopAt; i++) {
      const { id, after } = queue.shift()!;
      const since = Math.max(now.getTime() - REACH_MS, Math.min(...live.filter((a) => a.mediaId === null || a.mediaId === id).map((a) => a.since?.getTime() ?? Infinity)));
      const page = await meta.comments(id, after).catch((e) => {
        if (e instanceof MetaError && e.kind === "permanent") return null; // for example, the post was deleted
        throw e;
      });
      if (!page) continue;
      const recent = page.comments.filter((c) => c.at.getTime() >= since);
      // A comment the owner replied to by hand has been dealt with.
      const open = recent.filter((c) => c.at.getTime() <= now.getTime() - SETTLE_MS && c.personId !== accountId && !c.hidden && !c.answered);
      const events = open.map((c) => ({ type: "comment" as const, key: `c:${c.id}`, at: c.at, personId: c.personId, username: c.username, commentId: c.id, mediaIds: [id], text: c.text }));
      if (await ingest(db, accountId, events, now, { late: true })) wake = true;
      const last = page.comments.at(-1);
      if (page.after && last && last.at.getTime() >= since) queue.push({ id, after: page.after });
      if (page.percent >= ENOUGH_USED) break;
    }
  } catch (e) {
    if (!(e instanceof MetaError)) throw e;
    if (e.kind === "limited") await next(e.retryMs).where(eq(settings.accountId, accountId));
    else console.error("sweep:", e.message); // the next one tries again
  }
  return wake;
}
