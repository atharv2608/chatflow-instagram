import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { countRuns, getDaily, getHealth, getTop, getTotals, isRunFilter, listRuns, rangeStart, resumeLane, retryRun, stateOf } from "../lib/insights";
import { explain } from "../lib/reasons";
import { automations, lanes, runs } from "../lib/schema";
import { addAutomation, HOUR, ME, setup } from "./helpers";

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { vi.unstubAllGlobals(); await t.close(); });
const DAY = 24 * HOUR;
const refuse = (subcode?: number) => () => ({ status: 400, code: 100, subcode }) as const;

test("totals, chart and list all match the stored runs", async () => {
  const a = await addAutomation(t.db, {}, { linkUrl: "https://example.com", linkLabel: "Open" });
  t.ig.follows.set("ana", true);
  for (const p of ["ana", "bob", "cat"]) await t.comment(p, "tools");
  await t.drain();
  for (const r of await t.runs()) if (r.personId !== "cat") await t.tap(r.personId, `run:${r.id}`);
  await t.drain();
  t.pass(HOUR);
  t.ig.fault = refuse(2534025);
  await t.comment("dan", "tools"); await t.drain();

  const stored = await t.runs();
  const states = Object.fromEntries(stored.map((r) => [r.personId, stateOf(r)]));
  expect(states).toEqual({ ana: "delivered", bob: "follow", cat: "sent", dan: "failed" });
  expect(await getTotals(t.db, { accountId: ME }, 7, t.clock.now)).toEqual({ started: 4, firstDm: 3, tapped: 2, followed: 1, unfollowed: 0, delivered: 1, clicked: 0, failed: 1, fromComments: 4, missed: 0, missedSent: 0, newFollowers: 0, withLink: 1 });
  expect(await getTop(t.db, ME, 7, t.clock.now)).toMatchObject([{ id: a.id, started: 4, delivered: 1 }]);
  const daily = await getDaily(t.db, { accountId: ME }, 7, t.clock.now);
  expect(daily).toHaveLength(7);
  expect(daily.at(-1)).toEqual({ day: "2027-01-10", started: 4, delivered: 1 });

  // Every run is in exactly one state, and the filter agrees with the label.
  let sum = 0;
  for (const state of ["clicked", "delivered", "failed", "follow", "sent", "waiting"] as const) {
    const { rows } = await listRuns(t.db, { accountId: ME }, t.clock.now, { filter: state });
    expect(rows.every((r) => r.state === state)).toBe(true);
    sum += rows.length;
  }
  expect(sum).toBe(4);
  expect(isRunFilter("toString")).toBe(false);
});

test("the list shows who followed, and who followed only after being asked", async () => {
  await addAutomation(t.db);
  t.ig.follows.set("already", true);
  for (const p of ["already", "convinced", "asked", "silent"]) await t.comment(p, "tools");
  await t.drain();
  const run = Object.fromEntries((await t.runs()).map((r) => [r.personId, `run:${r.id}`]));
  for (const p of ["already", "convinced", "asked"]) await t.tap(p, run[p]!);
  await t.drain();
  t.pass(60_000);
  t.ig.follows.set("convinced", true);
  await t.tap("convinced", run.convinced!); await t.drain();

  const people = async (filter?: "new_follower" | "following") => (await listRuns(t.db, { accountId: ME }, t.clock.now, { filter })).rows;
  expect(Object.fromEntries((await people()).map((r) => [r.personId, r.follow]))).toEqual({ already: "following", convinced: "new_follower", asked: "not_yet", silent: null });
  expect((await people("new_follower")).map((r) => r.personId)).toEqual(["convinced"]);
  expect((await people("following")).map((r) => r.personId)).toEqual(["already"]);
  expect((await getTotals(t.db, { accountId: ME }, 7, t.clock.now)).newFollowers).toBe(1);
  expect(await countRuns(t.db, { accountId: ME })).toEqual({ all: 4, new_follower: 1, following: 1, unfollowed: 0, missed: 0, delivered: 2, follow: 1, sent: 1, clicked: 0, failed: 0, waiting: 0 });
});

test("a day starts at midnight in India", async () => {
  await addAutomation(t.db);
  const midnight = new Date("2027-01-09T18:30:00Z");
  expect(rangeStart(1, t.clock.now)).toEqual(midnight);
  t.clock.now = new Date(midnight.getTime() - 1000); await t.comment("late", "tools");
  t.clock.now = midnight; await t.comment("early", "tools");
  const now = new Date("2027-01-10T18:29:59Z");
  expect((await getDaily(t.db, { accountId: ME }, 7, now)).slice(-2)).toEqual([{ day: "2027-01-09", started: 1, delivered: 0 }, { day: "2027-01-10", started: 1, delivered: 0 }]);
  // The first day of the range is whole, and the day before it is left out.
  const later = new Date(now.getTime() + 6 * DAY);
  expect((await getTotals(t.db, { accountId: ME }, 7, later)).started).toBe(1);
  expect((await getDaily(t.db, { accountId: ME }, 7, later)).reduce((n, d) => n + d.started, 0)).toBe(1);
});

test("a failed run can be retried once, and the DM goes out", async () => {
  await addAutomation(t.db);
  t.ig.fault = refuse();
  await t.comment("ana", "tools"); await t.drain();
  const [run] = await t.runs();
  expect((await listRuns(t.db, { accountId: ME }, t.clock.now, { filter: "failed" })).rows).toMatchObject([{ id: run!.id, canRetry: true }]);
  t.ig.fault = () => undefined;
  const results = await Promise.all([retryRun(t.db, run!.id, t.clock.now), retryRun(t.db, run!.id, t.clock.now)]);
  expect(results.filter((r) => r === null)).toHaveLength(1);
  await t.drain();
  expect(t.ig.sent).toHaveLength(1);
  expect((await t.runs())[0]).toMatchObject({ failedAt: null, failReason: null, firstDmAt: expect.any(Date) });
});

test("a retry is refused when it's too late, or the person started again", async () => {
  await addAutomation(t.db);
  t.ig.fault = refuse();
  await t.comment("ana", "tools"); await t.comment("bob", "tools"); await t.drain();
  const stored = await t.runs();
  const [ana, bob] = ["ana", "bob"].map((p) => stored.find((r) => r.personId === p));
  t.ig.fault = () => undefined;
  await t.comment("ana", "tools");
  expect(await retryRun(t.db, ana!.id, t.clock.now)).toMatch(/started again/);
  t.pass(7 * DAY);
  expect(await retryRun(t.db, bob!.id, t.clock.now)).toMatch(/too late/);
  expect((await listRuns(t.db, { accountId: ME }, t.clock.now, { filter: "failed" })).rows.map((r) => r.canRetry)).toEqual([false, false]);
  expect(await retryRun(t.db, "nope", t.clock.now)).toBeTruthy();
});

test("health shows what's waiting, and only our own stop can be lifted", async () => {
  await addAutomation(t.db);
  await t.comment("ana", "tools");
  await t.db.insert(lanes).values([
    { accountId: ME, name: "first", blockedUntil: new Date(t.clock.now.getTime() + DAY), reason: "10 failures in a row, last: permanent 100", failures: 10 },
    { accountId: ME, name: "answers", blockedUntil: new Date(t.clock.now.getTime() + DAY), reason: "limited 613" },
    { accountId: ME, name: "public", blockedUntil: new Date(t.clock.now.getTime() - DAY), reason: "limited 613" },
  ]);
  const health = await getHealth(t.db, ME, t.clock.now);
  expect(health).toMatchObject({ paused: false, live: 1, waiting: { answers: 0, first: 1, public: 0 } });
  expect(health.blocked.map((b) => [b.name, b.needsOwner]).sort()).toEqual([["answers", false], ["first", true]]);
  await resumeLane(t.db, ME, "first"); await resumeLane(t.db, ME, "answers");
  expect((await getHealth(t.db, ME, t.clock.now)).blocked.map((b) => b.name)).toEqual(["answers"]);
  await t.drain();
  expect(t.ig.sent).toHaveLength(1);
});

test("the list has pages", async () => {
  const a = await addAutomation(t.db);
  const [{ versionId }] = (await t.db.select().from(automations)) as [typeof a];
  await t.db.insert(runs).values(Array.from({ length: 51 }, (_, i) => ({ accountId: ME, id: `r${i}`, automationId: a.id, versionId: versionId!, source: "comment" as const, personId: `p${i}`, startedAt: t.clock.now })));
  const first = await listRuns(t.db, { accountId: ME }, t.clock.now, {});
  const second = await listRuns(t.db, { accountId: ME }, t.clock.now, { page: 2 });
  expect([first.rows.length, first.more, second.rows.length, second.more]).toEqual([50, true, 1, false]);
  expect(new Set([...first.rows, ...second.rows].map((r) => r.id)).size).toBe(51);
});

test("reasons are in plain English", () => {
  for (const r of ["comment too old", "Instagram never answered", "permanent 100/2534025", "permanent 551", "permanent 200/2534041", "permanent 100/2534037", "auth 190", "limited 613", "temporary 2", "10 failures in a row, last: permanent 100"])
    expect(explain(r)).not.toMatch(/permanent|\d{4,}|code/);
  expect(explain("permanent 100")).toContain("100");
});
