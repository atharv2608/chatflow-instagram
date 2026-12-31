import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, min, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { nextCheck } from "./follows";
import type { Db } from "./ingest";
import { button, card, hashBody, linkButtons, type Meta, MetaError, safeError } from "./meta";
import { goneId } from "./privacy";
import { automationVersions, lanes, messages, runs, settings } from "./schema";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Meta allows each account 750 private replies an hour. Every attempt is counted, even failed ones. */
export const FIRST_PER_HOUR = 700;
const RETRY_MS = [30 * SECOND, 2 * MINUTE, 10 * MINUTE, 30 * MINUTE, HOUR];
const STALE_MS = 90 * SECOND; // longer than any single step can take, so the worker that held it is gone
const LINGER_MS = 15 * SECOND; // stay up this long for work that's nearly due
const ANSWER_GAP_MS = 10 * SECOND;
const RESENDS_A_DAY = 3;
const PROMPTS_IN_A_ROW = 3;
const FAILURES_TO_STOP = 10;
const ASKED_ENOUGH = "asked three times";

export type Lane = "answers" | "first" | "public";
const LANES: Record<Lane, { steps: Message["step"][]; batch: number; gapMs: number }> = {
  answers: { steps: ["answer", "follow_ask"], batch: 10, gapMs: 0 },
  first: { steps: ["first_dm"], batch: 5, gapMs: SECOND },
  public: { steps: ["public_reply"], batch: 5, gapMs: SECOND },
};
const laneNames = Object.keys(LANES) as Lane[];
const laneOf = (step: Message["step"]) => laneNames.find((l) => LANES[l].steps.includes(step))!;

export type Message = typeof messages.$inferSelect;
export type Deps = {
  db: Db;
  accountId: string;
  meta: Meta; // must be the same account's
  appUrl: string;
  tokenVersion: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<unknown>;
};

const inLane = (accountId: string, name: Lane) => and(eq(lanes.accountId, accountId), eq(lanes.name, name));

const later = (from: Date, ms: number) => new Date(from.getTime() + ms);

/** When this lane next has something to do: a time in ms, or Infinity. */
async function nextDue(db: Db, accountId: string, lane: Lane, now: Date): Promise<{ at: number; room: number }> {
  const { steps, batch } = LANES[lane];
  const [gate] = await db
    .select({ paused: settings.paused, blockedUntil: lanes.blockedUntil })
    .from(settings)
    .leftJoin(lanes, inLane(accountId, lane))
    .where(eq(settings.accountId, accountId));
  if (!gate || gate.paused) return { at: Infinity, room: 0 };

  const mine = and(eq(messages.accountId, accountId), inArray(messages.step, steps));
  const [[queued], [held]] = [
    await db.select({ at: min(messages.dueAt) }).from(messages).where(and(mine, eq(messages.status, "queued"))),
    await db.select({ at: min(messages.startedAt) }).from(messages).where(and(mine, inArray(messages.status, ["claimed", "sending"]))),
  ];
  let at = Math.min(queued?.at?.getTime() ?? Infinity, held?.at ? held.at.getTime() + STALE_MS : Infinity);
  if (at === Infinity) return { at, room: 0 };
  if (gate.blockedUntil) at = Math.max(at, gate.blockedUntil.getTime());

  let room = batch;
  if (lane === "first") {
    const [used] = await db
      .select({ n: count(), oldest: min(messages.startedAt) })
      .from(messages)
      .where(and(mine, gt(messages.startedAt, later(now, -HOUR))));
    room = Math.min(batch, FIRST_PER_HOUR - (used?.n ?? 0));
    if (room <= 0) at = Math.max(at, used!.oldest!.getTime() + HOUR + 1);
  }
  return { at, room };
}

/** Reserves the next messages in a lane. Postgres makes sure no two workers get the same one. */
async function claim(db: Db, accountId: string, lane: Lane, now: Date): Promise<{ rows: Message[]; next: number }> {
  const { steps } = LANES[lane];
  const mine = and(eq(messages.accountId, accountId), inArray(messages.step, steps));
  return db.transaction(async (tx) => {
    // One claimer at a time per account and lane, so that two workers can't both use the last of the hourly limit.
    await tx.execute(sql`select pg_advisory_xact_lock(${7000 + laneNames.indexOf(lane)}, hashtext(${accountId}))`);
    const { at, room } = await nextDue(tx, accountId, lane, now);
    if (at > now.getTime()) return { rows: [], next: at };

    // Left behind by a worker that died. "claimed" was never sent. "sending" might have been.
    const stale = and(mine, lt(messages.startedAt, later(now, -STALE_MS)));
    await tx.update(messages).set({ status: "queued", startedAt: null }).where(and(stale, eq(messages.status, "claimed")));
    for (const row of await tx.select().from(messages).where(and(stale, eq(messages.status, "sending"))))
      await settleUnknown(tx, row, "worker stopped", now);

    // One answer at a time per person and run, 10 seconds apart.
    const other = alias(messages, "other");
    const busy = tx
      .select({ id: other.id })
      .from(other)
      .where(
        and(
          eq(other.runId, messages.runId),
          eq(other.step, "answer"),
          or(inArray(other.status, ["claimed", "sending"]), and(
            // Staying quiet counts too, because it took a call to check whether they follow.
            or(eq(other.status, "sent"), and(eq(other.status, "skipped"), eq(other.reason, ASKED_ENOUGH))),
            gt(other.finishedAt, later(now, -ANSWER_GAP_MS)),
          )),
        ),
      );
    const picked = await tx
      .select({ id: messages.id, runId: messages.runId, step: messages.step })
      .from(messages)
      .where(and(mine, eq(messages.status, "queued"), lte(messages.dueAt, now), lane === "answers" ? or(eq(messages.step, "follow_ask"), notExists(busy)) : undefined))
      .orderBy(...(lane === "first" ? [desc(messages.eventAt), desc(messages.id)] : [asc(messages.dueAt), asc(messages.id)]))
      .limit(room)
      .for("update", { skipLocked: true });

    // Several taps by one person get one answer: the latest.
    const latest = new Map(picked.map((p) => [`${p.runId} ${p.step}`, p.id]));
    const merged = lane === "answers" ? picked.filter((p) => latest.get(`${p.runId} ${p.step}`) !== p.id).map((p) => p.id) : [];
    if (merged.length) await tx.update(messages).set({ status: "skipped", reason: "merged", finishedAt: now }).where(inArray(messages.id, merged));
    const ids = picked.map((p) => p.id).filter((id) => !merged.includes(id));
    if (!ids.length) return { rows: [], next: at };
    const rows = await tx.update(messages).set({ status: "claimed", startedAt: now }).where(inArray(messages.id, ids)).returning();
    return { rows: rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)), next: 0 };
  });
}

const OPEN = ["claimed", "sending"] as const;

/** Ends a message without calling Meta, so it doesn't count towards the hourly limit. */
async function skip(db: Db, row: Message, reason: string, now: Date) {
  await db
    .update(messages)
    .set({ status: "skipped", reason, startedAt: null, finishedAt: now })
    .where(and(eq(messages.id, row.id), eq(messages.status, "claimed")));
  return false;
}

// What to send instead when Instagram won't take a message.
const SIMPLER: Partial<Record<NonNullable<Message["kind"]>, Message["kind"]>> = { card: "button", button: "text" };
// Fetching the picture may be what went wrong, so a card gets one chance.
const again = (kind: Message["kind"]) => (kind === "card" ? "button" : kind);

const retry = (db: Db, row: Message, dueAt: Date, { kind = row.kind, tries = row.tries } = {}) =>
  db
    .insert(messages)
    .values({ accountId: row.accountId, runId: row.runId, trigger: row.trigger, step: row.step, attempt: row.attempt + 1, tries, kind, eventAt: row.eventAt, dueAt })
    .onConflictDoNothing();

/** Always taken before changing a message, in the same order as ingest(), so the two can't deadlock. */
const lockRun = (tx: Db, runId: string) => tx.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)).for("update");

const failRun = (tx: Db, row: Message, failReason: string, now: Date) =>
  tx
    .update(runs)
    .set({ failedAt: now, failReason })
    .where(and(eq(runs.id, row.runId), isNull(runs.failedAt), isNull(runs.deliveredAt), row.step === "first_dm" ? isNull(runs.firstDmAt) : undefined));

async function settleUnknown(db: Db, row: Message, reason: string, now: Date) {
  await lockRun(db, row.runId);
  const changed = await db
    .update(messages)
    .set({ status: "unknown", reason, finishedAt: now })
    .where(and(eq(messages.id, row.id), eq(messages.status, "sending")))
    .returning({ id: messages.id });
  // Meta accepts one private reply per comment, so trying the first DM again can't send it twice.
  // Nothing else is resent: the person's next tap does that.
  if (!changed.length || row.step !== "first_dm") return;
  const delay = RETRY_MS[row.tries];
  if (delay) await retry(db, row, later(now, delay), { tries: row.tries + 1, kind: again(row.kind) });
  else await failRun(db, row, "Instagram never answered", now); // their next comment starts again
}

/** Records a delivered message and whatever follows from it. Safe to call twice. */
export async function confirm(db: Db, id: number, sent: { metaId: string | null; recipientId: string | null }, now: Date) {
  await db.transaction(async (tx) => {
    const [target] = await tx.select({ runId: messages.runId }).from(messages).where(eq(messages.id, id));
    if (!target) return;
    await lockRun(tx, target.runId);
    const [row] = await tx
      .update(messages)
      .set({ status: "sent", metaId: sent.metaId, finishedAt: now, reason: null })
      .where(and(eq(messages.id, id), inArray(messages.status, ["sending", "unknown"])))
      .returning();
    if (!row) return;
    // If a retry was queued because this one's result was unknown, it isn't needed any more.
    await tx
      .update(messages)
      .set({ status: "skipped", reason: "confirmed", finishedAt: now })
      .where(and(eq(messages.trigger, row.trigger), eq(messages.step, row.step), eq(messages.status, "queued")));

    const [found] = await tx
      .select({ run: runs, version: automationVersions, forceAsk: settings.forceAsk })
      .from(runs)
      .innerJoin(automationVersions, eq(automationVersions.id, runs.versionId))
      .innerJoin(settings, eq(settings.accountId, runs.accountId))
      .where(eq(runs.id, row.runId));
    if (!found) return;
    const { run, version, forceAsk } = found;
    const next = { accountId: run.accountId, runId: run.id, trigger: row.trigger, eventAt: row.eventAt, dueAt: now };

    if (row.step === "first_dm") {
      await tx.update(runs).set({ firstDmAt: run.firstDmAt ?? now, recipientId: run.recipientId ?? sent.recipientId }).where(eq(runs.id, run.id));
      await tx.update(lanes).set({ failures: 0 }).where(and(inLane(run.accountId, "first"), gt(lanes.failures, 0)));
      if (version.publicReplies.length) await tx.insert(messages).values({ ...next, step: "public_reply" }).onConflictDoNothing();
    }
    if (row.kind === "prompt") await tx.update(runs).set({ promptedAt: now }).where(eq(runs.id, run.id));
    if (row.kind === "content" && !run.deliveredAt) {
      await tx.update(runs).set({ deliveredAt: now }).where(eq(runs.id, run.id));
      if (modeOf(version.followMode, forceAsk) === "ask") await tx.insert(messages).values({ ...next, step: "follow_ask" }).onConflictDoNothing();
    }
  });
}

/** A message's link buttons, in order. */
export const linksOf = (v: Pick<typeof automationVersions.$inferSelect, "linkUrl" | "linkLabel" | "moreLinks">) =>
  v.linkUrl ? [{ url: v.linkUrl, label: v.linkLabel ?? "Open" }, ...v.moreLinks] : [];

const modeOf = (mode: "require" | "ask" | "off", forceAsk: boolean) => (forceAsk && mode === "require" ? "ask" : mode);

// Refusals that sending a simpler message wouldn't fix.
const NOT_THE_BUTTON = /^(10|551|200)(\/|$)|\/(2534022|2534025|2534037|2534041)$/;

/** Returns true if the rest of this lane's batch must stop. */
async function onFailure(db: Db, row: Message, error: MetaError, now: Date): Promise<boolean> {
  if (error.kind === "unknown") {
    await db.transaction((tx) => settleUnknown(tx, row, error.code, now));
    return false;
  }
  return db.transaction(async (tx) => {
    await lockRun(tx, row.runId);
    const changed = await tx
      .update(messages)
      .set({ status: "failed", reason: error.message, finishedAt: now })
      .where(and(eq(messages.id, row.id), inArray(messages.status, [...OPEN])))
      .returning({ id: messages.id });
    if (!changed.length) return false; // Meta's copy already confirmed it

    const lane = laneOf(row.step);
    if (error.kind === "limited") {
      const until = later(now, error.retryMs);
      await blockLane(tx, row.accountId, lane, until, error.message);
      await retry(tx, row, until);
      return true;
    }
    if (error.kind === "auth" || error.kind === "blocked") {
      await tx.update(settings).set({ paused: true, pauseReason: error.message }).where(eq(settings.accountId, row.accountId));
      await retry(tx, row, now);
      return true;
    }
    const delay = RETRY_MS[row.tries];
    if (error.kind === "temporary" && delay) {
      await retry(tx, row, later(now, delay), { tries: row.tries + 1, kind: again(row.kind) });
      return false;
    }
    const simpler = row.kind && SIMPLER[row.kind];
    if (error.kind === "permanent" && simpler && !NOT_THE_BUTTON.test(error.code)) {
      await retry(tx, row, now, { kind: simpler });
      return false;
    }
    if (row.step !== "first_dm" && row.step !== "answer") return false; // extras don't fail the run

    if (row.step === "first_dm" && error.code.endsWith("/2534025")) {
      // "This comment can't get a private reply". After an attempt with no answer, that means the attempt arrived.
      const [arrived] = await tx
        .select({ at: messages.startedAt })
        .from(messages)
        .where(and(eq(messages.trigger, row.trigger), eq(messages.step, row.step), eq(messages.status, "unknown")))
        .orderBy(messages.id)
        .limit(1);
      if (arrived) {
        await tx.update(runs).set({ firstDmAt: arrived.at }).where(and(eq(runs.id, row.runId), isNull(runs.firstDmAt)));
        return false;
      }
    }
    await failRun(tx, row, error.message, now);
    // Errors about one person or comment say nothing about the account. Counting them would let one person stop everyone.
    if (row.step === "answer" || /^551|\/2534025$/.test(error.code)) return false;

    const [l] = await tx
      .insert(lanes)
      .values({ accountId: row.accountId, name: lane, failures: 1 })
      .onConflictDoUpdate({ target: [lanes.accountId, lanes.name], set: { failures: sql`${lanes.failures} + 1` } })
      .returning({ failures: lanes.failures });
    if (l!.failures < FAILURES_TO_STOP) return false;
    await blockLane(tx, row.accountId, lane, later(now, 3650 * DAY), `${l!.failures} failures in a row, last: ${error.message}`); // until the owner resumes it
    return true;
  });
}

/** Only ever makes a block longer: a short one must not replace the time Meta stated. */
const blockLane = (db: Db, accountId: string, name: Lane, blockedUntil: Date, reason: string) =>
  db.insert(lanes).values({ accountId, name, blockedUntil, reason }).onConflictDoUpdate({
    target: [lanes.accountId, lanes.name],
    set: { blockedUntil, reason },
    setWhere: or(isNull(lanes.blockedUntil), lt(lanes.blockedUntil, blockedUntil)),
  });

/** Handles one reserved message. Returns true if the rest of the batch must stop. */
async function handle(d: Deps, row: Message): Promise<boolean> {
  const { db, meta } = d;
  const clock = d.now ?? (() => new Date());
  const now = clock();
  const [found] = await db
    .select({ run: runs, version: automationVersions, forceAsk: settings.forceAsk })
    .from(runs)
    .innerJoin(automationVersions, eq(automationVersions.id, runs.versionId))
    .innerJoin(settings, eq(settings.accountId, runs.accountId))
    .where(eq(runs.id, row.runId));
  if (!found) return false;
  const { run, version } = found;
  const mode = modeOf(version.followMode, found.forceAsk);
  const person = { id: run.recipientId ?? run.personId };

  const deliver = async (kind: NonNullable<Message["kind"]>, text: string, send: () => ReturnType<Meta["send"]>) => {
    const [ready] = await db
      .update(messages)
      .set({ status: "sending", kind, bodyHash: hashBody(text), startedAt: clock() })
      .where(and(eq(messages.id, row.id), eq(messages.status, "claimed")))
      .returning();
    if (!ready) return false;
    let sent: Awaited<ReturnType<Meta["send"]>>;
    try {
      sent = await send();
    } catch (e) {
      if (!(e instanceof MetaError)) throw e;
      return onFailure(db, ready, e, clock());
    }
    // It has been sent, so try hard to record that.
    await confirm(db, row.id, sent, clock()).catch(() => confirm(db, row.id, sent, clock()));
    if (sent.percent < 80) return false;
    await blockLane(db, row.accountId, laneOf(row.step), later(clock(), 5 * MINUTE), `${sent.percent}% of Meta's limit used`);
    return true;
  };

  const age = now.getTime() - row.eventAt.getTime();

  if (row.step === "first_dm") {
    if (run.tappedAt || run.deliveredAt || run.firstDmAt) return skip(db, row, "already answered", now);
    if (age > 7 * DAY - HOUR) {
      await skip(db, row, "comment too old", now);
      await db.update(runs).set({ failedAt: now, failReason: "comment too old" }).where(eq(runs.id, run.id));
      return false;
    }
    const to = { comment_id: run.commentId! };
    // Without the picture, the card's two lines become one message.
    const whole = version.cover && version.coverText ? `${version.firstText}\n${version.coverText}` : version.firstText;
    if (row.kind === "text") {
      const text = `${whole}\n\nReply YES and I'll send it.`;
      return deliver("text", text, () => meta.send(to, { text }));
    }
    // These go to the address itself: a counted link only works once the content has been sent, and would mix up the click numbers.
    const links = version.firstLinks.map((l) => ({ title: l.label, url: l.url }));
    const picture = version.cover && row.kind !== "button" ? await meta.coverFor(run.commentId!).catch(() => null) : null;
    if (picture) {
      const [title, line] = [version.firstText, version.coverText].map((s) => s.replace(/\s+/g, " ")) as [string, string];
      return deliver("card", title, () => meta.send(to, card(picture, title, line, version.buttonLabel, run.id, links)));
    }
    return deliver("button", whole, () => meta.send(to, button(whole, version.buttonLabel, run.id, links)));
  }

  if (row.step === "public_reply") {
    const text = version.publicReplies[Math.floor(Math.random() * version.publicReplies.length)];
    if (!text || !run.commentId || age > 7 * DAY) return skip(db, row, "not needed", now);
    return deliver("public", text, () => meta.publicReply(run.commentId!, text));
  }

  if (age > DAY - 5 * MINUTE) return skip(db, row, "24-hour window closed", now);

  if (row.step === "answer") {
    // A retry isn't needed if a later tap has been answered since.
    const [newer] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.runId, run.id), eq(messages.step, "answer"), eq(messages.status, "sent"), gt(messages.eventAt, row.eventAt)))
      .limit(1);
    if (newer) return skip(db, row, "answered since", now);
  }

  // The second condition is for someone deleted while we were asking.
  const nameRun = async (username?: string) => {
    if (username && !run.username) await db.update(runs).set({ username }).where(and(eq(runs.id, run.id), ne(runs.personId, goneId(run.id))));
  };

  /** Asks twice before giving up. Throws only if Meta told us to stop. */
  const follows = async () => {
    for (let i = 0; i < 2; i++) {
      try {
        const answer = await meta.person(person.id);
        // A DM doesn't come with a name, and without one a request to delete someone's data can't be matched to them.
        await nameRun(answer.username);
        if (answer.follows !== undefined) return answer.follows;
      } catch (e) {
        if (!(e instanceof MetaError)) throw e;
        if (e.kind === "limited" || e.kind === "auth" || e.kind === "blocked") throw e;
      }
      if (i === 0) await (d.sleep ?? defaultSleep)(2 * SECOND);
    }
    return undefined;
  };

  let following: boolean | undefined;
  if (row.step === "follow_ask" || (mode === "require" && !run.followedAt && !run.deliveredAt)) {
    try {
      following = await follows();
    } catch (e) {
      if (!(e instanceof MetaError)) throw e;
      return onFailure(db, row, e, clock());
    }
    if (following && !run.followedAt) await db.update(runs).set({ followedAt: now, followCheckAt: nextCheck(now, now) }).where(eq(runs.id, run.id));
  } else if (!run.username) {
    await meta.person(person.id).then((p) => nameRun(p.username)).catch(() => {}); // only the name is missing, so carry on
  }

  if (row.step === "follow_ask") {
    if (following !== false) return skip(db, row, "follows or unknown", now);
    return deliver("ask", version.followText, () => meta.send(person, { text: version.followText }));
  }

  if (following === false) {
    // After three "not following" answers in a row, stay quiet for an hour. Someone who has followed still gets through.
    const asked = run.promptedAt && now.getTime() - run.promptedAt.getTime() < HOUR ? run.notFollowing : 0;
    if (asked >= PROMPTS_IN_A_ROW) return skip(db, row, ASKED_ENOUGH, now);
    await db.update(runs).set({ notFollowing: asked + 1 }).where(eq(runs.id, run.id));
    return deliver("prompt", version.followText, () => meta.send(person, button(version.followText, version.followLabel, run.id)));
  }

  if (run.deliveredAt) {
    const [today] = await db
      .select({ n: count() })
      .from(messages)
      .where(and(eq(messages.runId, run.id), eq(messages.kind, "content"), eq(messages.status, "sent"), gt(messages.finishedAt, later(now, -DAY))));
    if (today!.n > RESENDS_A_DAY) return skip(db, row, "sent enough today", now);
  }
  const { contentText: text } = version;
  const links = linksOf(version).map((l, i) => ({ title: l.label, url: `${d.appUrl}/l/${run.id}${i ? `?n=${i}` : ""}` }));
  return deliver("content", text, () =>
    meta.send(person, links.length ? linkButtons(text, links) : { text }),
  );
}

const defaultSleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Does one batch of a lane. Returns when that lane next has work, in ms: 0 for now, Infinity for nothing. */
export async function tick(d: Deps, lane: Lane): Promise<number> {
  const clock = d.now ?? (() => new Date());
  const { rows, next } = await claim(d.db, d.accountId, lane, clock());
  let stop = false;
  await Promise.all(
    rows.map(async (row, i) => {
      if (i && LANES[lane].gapMs) await (d.sleep ?? defaultSleep)(i * LANES[lane].gapMs);
      if (stop) {
        await d.db.update(messages).set({ status: "queued", startedAt: null }).where(and(eq(messages.id, row.id), eq(messages.status, "claimed")));
        return;
      }
      try {
        if (await handle(d, row)) stop = true;
      } catch (e) {
        // The row stays reserved and is picked up again after STALE_MS.
        console.error("worker: message", row.id, safeError(e));
      }
    }),
  );
  return rows.length ? 0 : next;
}

/** Sends one account's messages until there's nothing left to do soon. Returns the ms until more work is due, or null. */
export async function work(d: Deps, budgetMs = 200 * SECOND): Promise<number | null> {
  const clock = d.now ?? (() => new Date());
  const lease = () => later(clock(), STALE_MS);
  const account = eq(settings.accountId, d.accountId);
  await d.db.insert(settings).values({ accountId: d.accountId }).onConflictDoNothing(); // a new account starts paused
  // Only one worker at a time per account, and never one with an older Instagram token than the database has seen.
  const [mine] = await d.db
    .update(settings)
    .set({ workerUntil: lease(), tokenVersion: d.tokenVersion })
    .where(and(account, or(isNull(settings.workerUntil), lt(settings.workerUntil, clock())), lte(settings.tokenVersion, d.tokenVersion)))
    .returning({ id: settings.accountId });
  if (!mine) return null;

  const stopAt = clock().getTime() + budgetMs;
  const next: Record<Lane, number> = { answers: 0, first: 0, public: 0 };
  let renewedAt = clock().getTime();
  let done = false;
  try {
    await Promise.all(
      laneNames.map(async (lane) => {
        // Every lane keeps checking until all are done, so a tap never waits behind a long line of first DMs.
        while (!done && clock().getTime() < stopAt) {
          next[lane] = 0; // busy, so the other lanes stay up
          next[lane] = await tick(d, lane);
          const now = clock().getTime();
          if (Math.min(...Object.values(next)) > now + LINGER_MS) done = true; // all lanes stop together
          if (done) return;
          if (now - renewedAt > 20 * SECOND) {
            renewedAt = now;
            await d.db.update(settings).set({ workerUntil: lease() }).where(account);
          }
          if (next[lane] > 0) await (d.sleep ?? defaultSleep)(SECOND);
        }
      }),
    );
  } finally {
    await d.db.update(settings).set({ workerUntil: null }).where(account);
  }
  // Look once more, after giving up the lease. See the end of ingest().
  const due = await Promise.all(laneNames.map(async (lane) => (await nextDue(d.db, d.accountId, lane, clock())).at));
  const soonest = Math.min(...due);
  return soonest === Infinity ? null : Math.max(0, soonest - clock().getTime());
}
