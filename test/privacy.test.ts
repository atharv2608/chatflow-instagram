import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getTotals } from "../lib/insights";
import { safeLog } from "../lib/meta";
import { cleanUp, deletePerson, exportAll } from "../lib/privacy";
import { messages, rateLimit, runs, session, user } from "../lib/schema";
import { addAutomation, HOUR, ME, setup } from "./helpers";

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { vi.unstubAllGlobals(); await t.close(); });
const DAY = 24 * HOUR;
const everything = async () => JSON.stringify([await t.runs(), await t.messages()]);

/** ana finished, bob is waiting to tap. */
async function twoPeople() {
  await addAutomation(t.db, {}, { followMode: "off", publicReplies: ["Sent"] });
  await t.comment("1111", "tools", { id: "comment-a", username: "Ana.Codes" });
  await t.comment("2222", "tools", { id: "comment-b", username: "bob" });
  await t.drain();
  const ana = (await t.runs()).find((r) => r.personId === "1111")!;
  await t.tap("1111", `run:${ana.id}`, "mid-of-tap"); await t.drain();
  return ana;
}

test("deleting a person leaves no trace of them, and the totals stay", async () => {
  await twoPeople();
  const before = await getTotals(t.db, { accountId: ME }, 7, t.clock.now);
  expect(await deletePerson(t.db, " @ana.codes ")).toBe(1);
  const left = await everything();
  for (const trace of ["1111", "ana", "Ana", "comment-a", "mid-of-tap"]) expect(left).not.toContain(trace);
  const [ana] = (await t.runs()).filter((r) => r.personId.startsWith("gone:"));
  expect((await t.messages()).filter((m) => m.runId === ana!.id).every((m) => m.metaId === null && m.bodyHash === null)).toBe(true);
  expect(left).toContain("2222"); // nobody else is touched
  expect(await getTotals(t.db, { accountId: ME }, 7, t.clock.now)).toEqual(before);
  expect(await deletePerson(t.db, "ana.codes")).toBe(0);
  expect(await deletePerson(t.db, "%")).toBe(0);
  expect(await deletePerson(t.db, "2222")).toBe(1);
});

test("nothing more is sent to someone who was deleted while waiting", async () => {
  await addAutomation(t.db);
  await t.comment("1111", "tools", { username: "ana" });
  await deletePerson(t.db, "ana"); await t.drain();
  expect(t.ig.calls).toEqual([]);
});

test("everyone gets a name, whatever the follow setting", async () => {
  await addAutomation(t.db, { dmKeyword: true }, { followMode: "off" });
  t.ig.username = "only.dms";
  await t.dm("3333", "tools"); await t.drain();
  const [run] = await t.runs();
  expect([run!.username, t.ig.sent.length]).toEqual(["only.dms", 1]);
  await deletePerson(t.db, "only.dms", t.clock.now);
  t.pass(HOUR);
  await t.tap("3333", `run:${run!.id}`); await t.drain(); // an old button makes them known again
  expect(await deletePerson(t.db, "only.dms", t.clock.now)).toBe(1);
  expect(await everything()).not.toMatch(/3333|only\.dms/);
});

test("a name isn't written back if the person is deleted during the check", async () => {
  await addAutomation(t.db, { dmKeyword: true });
  t.ig.username = "only.dms";
  const person = t.deps.meta.person;
  t.deps.meta = { ...t.deps.meta, person: async (id) => { const p = await person(id); await deletePerson(t.db, "3333", t.clock.now); return p; } };
  await t.dm("3333", "tools"); await t.drain();
  expect(await everything()).not.toMatch(/3333|only\.dms/);
  expect(t.ig.sent).toEqual([]);
});

test("tapping without following can't use up Meta's limit", async () => {
  await addAutomation(t.db);
  await t.comment("1111", "tools"); await t.drain();
  const [run] = await t.runs();
  for (let i = 0; i < 100; i++) { await t.tap("1111", `run:${run!.id}`); await t.drain(); t.pass(1000); }
  expect(t.ig.calls.filter((c) => c.path === "/1111").length).toBeLessThanOrEqual(11);
});

test("database errors are logged without their values", async () => {
  const error = await t.db.select().from(runs).where(eq(runs.startedAt, sql`${"ana.codes"}::timestamptz`)).then(() => null, (e: unknown) => e);
  expect(String(error)).toContain("ana.codes"); // what would be logged otherwise
  for (const logged of [error, new Error("outer", { cause: error }), `Oops ${error}`]) expect(String(safeLog([logged]))).not.toContain("ana.codes");
  const plain = new Error("something else");
  expect(safeLog(["hi", 5, plain, null])).toEqual(["hi", 5, plain, null]);
});

test("a person can't be deleted halfway through a send", async () => {
  await addAutomation(t.db);
  await t.comment("1111", "tools", { username: "ana" });
  await t.db.update(messages).set({ status: "sending", startedAt: t.clock.now });
  expect(await deletePerson(t.db, "ana", t.clock.now)).toBe("busy");
  expect((await t.runs())[0]).toMatchObject({ personId: "1111", username: "ana" });
  t.pass(2 * 60_000); // that worker is gone
  expect(await deletePerson(t.db, "ana", t.clock.now)).toBe(1);
  await t.drain();
  expect(t.ig.calls).toEqual([]);
});

test("people are forgotten 90 days after their last activity, and old buttons still work", async () => {
  const ana = await twoPeople();
  const start = t.clock.now.getTime();
  t.clock.now = new Date(start + 30 * DAY);
  await t.tap("1111", `run:${ana.id}`); await t.drain(); // ana comes back after 30 days
  await cleanUp(t.db, new Date(start + 89 * DAY));
  expect(await everything()).toContain("2222");
  await cleanUp(t.db, new Date(start + 91 * DAY));
  expect(await everything()).not.toContain("2222");
  expect(await everything()).toContain("1111");
  await cleanUp(t.db, new Date(start + 121 * DAY));
  expect(await everything()).not.toContain("1111");

  t.clock.now = new Date(start + 200 * DAY);
  const sent = t.ig.sent.length;
  await t.tap("1111", `run:${ana.id}`); await t.drain();
  expect(t.ig.sent.slice(sent).map((m) => m.to)).toEqual(["1111"]);
});

test("an old button joins the person's newer run instead of breaking", async () => {
  const ana = await twoPeople();
  await deletePerson(t.db, "ana.codes");
  await t.comment("1111", "tools", { username: "ana.codes" }); await t.drain();
  await t.tap("1111", `run:${ana.id}`); await t.drain();
  const theirs = (await t.runs()).filter((r) => r.personId === "1111");
  expect(theirs).toHaveLength(1);
  expect(theirs[0]!.deliveredAt).toBeTruthy();
});

test("someone who only sends a DM gets a name from the follow check", async () => {
  await addAutomation(t.db, { dmKeyword: true });
  t.ig.username = "only.dms";
  await t.dm("3333", "tools"); await t.drain();
  expect((await t.runs())[0]!.username).toBe("only.dms");
});

test("old sign-in records go, current ones stay", async () => {
  const now = t.clock.now;
  await t.db.insert(user).values({ id: "u", name: "x", email: "x@example.com", emailVerified: true });
  await t.db.insert(session).values([{ id: "old", token: "a", userId: "u", expiresAt: new Date(now.getTime() - 1) }, { id: "new", token: "b", userId: "u", expiresAt: new Date(now.getTime() + DAY) }]);
  await t.db.insert(rateLimit).values([{ id: "old", key: "a", count: 1, lastRequest: now.getTime() - 2 * DAY }, { id: "new", key: "b", count: 1, lastRequest: now.getTime() }]);
  await cleanUp(t.db, now);
  expect((await t.db.select().from(session)).map((s) => s.id)).toEqual(["new"]);
  expect((await t.db.select().from(rateLimit)).map((s) => s.id)).toEqual(["new"]);
});

test("the export has everything except sign-in records", async () => {
  await twoPeople();
  const data = await exportAll(t.db, t.clock.now);
  expect(Object.keys(data)).toEqual(["exportedAt", "automations", "versions", "people", "posts", "defaults"]);
  expect([data.automations.length, data.versions.length, data.people.length]).toEqual([1, 1, 2]);
  expect(await t.db.select().from(runs).where(eq(runs.username, "bob"))).toHaveLength(1); // reading changes nothing
});
