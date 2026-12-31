import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { matchComment } from "../lib/ingest";
import { classify, MetaError, parseEvents, safeError, usage, validSignature } from "../lib/meta";
import { automations, lanes, runs, settings } from "../lib/schema";
import { hasPhrase, normalize } from "../lib/text";
import { FIRST_PER_HOUR, tick, work } from "../lib/worker";
import { addAutomation, HOUR, ME, REAL_DB, setup, VERSION } from "./helpers";

const MIN = 60_000;
let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { vi.unstubAllGlobals(); await t.close(); });

const texts = () => t.ig.sent.map((m) => m.text);
const run = async () => (await t.runs())[0]!;
const payload = async () => `run:${(await run()).id}`;
/** Someone comments and gets the first DM. */
const begin = async (person = "ana") => { await t.comment(person, "tools please"); await t.drain(); t.pass(MIN); };
const tapAndDrain = async (person = "ana") => { await t.tap(person, await payload()); await t.drain(); t.pass(MIN); };

describe("the whole conversation", () => {
  test("comment, tap, follow, content", async () => {
    await addAutomation(t.db, {}, { publicReplies: ["Check your DMs!"], linkUrl: "https://example.com/x", linkLabel: "Open" });
    await begin();
    expect(texts()).toEqual([VERSION.firstText, "Check your DMs!"]);
    expect(t.ig.sent[0]!.button).toMatchObject({ type: "postback", payload: await payload() });

    await tapAndDrain();
    expect(texts().at(-1)).toBe(VERSION.followText);
    t.ig.follows.set("ana", true);
    await tapAndDrain();
    expect(t.ig.sent.at(-1)).toMatchObject({ to: "ana", text: VERSION.contentText, button: { type: "web_url", url: `https://chatflow.test/l/${(await run()).id}` } });
    const r = await run();
    for (const at of [r.firstDmAt, r.tappedAt, r.followedAt, r.deliveredAt]) expect(at).toBeInstanceOf(Date);
    expect(r.failedAt).toBeNull();
    expect(t.ig.sent).toHaveLength(4);
  });

  test("several link buttons go in one message, each with its own address", async () => {
    await addAutomation(t.db, {}, { followMode: "off", linkUrl: "https://example.com/x", linkLabel: "One", moreLinks: [{ url: "https://example.com/y", label: "Two" }, { url: "https://example.com/z", label: "Three" }] });
    await begin();
    await tapAndDrain();
    const link = `https://chatflow.test/l/${(await run()).id}`;
    expect(t.ig.sent).toHaveLength(2);
    expect(t.ig.sent[1]!.buttons).toEqual([["One", ""], ["Two", "?n=1"], ["Three", "?n=2"]].map(([title, n]) => ({ type: "web_url", title, url: link + n })));
  });

  test("what people write is never stored", async () => {
    await addAutomation(t.db);
    await t.comment("ana", "tools please, my-secret-words");
    await t.drain();
    await t.dm("ana", "yes");
    await t.dm("ana", "something private");
    await t.drain();
    const stored = JSON.stringify([await t.runs(), await t.messages()]);
    expect(stored).not.toMatch(/my-secret-words|something private|tools please/);
  });

  test("Ask sends the content first, then asks only people who don't follow", async () => {
    await addAutomation(t.db, {}, { followMode: "ask" });
    await begin(); await tapAndDrain();
    expect(texts().slice(1)).toEqual([VERSION.contentText, VERSION.followText]);
    expect(t.ig.sent.at(-1)!.button).toBeUndefined();
  });

  test("Off never checks", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin(); await tapAndDrain();
    expect(texts().slice(1)).toEqual([VERSION.contentText]);
    expect(t.ig.calls.filter((c) => c.path === "/ana")).toHaveLength(0);
  });

  test("one switch turns Require into Ask, for people already in progress too", async () => {
    await addAutomation(t.db);
    await begin();
    await t.db.update(settings).set({ forceAsk: true });
    await tapAndDrain();
    expect(texts().slice(1)).toEqual([VERSION.contentText, VERSION.followText]);
  });
});

describe("who gets a message", () => {
  test("nothing is sent for comments and messages that don't qualify", async () => {
    await addAutomation(t.db, { excluded: ["not"] });
    await t.comment("ana", "toolset");
    await t.comment("ana", "TOOLS", { media: "OTHER" });
    await t.comment("ana", "not tools");
    await t.comment(ME, "TOOLS");
    await t.comment("x", "TOOLS", { self_ig_scoped_id: "x" });
    await t.dm("stranger", "yes");
    await t.dm("stranger", "TOOLS");
    await t.tap("stranger", "run:aaaaaaaaaaaaaaaaaaaaaa");
    await t.tap("stranger", "GET_LINK");
    await t.drain();
    expect(t.ig.calls).toEqual([]);
    expect(await t.runs()).toEqual([]);
  });

  test("nobody can use another person's button", async () => {
    await addAutomation(t.db);
    await begin();
    const before = t.ig.calls.length;
    await t.tap("eve", await payload());
    await t.drain();
    expect(t.ig.calls).toHaveLength(before);
    expect((await run()).tappedAt).toBeNull();
  });

  test("events delivered twice are handled once", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    for (let i = 0; i < 3; i++) await t.comment("ana", "tools", { id: "same" });
    await t.drain();
    for (let i = 0; i < 3; i++) { await t.tap("ana", await payload(), "same-tap"); await t.drain(); t.pass(MIN); }
    expect(texts()).toEqual([VERSION.firstText, VERSION.contentText]);
  });

  test("a second comment is ignored, unless the first attempt failed", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => ({ status: 400, code: 551 });
    await begin();
    expect((await run()).failReason).toContain("551");
    t.ig.fault = () => undefined;
    await begin(); await begin();
    expect(await t.runs()).toHaveLength(2);
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("a paused automation ignores new comments but finishes what it started", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    await t.db.update(automations).set({ status: "paused" });
    await t.comment("bob", "tools");
    await tapAndDrain();
    expect(texts()).toEqual([VERSION.firstText, VERSION.contentText]);
  });

  test("edits don't change a conversation in progress", async () => {
    const a = await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    const { automationVersions } = await import("../lib/schema");
    const [v2] = await t.db.insert(automationVersions).values({ ...VERSION, contentText: "New", automationId: a.id }).returning();
    await t.db.update(automations).set({ versionId: v2!.id });
    await tapAndDrain();
    expect(texts().at(-1)).toBe(VERSION.contentText);
  });
});

describe("typed messages", () => {
  test("a DM keyword gets an answer straight away and replaces a waiting first DM", async () => {
    await addAutomation(t.db, { dmKeyword: true }, { followMode: "off" });
    await t.comment("ana", "tools");
    await t.dm("ana", "Tools!");
    await t.dm("bob", "send me tools");
    await t.drain();
    // Sorted, because answers go out at the same time.
    expect(t.ig.sent.map((m) => [m.to, m.text]).sort()).toEqual([["ana", VERSION.contentText], ["bob", VERSION.contentText]]);
    expect((await t.messages()).find((m) => m.step === "first_dm")).toMatchObject({ status: "skipped", startedAt: null });
  });

  test("the button's own words count as a tap", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    await t.dm("ana", "send me the list!!");
    await t.drain();
    expect(texts().at(-1)).toBe(VERSION.contentText);
  });

  test("if Instagram refuses the button, a text goes out and YES works", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    t.ig.fault = (_p, text) => (text === VERSION.firstText ? { status: 400, code: 100, subcode: 2534001 } : undefined);
    await begin();
    expect(texts()[0]).toMatch(/Reply YES/);
    await t.dm("ana", "Yes 🔥"); await t.drain();
    expect(texts()[1]).toBe(VERSION.contentText);
  });
});

describe("the first DM's cover and links", () => {
  const COVER = { followMode: "off" as const, cover: true, firstText: "Your code\nis ready", coverText: "Tap below", firstLinks: [{ url: "https://example.com/x", label: "Site" }] };
  const site = { type: "web_url", title: "Site", url: "https://example.com/x" };
  const kinds = async () => (await t.messages()).filter((m) => m.step === "first_dm").map((m) => [m.kind, m.status]);
  beforeEach(async () => { t.ig.cover = "https://cdn.test/cover"; await addAutomation(t.db, {}, COVER); });

  test("a card with the cover, the button that sends the content, then the links", async () => {
    await begin();
    expect(t.ig.sent[0]).toMatchObject({
      to: "person-of-c1", text: "Your code is ready", card: { image_url: "https://cdn.test/cover", subtitle: "Tap below" },
      buttons: [{ type: "postback", title: VERSION.buttonLabel, payload: await payload() }, site],
    });
    await tapAndDrain();
    expect(texts()).toEqual(["Your code is ready", VERSION.contentText]);
  });

  test("without a cover, the same words and buttons go out as a normal message", async () => {
    t.ig.cover = undefined;
    await begin();
    expect(t.ig.sent[0]).toMatchObject({ text: "Your code\nis ready\nTap below", buttons: [{ type: "postback" }, site] });
    expect(t.ig.sent[0]!.card).toBeUndefined();
    expect(await kinds()).toEqual([["button", "sent"]]);
  });

  test("a refused card becomes a normal message, and that becomes a text", async () => {
    t.ig.fault = (_p, text) => (text === "Your code is ready" ? { status: 400, code: 100, subcode: 2534001 } : undefined);
    await begin();
    expect(await kinds()).toEqual([["card", "failed"], ["button", "sent"]]);
    expect((await run()).failedAt).toBeNull();

    t.ig.fault = (path, text) => (path.endsWith("/messages") && !text.includes("Reply YES") ? { status: 400, code: 100, subcode: 2534001 } : undefined);
    await begin("bo");
    expect(texts().at(-1)).toBe("Your code\nis ready\nTap below\n\nReply YES and I'll send it.");
  });

  test.each([["temporary", { status: 500, code: 2 }], ["no answer", "timeout"]] as const)("after a card fails for now (%s), the next try has no picture", async (_name, fault) => {
    t.ig.fault = (_p, text) => (text === "Your code is ready" ? fault : undefined);
    await begin();
    expect(t.ig.sent).toEqual([]);
    await t.drain();
    expect((await kinds()).at(-1)).toEqual(["button", "sent"]);
    expect(t.ig.sent).toHaveLength(1);
  });

  test("a card that arrived without an answer isn't sent twice", async () => {
    t.ig.fault = (_p, text) => (text === "Your code is ready" ? "sent, then timeout" : undefined);
    await begin();
    await t.drain();
    expect(t.ig.sent).toHaveLength(1);
    expect((await run()).firstDmAt).toBeInstanceOf(Date);
    expect((await run()).failedAt).toBeNull();
  });
});

describe("following", () => {
  test("a check that fails twice never blocks the content", async () => {
    await addAutomation(t.db);
    t.ig.follows.set("ana", "error");
    await begin(); await tapAndDrain();
    expect(texts().at(-1)).toBe(VERSION.contentText);
    expect((await run()).followedAt).toBeNull();
    expect(t.ig.calls.filter((c) => c.path === "/ana")).toHaveLength(2);
  });

  test("after three reminders it goes quiet, but still delivers once they follow", async () => {
    await addAutomation(t.db);
    await begin();
    for (let i = 0; i < 6; i++) await tapAndDrain();
    expect(texts().filter((x) => x === VERSION.followText)).toHaveLength(3);
    t.ig.follows.set("ana", true);
    await tapAndDrain();
    expect(texts().at(-1)).toBe(VERSION.contentText);
  });

  test("quick repeated taps get one answer, and content is resent at most three times a day", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    for (let i = 0; i < 5; i++) await t.tap("ana", await payload());
    await t.drain();
    expect(texts()).toHaveLength(2);
    t.pass(5000); await t.tap("ana", await payload()); await t.drain();
    expect(texts()).toHaveLength(2);
    t.pass(6000); await t.drain();
    expect(texts()).toHaveLength(3);
    for (let i = 0; i < 6; i++) { t.pass(MIN); await tapAndDrain(); }
    expect(texts().filter((x) => x === VERSION.contentText)).toHaveLength(4);
    t.pass(25 * HOUR); await tapAndDrain();
    expect(texts().filter((x) => x === VERSION.contentText)).toHaveLength(5);
  });
});

describe("when things go wrong", () => {
  test("a first DM that timed out but arrived isn't sent twice, and the person can carry on", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    t.ig.fault = () => "sent, then timeout";
    await t.comment("ana", "tools"); await t.drain();
    t.ig.fault = () => undefined;
    t.pass(2 * MIN); await t.drain();
    expect(texts()).toEqual([VERSION.firstText]);
    expect((await run()).failedAt).toBeNull();
    await tapAndDrain();
    expect(texts()).toEqual([VERSION.firstText, VERSION.contentText]);
  });

  test("a first DM that never arrived is sent again", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => "timeout";
    await t.comment("ana", "tools"); await t.drain();
    expect(texts()).toEqual([]);
    t.ig.fault = () => undefined;
    t.pass(2 * MIN); await t.drain();
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("Instagram's copy of our message settles a timeout without another call", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => "sent, then timeout";
    await t.comment("ana", "tools"); await t.drain();
    t.ig.fault = () => undefined;
    await t.echo("ana", VERSION.firstText);
    const calls = t.ig.calls.length;
    t.pass(5 * MIN); await t.drain();
    expect(t.ig.calls).toHaveLength(calls);
    expect((await t.messages()).map((m) => m.status)).toEqual(["sent", "skipped"]);
    expect((await run()).firstDmAt).not.toBeNull();
  });

  test("a copy of something the owner typed changes nothing", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => "timeout";
    await t.comment("ana", "tools"); await t.drain();
    await t.echo("ana", "hey, typed by hand");
    expect((await t.messages())[0]!.status).toBe("unknown");
  });

  test("content with an unknown result waits for the next tap", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    t.ig.fault = () => "timeout";
    await tapAndDrain();
    t.ig.fault = () => undefined;
    t.pass(HOUR); await t.drain();
    expect(texts()).toHaveLength(1);
    expect((await t.messages()).at(-1)!.status).toBe("unknown");
    await tapAndDrain();
    expect(texts().at(-1)).toBe(VERSION.contentText);
  });

  test("work held by a worker that died is recovered", async () => {
    await addAutomation(t.db);
    const real = t.deps.db;
    // This worker reserves the message, then loses its database.
    t.deps.db = new Proxy(real, { get: (o, k) => (k === "select" ? () => { throw new Error("gone"); } : Reflect.get(o, k)) });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await t.comment("ana", "tools");
    await tick(t.deps, "first").catch(() => {});
    quiet.mockRestore();
    t.deps.db = real;
    expect((await t.messages())[0]!.status).toBe("claimed");
    t.pass(30_000); await t.drain();
    expect(texts()).toEqual([]);
    t.pass(MIN + 1000); await t.drain();
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("temporary errors are retried with growing delays, then given up", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => ({ status: 500, code: 2 });
    await t.comment("ana", "tools");
    for (let i = 0; i < 300; i++) { await t.drain(["first"]); t.pass(MIN); }
    expect(t.ig.calls).toHaveLength(6);
    expect((await run()).failedAt).not.toBeNull();
  });

  test("a rate limit stops one lane until Instagram's stated time, and not the others", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    for (let i = 0; i < 20; i++) await t.comment(`p${i}`, "tools");
    const headers = { "x-business-use-case-usage": JSON.stringify({ [ME]: [{ type: "messenger", call_count: 100, estimated_time_to_regain_access: 17 }] }) };
    t.ig.fault = (_p, text) => (text === VERSION.firstText ? { status: 400, code: 613, headers } : undefined);
    const before = t.ig.calls.length;
    t.deps.sleep = (ms) => new Promise((done) => setTimeout(done, ms / 20)); // the real spacing between sends, sped up
    await tick(t.deps, "first");
    const during = t.ig.calls.length - before;
    expect(during).toBe(1); // the other four in the batch were held back
    t.pass(16 * MIN); await t.drain(["first"]);
    expect(t.ig.calls.length - before).toBe(during);
    await tapAndDrain();
    expect(texts().at(-1)).toBe(VERSION.contentText);
    t.ig.fault = () => undefined;
    t.pass(2 * MIN); await t.drain(["first"]);
    expect(texts().filter((x) => x === VERSION.firstText)).toHaveLength(21);
  });

  test("it slows down before the limit when Instagram's usage passes 80%", async () => {
    await addAutomation(t.db);
    for (let i = 0; i < 20; i++) await t.comment(`p${i}`, "tools");
    t.ig.headers = { "x-app-usage": '{"call_count":85,"total_time":3}' };
    await t.drain(["first"]);
    expect(t.ig.sent.length).toBeLessThanOrEqual(5);
    t.pass(6 * MIN); t.ig.headers = {};
    await t.drain(["first"]);
    expect(t.ig.sent).toHaveLength(20);
    expect(usage(new Headers({ "x-app-usage": "nonsense" }))).toEqual({ percent: 0, minutes: 0 });
  });

  test("a rejected token pauses everything and loses nothing", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => ({ status: 401, code: 190 });
    await t.comment("ana", "tools"); await t.comment("bob", "tools");
    await t.drain();
    expect((await t.db.select().from(settings))[0]).toMatchObject({ paused: true });
    const calls = t.ig.calls.length;
    t.ig.fault = () => undefined;
    t.pass(HOUR); await t.drain();
    expect(t.ig.calls).toHaveLength(calls);
    await t.db.update(settings).set({ paused: false });
    await t.drain();
    expect(texts()).toHaveLength(2);
  });

  test("a worker with an older token does nothing", async () => {
    await addAutomation(t.db);
    await t.db.update(settings).set({ tokenVersion: 2 });
    await t.comment("ana", "tools");
    expect(await work(t.deps, 1)).toBeNull();
    expect(t.ig.calls).toEqual([]);
  });

  test("ten refusals in a row stop new first DMs, but people in progress are still answered", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    t.ig.fault = (_p, text) => (text.startsWith(VERSION.firstText) ? { status: 400, code: 200, subcode: 2534041 } : undefined);
    for (let i = 0; i < 40; i++) await t.comment(`p${i}`, "tools");
    await t.drain();
    expect(t.ig.calls.length - 1).toBeLessThanOrEqual(14);
    expect((await t.db.select().from(lanes).where(eq(lanes.name, "first")))[0]!.reason).toMatch(/in a row/);
    await tapAndDrain();
    expect(texts().at(-1)).toBe(VERSION.contentText);
  });

  test("nothing is sent outside Instagram's time windows", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    await t.tap("ana", await payload());
    await t.comment("bob", "tools");
    t.pass(25 * HOUR); await t.drain(["answers"]);
    t.pass(7 * 24 * HOUR); await t.drain();
    expect(texts()).toEqual([VERSION.firstText]);
    expect((await t.messages()).slice(1).map((m) => m.reason)).toEqual(["24-hour window closed", "comment too old"]);
  });
});

// Each of these was found by an independent review of the first version.
describe("found in review", () => {
  test("one person whose DMs fail can't stop everyone's, or use up the limit", async () => {
    await addAutomation(t.db);
    t.ig.fault = (path, text) => (text === VERSION.firstText && t.ig.calls.length < 100 ? { status: 400, code: 551 } : undefined);
    for (let i = 0; i < 15; i++) { await t.comment("mallory", "tools"); await t.drain(); t.pass(MIN); }
    expect(t.ig.calls).toHaveLength(3);
    t.ig.fault = () => undefined;
    await begin("ana");
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("after a long outage the run is closed, so the person can comment again", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => "timeout";
    await t.comment("ana", "tools");
    for (let i = 0; i < 150; i++) { await t.drain(["first"]); t.pass(MIN); }
    expect(t.ig.calls).toHaveLength(6);
    expect((await run()).failedAt).not.toBeNull();
    t.ig.fault = () => undefined;
    await begin();
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("rate limits don't use up retries", async () => {
    await addAutomation(t.db);
    await t.comment("ana", "tools");
    t.ig.fault = () => ({ status: 400, code: 4 });
    for (let i = 0; i < 8; i++) { await t.drain(["first"]); t.pass(HOUR + 1000); }
    t.ig.fault = () => ({ status: 500, code: 2 });
    await t.drain(["first"]); t.pass(MIN);
    t.ig.fault = () => undefined;
    await t.drain(["first"]);
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("a short pause never replaces a longer one", async () => {
    await addAutomation(t.db);
    await t.comment("ana", "tools"); await t.comment("bob", "tools");
    t.deps.sleep = async () => {};
    let n = 0;
    t.ig.headers = { "x-app-usage": '{"call_count":99}' };
    t.ig.fault = () => (n++ === 0 ? { status: 400, code: 613, headers: { "x-app-usage": '{"estimated_time_to_regain_access":47}' } } : undefined);
    await tick(t.deps, "first");
    const [lane] = await t.db.select().from(lanes);
    expect(lane!.blockedUntil!.getTime() - t.clock.now.getTime()).toBe(47 * MIN);
  });

  test("a retry is dropped if a later tap was already answered", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    t.ig.fault = () => ({ status: 500, code: 2 });
    await t.tap("ana", await payload()); await t.drain();
    t.ig.fault = () => undefined;
    t.pass(5000); await t.tap("ana", await payload()); await t.drain();
    t.pass(HOUR); await t.drain();
    expect(texts()).toEqual([VERSION.firstText, VERSION.contentText]);
  });

  test("a DM delivered again after a failure doesn't block the person", async () => {
    await addAutomation(t.db, { dmKeyword: true }, { followMode: "off" });
    t.ig.fault = () => ({ status: 400, code: 551 });
    await t.dm("bob", "tools", "same"); await t.drain();
    await t.dm("bob", "tools", "same");
    expect(await t.runs()).toHaveLength(1);
    t.ig.fault = () => undefined;
    await begin("bob");
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("a first DM confirmed while its retry is under way isn't marked as failed", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => "sent, then timeout";
    await t.comment("ana", "tools"); await t.drain();
    t.pass(MIN);
    const respond = globalThis.fetch;
    // Instagram's copy arrives just before it refuses the second attempt.
    t.ig.fault = () => undefined;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { await t.echo("ana", VERSION.firstText); return respond(...a); });
    await t.drain(["first"]);
    expect(await run()).toMatchObject({ failedAt: null, firstDmAt: expect.any(Date) });
  });

  test("many people who can't be messaged don't stop everyone else", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => ({ status: 400, code: 551 });
    for (let i = 0; i < 15; i++) await t.comment(`p${i}`, "tools");
    await t.drain();
    t.ig.fault = () => undefined;
    await begin("ana");
    expect(texts()).toEqual([VERSION.firstText]);
  });

  test("a retry already picked up is dropped once the first DM is confirmed", async () => {
    await addAutomation(t.db);
    t.ig.fault = () => "sent, then timeout";
    await t.comment("ana", "tools"); await t.drain();
    t.ig.fault = () => undefined;
    const { messages } = await import("../lib/schema");
    await t.db.update(messages).set({ status: "claimed", startedAt: t.clock.now }).where(eq(messages.status, "queued"));
    await t.echo("ana", VERSION.firstText);
    t.pass(5 * MIN); await t.drain();
    expect(t.ig.calls).toHaveLength(1);
    expect(await run()).toMatchObject({ failedAt: null, firstDmAt: expect.any(Date) });
  });

  test("a late copy of an earlier message doesn't confirm an identical later one", async () => {
    await addAutomation(t.db);
    await begin(); await tapAndDrain();
    const first = t.ig.sent.at(-1)!;
    t.ig.fault = (path) => (path.endsWith("/messages") ? "timeout" : undefined);
    await tapAndDrain();
    await t.receive({ id: ME, time: t.clock.now.getTime(), messaging: [{ sender: { id: ME }, recipient: { id: "ana" }, message: { mid: first.attempted, is_echo: true, text: first.text } }] });
    expect((await t.messages()).at(-1)!.status).toBe("unknown");
  });

  test("a tap is answered quickly during a burst of comments", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    await begin();
    // A clock 50 times faster than real time (any faster, and a slow computer ends the worker's shift too early), and a first DM that takes five seconds, as it did live.
    const began = Date.now();
    const base = t.clock.now.getTime();
    t.deps.now = () => (t.clock.now = new Date(base + (Date.now() - began) * 50));
    t.deps.sleep = (ms) => new Promise((done) => setTimeout(done, ms / 50));
    const respond = globalThis.fetch;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { await t.deps.sleep!(5000); return respond(...a); });
    await t.tap("ana", await payload());
    const working = work(t.deps);
    await t.deps.sleep(2000);
    for (let i = 0; i < 60; i++) await t.comment(`p${i}`, "tools");
    await t.deps.sleep(15_000);
    t.deps.now();
    const tapped = t.clock.now.getTime();
    await t.tap("ana", await payload(), "second");
    await working;
    const answered = (await t.messages()).find((m) => m.trigger === "m:second")!;
    expect(answered.status).toBe("sent");
    expect(answered.startedAt!.getTime() - tapped).toBeLessThan(15_000);
  });

  test.runIf(REAL_DB)("a repeated tap arriving while its answer is being recorded can't deadlock", { timeout: 60_000 }, async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    for (let i = 0; i < 25; i++) await t.comment(`p${i}`, "tools", { id: `c${i}` });
    await t.drain();
    t.pass(MIN);
    const all = await t.runs();
    const taps = () => Promise.all(all.map((r) => t.tap(r.personId, `run:${r.id}`, `tap-${r.personId}`)));
    await taps();
    await Promise.all([t.drain(["answers"]), taps(), taps(), taps(), taps()]);
    expect(texts().filter((x) => x === VERSION.contentText)).toHaveLength(25);
  });
});

describe("limits and the worker", () => {
  test("a new installation starts paused", async () => {
    const fresh = await setup();
    await fresh.db.update(settings).set({ paused: true });
    await addAutomation(fresh.db);
    await fresh.comment("ana", "tools"); await fresh.drain();
    expect(fresh.ig.calls).toEqual([]);
    await fresh.close();
  });

  test("only one worker runs at a time, and a finished one leaves nothing behind", async () => {
    await addAutomation(t.db, {}, { followMode: "off" });
    t.deps.sleep = async (ms) => { t.pass(ms); };
    expect(await t.comment("ana", "tools")).toBe(true);
    await t.db.update(settings).set({ workerUntil: new Date(t.clock.now.getTime() + MIN) });
    expect(await t.comment("bob", "tools")).toBe(false); // one is running already, so no wake-up is needed
    expect(await work(t.deps)).toBeNull();
    expect(t.ig.calls).toEqual([]);
    t.pass(2 * MIN);
    expect(await work(t.deps)).toBeNull();
    expect(texts()).toHaveLength(2);
    expect((await t.db.select().from(settings))[0]!.workerUntil).toBeNull();
  });

  test("a worker that runs out of time says when to continue", async () => {
    await addAutomation(t.db);
    t.deps.sleep = async (ms) => { t.pass(ms); };
    for (let i = 0; i < 30; i++) await t.comment(`p${i}`, "tools");
    expect(await work(t.deps, 5000)).toBe(0);
    t.ig.fault = () => ({ status: 400, code: 4 });
    expect(await work(t.deps)).toBeGreaterThan(50 * MIN);
  });

  test.runIf(REAL_DB)("two workers at once never send twice or pass the hourly limit", { timeout: 60_000 }, async () => {
    await addAutomation(t.db);
    const value = (i: number) => ({ id: `c${i}`, text: "tools", from: { id: `p${i}`, username: "x" }, media: { id: "REEL" } });
    const time = Math.floor(t.clock.now.getTime() / 1000);
    const batch = { id: ME, time, changes: Array.from({ length: 900 }, (_, i) => ({ field: "comments", value: value(i) })) };
    await Promise.all([t.receive(batch), t.receive(batch), t.receive(batch)]); // the same delivery three times at once
    expect(await t.runs()).toHaveLength(900);
    // Ten short of the limit, twelve workers reach for five each at the same moment.
    while (t.ig.calls.length < FIRST_PER_HOUR - 10) await tick(t.deps, "first");
    await Promise.all(Array.from({ length: 12 }, () => tick(t.deps, "first")));
    expect(t.ig.calls).toHaveLength(FIRST_PER_HOUR);
    expect(new Set(t.ig.sent.map((m) => m.to)).size).toBe(FIRST_PER_HOUR);
    t.pass(HOUR + 1000); await t.drain(["first"]);
    expect(new Set(t.ig.sent.map((m) => m.to)).size).toBe(900);
  });
});

describe("reading Instagram's data", () => {
  test("signatures", () => {
    const raw = Buffer.from("{}");
    // openssl: printf '{}' | openssl dgst -sha256 -hmac s
    const good = "sha256=143ca8d517ba1b181025d732b1cf275d90104fca57bb02a565542978aa18c4b6";
    expect(validSignature(raw, good, "s")).toBe(true);
    for (const bad of [null, "", "sha256=", "sha1=x"]) expect(validSignature(raw, bad, "s")).toBe(false);
  });

  test("odd, old and foreign events are ignored without errors", () => {
    const now = new Date();
    const s = Math.floor(now.getTime() / 1000);
    const value = { id: "c", text: "x", from: { id: "p" }, media: { id: "m" } };
    const parse = (entry: unknown) => parseEvents({ entry: [entry] }, ME, now);
    expect(parse({ id: ME, time: s, changes: [{ field: "comments", value }] })).toHaveLength(1);
    expect(parse({ id: ME, time: s - 49 * 3600, changes: [{ field: "comments", value }] })).toEqual([]);
    expect(parse({ id: "other", time: s, changes: [{ field: "comments", value }] })).toEqual([]);
    expect(parse({ id: ME, changes: [{ field: "comments", value }] })).toEqual([]);
    for (const junk of [null, 1, "x", {}, { id: ME, time: s, changes: [null, {}, { field: "comments" }, { field: "comments", value: { id: {}, from: 3 } }], messaging: [null, {}, { message: { mid: 4 } }, { message: { mid: "a", is_echo: true, attachments: 7 } }] }])
      expect(parse(junk)).toEqual([]);
    for (const junk of [null, [], "x", { entry: 5 }]) expect(parseEvents(junk, ME, now)).toEqual([]);
  });

  test("keywords", () => {
    const has = (text: string, k: string) => hasPhrase(normalize(text), normalize(k));
    expect(has("Send me the TOOLS!!", "tools")).toBe(true);
    expect(has("ＴＯＯＬＳ", "tools")).toBe(true);
    expect(has("toolset", "tools")).toBe(false);
    expect(has("ai tools pls", "AI Tools")).toBe(true);
    expect(has("मुझे लिंक भेजो", "लिंक")).toBe(true);
    expect(has("मुझे लिंक भेजो", "लि")).toBe(false);
    expect(has("anything", "🔥")).toBe(false);
  });

  test("the most specific automation wins", () => {
    const a = (id: string, mediaId: string | null, keywords: string[]) => ({ id, versionId: id, mediaId, anyComment: !keywords.length, keywords, excluded: [], dmKeyword: false, liveSince: null });
    const all = [a("any-any", null, []), a("any-key", null, ["x"]), a("post-any", "R", []), a("post-key", "R", ["x"])];
    expect(matchComment(all, ["R"], "x")?.id).toBe("post-key");
    expect(matchComment(all, ["R"], "y")?.id).toBe("post-any");
    expect(matchComment(all, ["Z"], "x")?.id).toBe("any-key");
    expect(matchComment(all, ["AD", "R"], "x")?.id).toBe("post-key");
    // Unfinished: no post chosen, or no keywords yet.
    expect(matchComment([a("no-post", "", ["x"]), { ...a("no-words", "R", []), anyComment: false }], ["R", ""], "x")).toBeUndefined();
  });

  test("logs never contain a query's values", async () => {
    const broken = await t.db.insert(runs).values({ id: "x", accountId: ME, automationId: "not-a-uuid", versionId: "x", source: "dm", personId: "secret-person", startedAt: new Date() }).catch((e: unknown) => e);
    expect(String((broken as Error).message)).toContain("secret-person"); // this is why it can't be logged as it is
    expect(safeError(broken)).not.toContain("secret-person");
    expect(safeError(broken)).toMatch(/22P02/);
    expect(safeError(new MetaError("limited", "613"))).toBe("limited 613");
    expect(safeError(undefined)).toBe("Error");
  });

  test("error codes", () => {
    const kind = (status: number, code?: number, sub?: number) => classify(status, code && { code, error_subcode: sub }, 0).kind;
    expect([4, 17, 613, 80002, 80006].map((c) => kind(400, c))).toEqual(Array(5).fill("limited"));
    expect([kind(500, 2), kind(400, 1), kind(503, 99)]).toEqual(["temporary", "temporary", "temporary"]);
    expect([kind(502), kind(401, 190), kind(400, 100, 2534029), kind(400, 551), kind(429)]).toEqual(["unknown", "auth", "blocked", "permanent", "limited"]);
  });
});
