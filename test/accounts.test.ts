import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { duplicateAutomation, getAutomation, listAutomations, saveAutomation, setStatus } from "../lib/automations";
import { getDaily, getHealth, getTop, getTotals, listRuns, resumeLane, retryRun } from "../lib/insights";
import { listMedia, mediaAge } from "../lib/media";
import { deletePerson } from "../lib/privacy";
import { automations, lanes, media, messages, runs, settings } from "../lib/schema";
import { FIRST_PER_HOUR, work } from "../lib/worker";
import { addAutomation, HOUR, ME, OTHER, REAL_DB, setup, VERSION } from "./helpers";

let a: Awaited<ReturnType<typeof setup>>;
let b: typeof a;
beforeEach(async () => {
  a = await setup();
  b = await setup(a, OTHER);
});
afterEach(() => a.close());
afterAll(() => vi.unstubAllGlobals());

const inOther = (rest = {}) => addAutomation(a.db, { accountId: OTHER, ...rest }, { contentText: "Other list" });
/** Which account each message was sent from. */
const senders = () => a.ig.calls.filter((c) => c.path.endsWith("/messages")).map((c) => c.path.split("/")[1]);
const of = async (t: typeof a) => (await t.db.select().from(settings).where(eq(settings.accountId, t === a ? ME : OTHER)))[0]!;

test("the same person in two accounts gets each account's own content, from that account", async () => {
  await addAutomation(a.db);
  await inOther();
  a.ig.follows.set("ana", true);
  await a.comment("ana", "tools");
  await b.comment("ana", "tools");
  await a.drain();
  expect(senders()).toEqual([ME]); // one account's worker leaves the other's messages alone
  await b.drain();
  expect(senders()).toEqual([ME, OTHER]);

  // The button's words, typed to one account, count only there.
  await b.dm("ana", VERSION.buttonLabel);
  await a.drain();
  await b.drain();
  expect(a.ig.sent.slice(2).map((m) => m.text)).toEqual(["Other list"]);
  expect((await a.runs())[0]!.tappedAt).toBeNull();
  await a.dm("ana", "yes");
  await a.drain();
  expect(a.ig.sent.at(-1)!.text).toBe(VERSION.contentText);
  expect(senders()).toEqual([ME, OTHER, OTHER, ME]);
});

test("a tap or a copy of a message counts only for the account it reached", async () => {
  await addAutomation(a.db);
  await inOther();
  await a.comment("ana", "tools");
  await b.comment("ana", "tools");
  const [mine] = await a.runs();
  await b.tap("ana", `run:${mine!.id}`);
  expect((await a.runs())[0]!.tappedAt).toBeNull();
  expect(await a.db.select().from(messages).where(eq(messages.step, "answer"))).toEqual([]);

  a.ig.fault = () => "sent, then timeout"; // both results are unknown
  await a.drain(["first"]);
  await b.drain(["first"]);
  await b.echo("ana", VERSION.firstText);
  expect((await b.messages())[0]!.status).toBe("sent");
  expect((await a.messages())[0]!.status).toBe("unknown");
});

test("one delivery can carry events for both accounts", async () => {
  await addAutomation(a.db);
  await inOther();
  const entry = [ME, OTHER, "17841111111111111"].map((id, i) => ({
    id, time: Math.floor(a.clock.now.getTime() / 1000),
    changes: [{ field: "comments", value: { id: `both${i}`, text: "tools", from: { id: "ana", username: "ana" }, media: { id: "REEL" } } }],
  }));
  await a.receiveAll(entry);
  await b.receiveAll(entry);
  expect([(await a.runs()).map((r) => r.commentId), (await b.runs()).map((r) => r.commentId)]).toEqual([["both0"], ["both1"]]);
});

test("a dead token stops only its own account", async () => {
  await addAutomation(a.db);
  await inOther();
  await a.comment("ana", "tools");
  await b.comment("bob", "tools");
  a.ig.fault = (path) => (path.startsWith(`/${ME}/`) ? { status: 400, code: 190 } : undefined);
  await a.drain();
  await b.drain();
  expect([(await of(a)).paused, (await of(b)).paused]).toEqual([true, false]);
  expect((await of(a)).pauseReason).toBeTruthy();
  expect(a.ig.sent.map((m) => m.text)).toEqual([VERSION.firstText]);
  expect((await getHealth(a.db, OTHER, a.clock.now)).pauseReason).toBeNull();
});

test("limits and stops are kept per account", async () => {
  await addAutomation(a.db);
  await inOther();
  const first = await addAutomation(a.db, { name: "Used up", keywords: ["x"] });
  await a.db.insert(runs).values({ id: "r", accountId: ME, automationId: first.id, versionId: (await getVersion(first.id))!, source: "dm", personId: "p", startedAt: a.clock.now });
  await a.db.insert(messages).values(Array.from({ length: FIRST_PER_HOUR }, (_, i) => ({ accountId: ME, runId: "r", trigger: `u${i}`, step: "first_dm" as const, status: "sent" as const, eventAt: a.clock.now, dueAt: a.clock.now, startedAt: a.clock.now, finishedAt: a.clock.now })));
  await a.comment("ana", "tools");
  await b.comment("bob", "tools");
  await a.drain();
  await b.drain();
  expect(senders()).toEqual([OTHER]); // the other account's hour isn't used up

  const stop = { name: "first" as const, blockedUntil: new Date(a.clock.now.getTime() + 9 * HOUR), reason: "10 failures in a row, last: x", failures: 10 };
  await a.db.insert(lanes).values([{ ...stop, accountId: ME }]).onConflictDoUpdate({ target: [lanes.accountId, lanes.name], set: stop });
  await b.comment("cat", "tools");
  await b.drain();
  expect(senders()).toEqual([OTHER, OTHER]);
  await resumeLane(a.db, OTHER, "first");
  expect((await getHealth(a.db, ME, a.clock.now)).blocked).toHaveLength(1);
  await resumeLane(a.db, ME, "first");
  expect((await getHealth(a.db, ME, a.clock.now)).blocked).toEqual([]);
});
const getVersion = async (id: string) => (await a.db.select({ v: automations.versionId }).from(automations).where(eq(automations.id, id)))[0]!.v;

test("workers for both accounts run side by side, and a new account starts paused", async () => {
  await addAutomation(a.db);
  await inOther();
  await a.comment("ana", "tools");
  await b.comment("bob", "tools");
  for (const t of [a, b]) t.deps.sleep = async (ms) => { t.pass(ms); };
  await a.db.update(settings).set({ workerUntil: new Date(a.clock.now.getTime() + HOUR) }).where(eq(settings.accountId, ME));
  expect(await work(a.deps)).toBeNull(); // another worker has this one
  await work(b.deps);
  expect(senders()).toEqual([OTHER]);
  expect((await of(a)).workerUntil).not.toBeNull(); // still held

  a.pass(2 * HOUR);
  await b.comment("dan", "tools");
  await Promise.all([work(a.deps), work(b.deps)]);
  expect(senders().slice(1).sort()).toEqual([ME, OTHER]);

  await a.db.delete(settings).where(eq(settings.accountId, OTHER));
  await b.comment("cat", "tools");
  await work(b.deps);
  expect(senders()).toHaveLength(3);
  expect(await of(b)).toMatchObject({ paused: true });
});

test("automations, Reels and numbers don't mix", async () => {
  const post = { type: "REELS", caption: "x", permalink: "https://www.instagram.com/reel/x/", postedAt: a.clock.now, comments: 0, syncedAt: a.clock.now };
  await a.db.insert(media).values([{ ...post, id: "1", accountId: ME }, { ...post, id: "2", accountId: OTHER }]);
  expect((await listMedia(a.db, OTHER)).map((m) => m.id)).toEqual(["2"]);
  expect(await mediaAge(a.db, "")).toBe(Infinity);

  const draft = { ...VERSION, name: "x", mediaId: null, anyComment: false, keywords: ["TOOLS"], excluded: [], dmKeyword: true, publicReplies: [], followMode: "off" as const, cover: false, coverText: "", firstLinks: [], links: [] };
  const id = async (r: ReturnType<typeof saveAutomation>) => { const x = await r; if (x.errors) throw new Error(JSON.stringify(x.errors)); return x.id; };
  const mine = await id(saveAutomation(a.db, { accountId: ME }, draft, true));
  const theirs = await id(saveAutomation(a.db, { accountId: OTHER }, draft, true)); // the same keyword is fine in another account
  expect(await saveAutomation(a.db, { accountId: OTHER }, draft, true)).toHaveProperty("errors.keywords");
  expect(await saveAutomation(a.db, { accountId: OTHER }, { ...draft, keywords: ["y"], mediaId: "1" }, true)).toHaveProperty("errors.mediaId");
  const copy = await id(duplicateAutomation(a.db, theirs));
  expect((await getAutomation(a.db, copy))!.accountId).toBe(OTHER);
  expect(await setStatus(a.db, copy, "live")).toHaveProperty("errors.keywords");
  expect((await listAutomations(a.db, ME)).map((x) => x.id)).toEqual([mine]);

  await a.comment("ana", "tools");
  await b.comment("bob", "tools");
  await b.comment("cat", "tools");
  const count = async (accountId: string) => [
    (await getTotals(a.db, { accountId }, 7, a.clock.now)).started,
    (await getDaily(a.db, { accountId }, 7, a.clock.now)).at(-1)!.started,
    (await listRuns(a.db, { accountId }, a.clock.now)).rows.length,
    (await getTop(a.db, accountId, 7, a.clock.now)).map((x) => x.id),
    (await getHealth(a.db, accountId, a.clock.now)).waiting.first,
  ];
  expect([await count(ME), await count(OTHER), await count("")]).toEqual([[1, 1, 1, [mine], 1], [2, 2, 2, [theirs], 2], [0, 0, 0, [], 0]]);

  const bob = (await b.runs()).find((r) => r.personId === "bob")!;
  await a.db.update(messages).set({ status: "failed" }).where(eq(messages.runId, bob.id));
  await a.db.update(runs).set({ failedAt: a.clock.now }).where(eq(runs.id, bob.id));
  expect(await retryRun(a.db, bob.id, a.clock.now)).toBeNull();
  await b.drain();
  expect(senders()).toEqual([OTHER, OTHER]); // the retry stays with its account
});

test("deleting a person covers every account", async () => {
  await addAutomation(a.db);
  await inOther();
  await a.comment("id-in-a", "tools", { username: "ana" });
  await b.comment("id-in-b", "tools", { username: "ana" });
  expect(await deletePerson(a.db, "@Ana", a.clock.now)).toBe(2);
});

test.runIf(!REAL_DB)("the update gives everything saved before it to the first account", async () => {
  const run = async (account: string | null) => {
    const pg = new PGlite();
    const apply = async (n: string) => pg.exec(readFileSync(`drizzle/${n}.sql`, "utf8"));
    for (const n of ["0000_auth", "0001_engine", "0002_automations_ui"]) await apply(n);
    await pg.exec(`update settings set paused = false, force_ask = true; insert into lanes(name) values ('first');
      insert into automations(name) values ('Old');
      insert into media(id, type, caption, permalink, posted_at, comments, synced_at) values ('1', 'REELS', '', '', now(), 0, now());`);
    if (account !== null) await pg.query("select set_config('chatflow.account_id', $1, false)", [account]);
    await pg.exec("begin");
    await apply("0003_accounts").then(() => pg.exec("commit"), async (e) => { await pg.exec("rollback"); throw e; });
    const all = async (q: string) => (await pg.query(q)).rows;
    return { s: await all("select account_id, paused, force_ask from settings"), a: await all("select account_id from automations union all select account_id from media union all select account_id from lanes") };
  };
  expect(await run(ME)).toEqual({ s: [{ account_id: ME, paused: false, force_ask: true }], a: [ME, ME, ME].map((account_id) => ({ account_id })) });
  await expect(run(null)).rejects.toThrow(/null/); // refused, and rolled back
  await expect(run("")).rejects.toThrow(/null/);
});
