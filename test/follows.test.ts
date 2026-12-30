import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkFollows } from "../lib/follows";
import { countRuns, followOf, getTotals, listRuns } from "../lib/insights";
import { deletePerson } from "../lib/privacy";
import { lanes, runs, settings } from "../lib/schema";
import { addAutomation, HOUR, ME, OTHER, setup } from "./helpers";

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { vi.unstubAllGlobals(); await t.close(); });
const DAY = 24 * HOUR;

/** These people follow, tap and get the content. */
async function followers(...people: string[]) {
  await addAutomation(t.db);
  for (const p of people) { t.ig.follows.set(p, true); await t.comment(p, "tools"); }
  await t.drain();
  for (const r of await t.runs()) await t.tap(r.personId, `run:${r.id}`);
  await t.drain();
  t.ig.calls.length = 0;
}
const run = async (person: string) => (await t.runs()).find((r) => r.personId === person)!;
const label = async (person: string) => followOf(await run(person));
const check = async () => { t.ig.calls.length = 0; await checkFollows(t.deps); return t.ig.calls.length; };

test("a follower is checked after 1 hour, 1 day, 7 days and 30 days, then never again", async () => {
  await followers("ana");
  const start = (await run("ana")).followedAt!.getTime();
  const asked: number[] = [];
  for (const h of [0, 1, 2, 23, 24, 25, 167, 168, 169, 719, 720, 721, 2000]) {
    t.clock.now = new Date(start + h * HOUR);
    if (await check()) asked.push(h);
  }
  expect(asked).toEqual([1, 24, 7 * 24, 30 * 24]);
  expect((await run("ana")).followCheckAt).toBeNull();
  expect(t.ig.sent).toHaveLength(2); // the button and the content: checking sends nothing
});

test("someone who unfollows is shown, with the date it was first noticed, and shown again if they return", async () => {
  await followers("ana", "bob");
  t.ig.follows.set("ana", false);
  expect(await label("ana")).toBe("following"); // nobody has asked yet
  t.pass(HOUR); await check();
  const noticed = t.clock.now;
  expect([await label("ana"), await label("bob")]).toEqual(["unfollowed", "following"]);
  expect(await getTotals(t.db, { accountId: ME }, 7, t.clock.now)).toMatchObject({ followed: 2, unfollowed: 1, delivered: 2 });
  expect(await countRuns(t.db, { accountId: ME })).toMatchObject({ following: 1, new_follower: 0, unfollowed: 1 });
  expect((await listRuns(t.db, { accountId: ME }, t.clock.now, { filter: "unfollowed" })).rows.map((r) => r.personId)).toEqual(["ana"]);
  t.pass(DAY); await check();
  expect((await run("ana")).unfollowedAt).toEqual(noticed);
  t.ig.follows.set("ana", true);
  t.pass(7 * DAY); await check();
  expect(await label("ana")).toBe("following");
});

test("no answer about a person is never taken as unfollowing", async () => {
  await followers("ana", "bob");
  t.ig.follows.set("ana", "error"); // for example, they blocked the account
  t.pass(HOUR); await check();
  expect(await run("ana")).toMatchObject({ unfollowedAt: null, followUnknown: true });
  expect(await run("bob")).toMatchObject({ unfollowedAt: null, followUnknown: false });
  t.ig.fault = () => "timeout";
  t.pass(DAY); await check();
  expect(await run("bob")).toMatchObject({ unfollowedAt: null, followUnknown: false });
  t.ig.fault = () => undefined; t.ig.follows.set("bob", false);
  expect(await check()).toBe(0); // it waits an hour
  t.pass(HOUR); await check();
  expect(await label("bob")).toBe("unfollowed");
  // Without this limit, someone Instagram never answers for would be asked about for ever.
  t.ig.fault = () => "timeout";
  t.pass(40 * DAY); await check();
  expect((await t.runs()).map((r) => r.followCheckAt)).toEqual([null, null]);
});

test("checks stop before they use up what messages need", async () => {
  const people = Array.from({ length: 12 }, (_, i) => `p${i}`);
  await followers(...people);
  t.pass(HOUR);
  t.ig.headers = { "x-app-usage": JSON.stringify({ call_count: 60 }) };
  expect(await check()).toBe(5); // one batch
  t.ig.headers = {};
  expect(await check()).toBe(7); // the rest, next time
  t.pass(DAY);
  t.ig.fault = () => ({ status: 400, code: 4 });
  expect(await check()).toBe(5);
  t.ig.fault = () => undefined;
  expect(await check()).toBe(0); // everyone waits until the limit is over
  t.pass(HOUR + 1);
  await t.db.insert(lanes).values({ accountId: ME, name: "first", blockedUntil: new Date(t.clock.now.getTime() + 1000), reason: "limited 4" });
  expect(await check()).toBe(0);
  t.pass(2000);
  await t.db.update(settings).set({ pauseReason: "auth 190" });
  expect(await check()).toBe(0);
  await t.db.update(settings).set({ pauseReason: null });
  expect(await check()).toBe(12);
});

test("a deleted person is never checked, even if they were being checked at that moment", async () => {
  await followers("1111", "2222");
  await deletePerson(t.db, "1111", t.clock.now);
  t.pass(HOUR);
  const respond = globalThis.fetch;
  vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { await deletePerson(t.db, "2222", t.clock.now); t.ig.follows.set("2222", false); return respond(...a); });
  expect(await check()).toBe(1);
  for (const r of await t.runs()) expect(r).toMatchObject({ followCheckAt: null, unfollowedAt: null, username: null });
  t.pass(DAY);
  expect(await check()).toBe(0);
});

test("one account's followers are only checked with that account", async () => {
  await followers("ana");
  await t.db.insert(settings).values({ accountId: OTHER, paused: false }).onConflictDoNothing();
  t.pass(HOUR); t.ig.calls.length = 0;
  await checkFollows({ ...t.deps, accountId: OTHER });
  expect(t.ig.calls).toEqual([]);
  expect(await t.db.select().from(runs)).toHaveLength(1);
});
