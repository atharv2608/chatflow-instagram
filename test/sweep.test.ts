import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { saveAutomation, setStatus } from "../lib/automations";
import { countRuns, getTotals, listRuns } from "../lib/insights";
import { deletePerson } from "../lib/privacy";
import { automations, lanes, media, settings } from "../lib/schema";
import { sweepComments } from "../lib/sweep";
import { addAutomation, HOUR, ME, OTHER, setup, VERSION } from "./helpers";

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { vi.unstubAllGlobals(); await t.close(); });
const DAY = 24 * HOUR;

const ago = (ms: number) => new Date(t.clock.now.getTime() - ms);
/** As Instagram lists it. */
const comment = (id: string, person: string, text: string, age = 0, extra: object = {}) =>
  ({ id, text, timestamp: ago(age).toISOString().replace(/\.\d+Z$/, "+0000"), hidden: false, from: { id: person, username: person }, ...extra });
const live = (since = 3 * DAY, a = {}, v = {}) => addAutomation(t.db, { liveSince: ago(since), ...a }, v);
const sweep = async () => { t.pass(5 * 60_000); t.ig.calls.length = 0; return sweepComments(t.deps); };
const people = async () => (await t.runs()).map((r) => r.personId).sort();
const input = { ...VERSION, name: "A", mediaId: "1", anyComment: false, keywords: ["tools"], excluded: [], dmKeyword: false, publicReplies: [], followMode: "off" as const, cover: false, coverText: "", firstLinks: [], links: [] };

test("a missed comment gets one DM and one public reply, however often it's found or notified", async () => {
  await live(DAY, {}, { publicReplies: ["Sent!"] });
  t.ig.comments.REEL = [comment("c9", "ana", "Tools please", HOUR), comment("c8", "bob", "nice", HOUR)];
  expect(await sweep()).toBe(true);
  await t.drain();
  expect(await sweep()).toBe(false);
  await t.comment("ana", "tools", { id: "c9" }); // the notification arrives after all
  await t.drain();
  expect(t.ig.sent.map((s) => s.to)).toEqual(["person-of-c9", "public:c9"]);
  expect(await t.runs()).toMatchObject([{ personId: "ana", username: "ana", commentId: "c9", startedAt: new Date(t.ig.comments.REEL.map((c: any) => c.timestamp)[0]) }]);
});

test("the stats show how many were missed, and how many of those got the DM", async () => {
  await live();
  await t.comment("told", "tools");
  t.ig.comments.REEL = [comment("a", "ana", "tools"), comment("b", "bob", "tools")];
  await sweep();
  const stats = async () => { const { started, missed, missedSent } = await getTotals(t.db, { accountId: ME }, 7, t.clock.now); return { started, missed, missedSent }; };
  expect(await stats()).toEqual({ started: 3, missed: 2, missedSent: 0 });
  t.ig.fault = () => (t.ig.sent.length === 2 ? { status: 400, code: 551 } : undefined);
  await t.drain();
  expect((await countRuns(t.db, { accountId: ME })).missed).toBe(2);
  expect((await listRuns(t.db, { accountId: ME }, t.clock.now, { filter: "missed" })).rows.map((r) => r.personId).sort()).toEqual(["ana", "bob"]);
  const all = await t.runs();
  expect((await stats()).missedSent).toBe(all.filter((r) => r.missed && r.firstDmAt).length);
});

test("a comment from the last 2 minutes isn't called missed yet", async () => {
  await live();
  t.ig.comments.REEL = [comment("a", "ana", "tools", -4 * 60_000)];
  expect(await sweep()).toBe(false); // 1 minute old
  expect(await sweep()).toBe(true);
});

test("a newer automation on the same post doesn't reach back to comments from before it", async () => {
  await live(3 * DAY);
  await live(HOUR, { keywords: ["code"] });
  t.ig.comments.REEL = [comment("a", "new", "code"), comment("b", "old", "code", DAY), comment("c", "ana", "tools", DAY)];
  await sweep();
  expect(await people()).toEqual(["ana", "new"]);
});

test("someone who was already notified about isn't messaged again", async () => {
  await live();
  await t.comment("ana", "tools", { id: "c1" });
  await t.drain();
  t.ig.comments.REEL = [comment("c2", "ana", "tools"), comment("c1", "ana", "tools", HOUR)];
  expect(await sweep()).toBe(false);
  expect(t.ig.sent).toHaveLength(1);
});

test("comments that must be left alone", async () => {
  await live();
  t.ig.comments.REEL = [
    comment("a", ME, "tools"), // our own
    comment("b", "hidden", "tools", 0, { hidden: true }),
    comment("c", "by-hand", "tools", 0, { replies: { data: [{ from: { id: ME }, id: "r" }] } }),
    comment("d", "fine", "tools", 0, { replies: { data: [{ from: { id: "someone" }, id: "r" }] } }),
    { id: "e", text: "tools", timestamp: "bad", from: { id: "x" } },
    { id: "f", text: "tools", timestamp: ago(0).toISOString() }, // Instagram doesn't say who
    comment("g", "before", "tools", 4 * DAY),
  ];
  await sweep();
  expect(await people()).toEqual(["fine"]);
});

test("nothing older than Instagram's 7 days", async () => {
  await live(30 * DAY);
  t.ig.comments.REEL = [comment("a", "new", "tools", 6 * DAY), comment("b", "old", "tools", 7 * DAY)];
  await sweep();
  expect(await people()).toEqual(["new"]);
});

test("going live, or a new keyword, never reaches back to old comments, but a new text keeps the place", async () => {
  await t.db.insert(media).values({ id: "1", accountId: ME, type: "REELS", caption: "", permalink: "", postedAt: ago(0), comments: 0, syncedAt: ago(0) });
  const since = async () => (await t.db.select().from(automations))[0]!.liveSince?.getTime();
  const save = async (change: object) => { t.pass(HOUR); expect(await saveAutomation(t.db, { id }, { ...input, ...change }, false, { now: t.clock.now })).toEqual({ id }); };
  const { id } = (await saveAutomation(t.db, { accountId: ME }, input, false, { now: t.clock.now })) as { id: string };
  expect(await since()).toBeUndefined();
  t.pass(HOUR); await setStatus(t.db, id, "live", t.clock.now);
  const first = t.clock.now.getTime();
  expect(await since()).toBe(first);
  await save({ firstText: "Hello" });
  expect(await since()).toBe(first);
  for (const change of [{ keywords: ["link"] }, { keywords: ["link"], excluded: ["no"] }, { keywords: [], anyComment: true }, { mediaId: null }]) {
    await save(change);
    expect(await since()).toBe(t.clock.now.getTime());
  }
  t.pass(HOUR); await setStatus(t.db, id, "paused", t.clock.now);
  t.pass(HOUR); await setStatus(t.db, id, "live", t.clock.now);
  expect(await since()).toBe(t.clock.now.getTime());
});

test("a deleted person isn't messaged again because of their old comment", async () => {
  await live();
  await t.comment("1111", "tools", { id: "c1" });
  await t.drain();
  t.ig.comments.REEL = [comment("c1", "1111", "tools")];
  t.pass(HOUR);
  expect(await deletePerson(t.db, "1111", t.clock.now)).toBe(1);
  expect(await sweep()).toBe(false);
  expect(await t.runs()).toHaveLength(1);
});

test("reads back only as far as needed, and takes turns between posts", async () => {
  await live(2 * DAY, { mediaId: "BUSY" });
  await live(2 * DAY, { mediaId: "QUIET", keywords: ["code"] });
  t.ig.comments.BUSY = Array.from({ length: 5000 }, (_, i) => comment(`b${i}`, `p${i}`, "nice", i * 1000));
  t.ig.comments.QUIET = [comment("q1", "ana", "code"), ...Array.from({ length: 200 }, (_, i) => comment(`q${i + 2}`, `q${i}`, "nice", 3 * DAY))];
  await sweep();
  expect(t.ig.calls.slice(0, 3).map((c) => c.path)).toEqual(["/BUSY/comments", "/QUIET/comments", "/BUSY/comments"]);
  expect(t.ig.calls).toHaveLength(20);
  expect(await people()).toEqual(["ana"]);
});

test("“Any post” looks at the newest posts, and a post that's gone doesn't stop the rest", async () => {
  await live(DAY, { mediaId: null });
  const post = (id: string, age: number) => ({ id, permalink: `https://www.instagram.com/p/${id}`, timestamp: ago(age).toISOString() });
  t.ig.posts = [post("P1", 0), post("P2", HOUR)];
  t.ig.comments.P2 = [comment("c1", "ana", "tools")];
  t.ig.fault = (path) => (path === "/P1/comments" ? { status: 400, code: 100 } : undefined);
  await sweep();
  expect(await people()).toEqual(["ana"]);
});

test("it waits its turn, and leaves Meta's limit for messages", async () => {
  await live();
  await live(DAY, { mediaId: "TWO", keywords: ["code"] });
  const calls = async () => { t.ig.calls.length = 0; await sweepComments(t.deps); return t.ig.calls.length; };
  const both = await Promise.all([sweepComments(t.deps), sweepComments(t.deps)]);
  expect(both).toEqual([false, false]);
  expect(t.ig.calls).toHaveLength(2); // one of them did it
  expect(await calls()).toBe(0);
  t.pass(5 * 60_000);
  t.ig.headers = { "x-app-usage": JSON.stringify({ call_count: 60 }) };
  expect(await calls()).toBe(1);
  t.ig.headers = {};
  t.pass(5 * 60_000);
  t.ig.fault = () => ({ status: 400, code: 4 }); // for an hour
  expect(await calls()).toBe(1);
  t.ig.fault = () => undefined;
  t.pass(30 * 60_000);
  expect(await calls()).toBe(0);
  t.pass(HOUR);
  await t.db.insert(lanes).values({ accountId: ME, name: "first", blockedUntil: new Date(t.clock.now.getTime() + 1000) });
  expect(await calls()).toBe(0);
  t.pass(2000);
  await t.db.update(settings).set({ paused: true });
  expect(await calls()).toBe(0);
  await t.db.update(settings).set({ paused: false });
  expect(await calls()).toBe(2);
});

test("an account only looks at its own automations", async () => {
  await live();
  const two = await setup(t, OTHER);
  t.ig.comments.REEL = [comment("c1", "ana", "tools")];
  expect(await sweepComments(two.deps)).toBe(false);
  expect(t.ig.calls).toEqual([]);
  await t.db.update(automations).set({ status: "paused" }).where(eq(automations.accountId, ME));
  expect(await sweep()).toBe(false);
  expect(t.ig.calls).toEqual([]);
});
