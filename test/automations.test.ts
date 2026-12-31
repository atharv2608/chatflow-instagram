import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Draft, duplicateAutomation, getAutomation, listAutomations, newDraft, saveAutomation, saveDefaults, setStatus } from "../lib/automations";
import { listMedia, syncMedia } from "../lib/media";
import { automationVersions, media } from "../lib/schema";
import { bytes } from "../lib/text";
import { HOUR, ME, setup, VERSION } from "./helpers";

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  t = await setup();
  const post = { type: "REELS", caption: "x", permalink: "https://www.instagram.com/reel/x/", postedAt: new Date(), comments: 0, syncedAt: new Date() };
  await t.db.insert(media).values([{ ...post, accountId: ME, id: "111" }, { ...post, accountId: ME, id: "222" }]);
});
afterEach(async () => { vi.unstubAllGlobals(); await t.close(); });

const draft = (d: Partial<Draft> = {}): Draft => ({
  ...VERSION, name: "A", mediaId: "111", anyComment: false, keywords: ["Tools"], excluded: [], dmKeyword: false,
  publicReplies: [], cover: false, coverText: "", firstLinks: [], followMode: "require", links: [], ...d,
});
const create = (d: Partial<Draft> = {}, live = true) => saveAutomation(t.db, { accountId: ME }, draft(d), live);
const idOf = (saved: Awaited<ReturnType<typeof create>>) => { if (saved.errors) throw new Error(JSON.stringify(saved.errors)); return saved.id; };

test("an automation made in the editor works in the engine", async () => {
  const id = idOf(await create({ mediaId: "111", links: [{ url: "https://example.com", label: "Open" }] }));
  await t.comment("ana", "tools!", { media: "111" }); await t.drain();
  expect(t.ig.sent.map((m) => m.text)).toEqual([VERSION.firstText]);
  expect(await listAutomations(t.db, ME)).toMatchObject([{ id, status: "live", started: 1, delivered: 0, hasLink: true, lastRun: expect.any(Date) }]);
});

test("a draft can be unfinished, but it can't go live or match anything", async () => {
  const id = idOf(await create({ mediaId: "", keywords: [], contentText: "" }, false));
  expect(await setStatus(t.db, id, "live")).toMatchObject({ errors: { mediaId: expect.any(String), keywords: expect.any(String), contentText: expect.any(String) } });
  expect((await getAutomation(t.db, id))!.status).toBe("draft");
  expect((await getAutomation(t.db, id))!.draft).toMatchObject({ mediaId: "", anyComment: false });
});

test("a live automation can't be saved unfinished", async () => {
  const id = idOf(await create());
  expect(await saveAutomation(t.db, { id }, draft({ contentText: " " }), false)).toHaveProperty("errors.contentText");
  expect((await getAutomation(t.db, id))!.draft.contentText).toBe(VERSION.contentText);
});

test("saved default texts fill in new automations and leave existing ones alone", async () => {
  const before = await newDraft(t.db);
  expect(before).toMatchObject({ followMode: "require", publicReplies: [expect.any(String)] });
  const id = idOf(await create());
  const mine = { publicReplies: ["Sent!", " ", "Check your DMs"], firstText: "Hi!", buttonLabel: "Send it", followMode: "ask", followText: "Follow me", followLabel: "Done", cover: true, coverText: "Tap below", firstLinks: [{ url: "https://example.com", label: "Site" }] };
  expect(await saveDefaults(t.db, { ...before, ...mine, contentText: "ignored", links: [{ url: "https://evil.example", label: "x" }], name: "ignored" })).toBeNull();
  const now = await newDraft(t.db);
  expect(now).toEqual({ ...before, ...mine, publicReplies: ["Sent!", "Check your DMs"] });
  expect(await saveDefaults(t.db, { ...mine, firstText: "Hello!" })).toBeNull(); // the second save replaces the first
  expect((await newDraft(t.db)).firstText).toBe("Hello!");
  expect(await saveDefaults(t.db, { ...mine, buttonLabel: "x".repeat(20), publicReplies: Array(6).fill("a") })).toEqual({ buttonLabel: expect.any(String), publicReplies: expect.any(String) });
  expect(await saveDefaults(t.db, null)).toHaveProperty("form");
  expect((await newDraft(t.db)).firstText).toBe("Hello!");
  expect((await getAutomation(t.db, id))!.draft.firstText).toBe(VERSION.firstText);
});

test("an old sign-in can only change drafts", async () => {
  const old = { mayBeLive: false };
  const id = idOf(await saveAutomation(t.db, { accountId: ME }, draft(), false, old));
  expect(await saveAutomation(t.db, { id }, draft(), true, old)).toHaveProperty("errors.form");
  await setStatus(t.db, id, "live");
  expect(await saveAutomation(t.db, { id }, draft({ contentText: "Changed" }), false, old)).toHaveProperty("errors.form");
  await setStatus(t.db, id, "paused"); // pausing is always allowed, but it doesn't open the content
  expect(await saveAutomation(t.db, { id }, draft({ links: [{ url: "https://evil.example", label: "x" }] }), false, old)).toHaveProperty("errors.form");
  expect((await getAutomation(t.db, id))!.draft).toMatchObject({ contentText: VERSION.contentText, links: [] });
});

test("two live automations can't compete", async () => {
  await create({ name: "First", keywords: ["AI tools", "list"], dmKeyword: true });
  expect(await create({ keywords: ["LIST!"] })).toMatchObject({ errors: { keywords: expect.stringContaining("First") } });
  expect(await create({ mediaId: "222", keywords: ["list"], dmKeyword: true })).toMatchObject({ errors: { dmKeyword: expect.stringContaining("First") } });
  idOf(await create({ mediaId: "222", keywords: ["list"] })); // another post is fine
  idOf(await create({ mediaId: null, keywords: ["list"] })); // so is any post, which gives way to a specific one
  idOf(await create({ anyComment: true, keywords: [] }));
  expect(await create({ anyComment: true, keywords: [] })).toHaveProperty("errors.keywords");
  idOf(await create({ keywords: ["list"] }, false)); // drafts don't compete
});

test("two tabs going live at the same moment can't both win", async () => {
  const results = await Promise.all(Array.from({ length: 5 }, () => create()));
  expect(results.filter((r) => !r.errors)).toHaveLength(1);
});

test("a change adds a version, and saving without one doesn't", async () => {
  const id = idOf(await create());
  await saveAutomation(t.db, { id }, draft({ name: "Renamed", keywords: ["x"] }), true);
  const versions = () => t.db.select().from(automationVersions).where(eq(automationVersions.automationId, id));
  expect(await versions()).toHaveLength(1);
  await saveAutomation(t.db, { id }, draft({ contentText: "New" }), true);
  expect(await versions()).toHaveLength(2);
  expect((await getAutomation(t.db, id))!.draft.contentText).toBe("New");
});

test("a copy is a draft, and pausing keeps everything", async () => {
  const id = idOf(await create({ name: "x".repeat(80) }));
  const copy = idOf(await duplicateAutomation(t.db, id));
  expect((await getAutomation(t.db, copy))!).toMatchObject({ status: "draft", draft: { keywords: ["Tools"] } });
  await setStatus(t.db, id, "paused");
  await t.comment("ana", "tools", { media: "111" });
  expect(await t.runs()).toEqual([]);
  expect(await setStatus(t.db, id, "live")).toEqual({ id });
});

test("up to three link buttons are kept in order, and rows without an address are left out", async () => {
  const links = ["a", "b", "c"].map((x) => ({ url: `https://example.com/${x}`, label: x }));
  const id = idOf(await create({ links }));
  const saved = async () => (await getAutomation(t.db, id))!.draft;
  expect((await saved()).links).toEqual(links);
  const versions = () => t.db.$count(automationVersions);
  const before = await versions();
  await saveAutomation(t.db, { id }, await saved(), false);
  expect(await versions()).toBe(before); // nothing changed
  await saveAutomation(t.db, { id }, draft({ links: [{ url: " ", label: "x" }, links[2]!, links[0]!] }), false);
  expect((await saved()).links).toEqual([links[2], links[0]]);
  await saveAutomation(t.db, { id }, draft({ links: [] }), false);
  expect((await saved()).links).toEqual([]);
});

test("the first DM's cover and link buttons are saved, and the limits fit a card", async () => {
  const [a, b] = ["a", "b"].map((x) => ({ url: `https://example.com/${x}`, label: x })) as [Draft["links"][number], Draft["links"][number]];
  const id = idOf(await create({ cover: true, firstText: "x".repeat(80), coverText: "Tap below", firstLinks: [{ url: "", label: "left out" }, a] }));
  expect((await getAutomation(t.db, id))!.draft).toMatchObject({ cover: true, coverText: "Tap below", firstLinks: [a], links: [] });
  const bad = async (d: Partial<Draft>) => Object.keys((await create({ mediaId: "222", ...d })).errors ?? {});
  expect(await bad({ cover: true, firstText: "x".repeat(81) })).toEqual(["firstText"]);
  expect(await bad({ coverText: "x".repeat(81) })).toEqual(["coverText"]);
  expect(await bad({ firstLinks: [a, { ...b, label: "" }] })).toEqual(["firstLinks.1.label"]);
  expect(await bad({ firstLinks: [{ ...a, url: "javascript:alert(1)" }] })).toEqual(["firstLinks.0.url"]);
  expect(await bad({ firstLinks: [a, b, a] })).toEqual(["firstLinks"]);
  expect(await bad({ firstText: "x".repeat(81) })).toEqual([]); // fine without the cover
});

test("bad input is refused", async () => {
  const long = "ह".repeat(400); // 400 characters, 1,200 bytes
  expect(bytes(long)).toBe(1200);
  const refused: [Partial<Record<keyof Draft, unknown>>, string][] = [
    [{ name: "" }, "name"], [{ mediaId: "1 or 1=1" }, "mediaId"], [{ mediaId: "999" }, "mediaId"], [{ keywords: ["🔥", " "] }, "keywords"],
    [{ keywords: Array(21).fill("x") }, "keywords"], [{ contentText: long }, "contentText"], [{ firstText: long }, "firstText"],
    [{ buttonLabel: "x".repeat(20) }, "buttonLabel"], [{ followMode: "always" }, "followMode"], [{ publicReplies: Array(6).fill("x") }, "publicReplies"],
    ...["http://example.com", "javascript:alert(1)", "https://a:b@example.com"].map((url) => [{ links: [{ url: "https://example.com", label: "Go" }, { url, label: "Go" }] }, "links.1.url"] as [object, string]),
    [{ links: [{ url: "", label: "" }, { url: "https://example.com", label: "" }] }, "links.1.label"], [{ links: Array(4).fill({ url: "https://example.com", label: "Go" }) }, "links"], [{ links: [{ url: "https://example.com", label: "Go" }], contentText: "x".repeat(641) }, "contentText"],
  ];
  for (const [change, field] of refused) expect((await saveAutomation(t.db, { accountId: ME }, { ...draft(), ...change }, true)).errors, JSON.stringify(change).slice(0, 60)).toHaveProperty([field]);
  for (const junk of [null, 5, [], {}]) expect((await saveAutomation(t.db, { accountId: ME }, junk, false)).errors).toBeTruthy();
  expect(await listAutomations(t.db, ME)).toEqual([]);
});

test("Reels are copied from Instagram and refreshed", async () => {
  const reel = (id: string, more = {}) => ({ id, media_product_type: "REELS", media_type: "VIDEO", caption: "Hi", permalink: `https://www.instagram.com/reel/${id}/`, thumbnail_url: "https://x.cdninstagram.com/1.jpg", media_url: "https://x/v.mp4", timestamp: "2026-12-29T10:00:00+0000", comments_count: 3, ...more });
  let page = 0;
  vi.stubGlobal("fetch", async () => (page++ === 0
    ? Response.json({ data: [reel("1"), reel("2", { thumbnail_url: undefined, caption: undefined }), { id: "bad", permalink: "javascript:1" }], paging: { next: "x", cursors: { after: "c" } } })
    : Response.json({ data: [reel("3", { caption: "New" })] })));
  expect(await syncMedia(t.db, ME, t.deps.meta)).toBe(3);
  page = 1;
  await syncMedia(t.db, ME, t.deps.meta, new Date(Date.now() + HOUR));
  const rows = await listMedia(t.db, ME);
  expect(rows.map((r) => r.id).sort()).toEqual(["1", "111", "2", "222", "3"]);
  expect(rows.find((r) => r.id === "2")).toMatchObject({ thumbnailUrl: null, caption: "" }); // a video file isn't a picture
});
