import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { vi } from "vitest";
import { type Db, ingest } from "../lib/ingest";
import { metaClient, parseEvents } from "../lib/meta";
import * as schema from "../lib/schema";
import { type Deps, type Lane, tick } from "../lib/worker";

export const ME = "17840000000000000";
export const OTHER = "17849999999999999"; // a second account of the same owner
export const HOUR = 3_600_000;
/** A real Postgres server, for tests that need several connections. Without it they're skipped. */
export const REAL_DB = process.env.TEST_DATABASE_URL;

/** A new, empty database for one test. */
export async function testDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  if (!REAL_DB) {
    const client = new PGlite();
    const db = drizzlePglite(client, { schema });
    await migratePglite(db, { migrationsFolder: "drizzle" });
    return { db: db as unknown as Db, close: () => client.close() };
  }
  const name = `test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(REAL_DB, { max: 1 });
  await admin.unsafe(`create database ${name}`);
  const url = new URL(REAL_DB);
  url.pathname = `/${name}`;
  const client = postgres(url.href, { max: 8, onnotice: () => {} });
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return {
    db: db as unknown as Db,
    close: async () => {
      await client.end();
      await admin.unsafe(`drop database ${name}`);
      await admin.end();
    },
  };
}

type Call = { to: string; text: string; button?: { type: string; payload?: string; url?: string }; buttons?: { title: string; url?: string }[]; card?: { image_url: string; subtitle?: string }; at: number; attempted: string };
type Fault = { status: number; code?: number; subcode?: number; headers?: Record<string, string> } | "timeout" | "sent, then timeout";

/** Behaves like Instagram did in the live test: one private reply per comment, and taps carry the payload. */
export function fakeInstagram(clock: { now: Date }) {
  const state = {
    sent: [] as Call[], // what people actually received
    calls: [] as { path: string; at: number }[],
    follows: new Map<string, boolean | "error">(),
    headers: {} as Record<string, string>,
    username: undefined as string | undefined,
    comments: {} as Record<string, object[]>, // by post, newest first
    posts: [] as object[],
    cover: undefined as string | undefined, // of the post every comment is on
    fault: (_path: string, _text: string): Fault | undefined => undefined,
  };
  const replied = new Set<string>();
  const error = (f: Exclude<Fault, string>) =>
    Response.json(f.code ? { error: { code: f.code, error_subcode: f.subcode, message: "x" } } : {}, { status: f.status, headers: f.headers });

  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    if (url.host !== "graph.test") throw new Error(`Unexpected request to ${url.host}`);
    if (!/^[0-9a-f]{64}$/.test(url.searchParams.get("appsecret_proof") ?? "")) return error({ status: 400, code: 100 });
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const payload = body?.message?.attachment?.payload;
    const template = payload?.elements?.[0] ?? payload;
    const text: string = template?.text ?? template?.title ?? body?.message?.text ?? body?.message ?? "";
    state.calls.push({ path: url.pathname, at: clock.now.getTime() });

    const fault = state.fault(url.pathname, text);
    if (fault === "timeout") throw new DOMException("x", "TimeoutError");
    if (fault && typeof fault === "object") return error(fault);

    const [, id, edge] = url.pathname.split("/");
    if (!body && (edge === "comments" || edge === "media")) {
      const all = edge === "media" ? state.posts : (state.comments[id!] ?? []);
      const from = Number(url.searchParams.get("after"));
      const to = from + Number(url.searchParams.get("limit"));
      return Response.json({ data: all.slice(from, to), paging: { cursors: { after: String(to) }, ...(to < all.length && { next: "x" }) } }, { headers: state.headers });
    }
    if (url.searchParams.get("fields")?.startsWith("media{")) return Response.json({ id, media: { media_type: "VIDEO", media_url: "https://cdn.test/video", thumbnail_url: state.cover } });
    if (!body) {
      const follows = state.follows.get(url.pathname.slice(1)) ?? false;
      return follows === "error" ? error({ status: 400, code: 230 }) : Response.json({ is_user_follow_business: follows, username: state.username }, { headers: state.headers });
    }
    const commentId = body.recipient?.comment_id;
    if (commentId && replied.has(commentId)) return error({ status: 400, code: 100, subcode: 2534025 });
    if (commentId) replied.add(commentId);
    const to = commentId ? `person-of-${commentId}` : (body.recipient?.id ?? `public:${url.pathname.split("/")[1]}`);
    const metaId = `mid-${state.sent.length}`;
    state.sent.push({ to, text, button: template?.buttons[0], buttons: template?.buttons, card: template?.image_url && { image_url: template.image_url, subtitle: template.subtitle }, at: clock.now.getTime(), attempted: metaId });
    if (fault === "sent, then timeout") throw new DOMException("x", "TimeoutError");
    return Response.json({ recipient_id: commentId ? undefined : to, message_id: metaId, id: metaId }, { headers: state.headers });
  });
  return state;
}

export type Fake = ReturnType<typeof fakeInstagram>;

export const VERSION = {
  firstText: "Tap below and I'll send you the list.",
  buttonLabel: "Send me the list",
  followText: "Follow me, then tap below.",
  followLabel: "I'm following now",
  contentText: "Here is the list",
};

export async function addAutomation(
  db: Db,
  a: Partial<typeof schema.automations.$inferInsert> = {},
  v: Partial<typeof schema.automationVersions.$inferInsert> = {},
) {
  const [automation] = await db.insert(schema.automations).values({ accountId: ME, name: "Test", status: "live", mediaId: "REEL", keywords: ["TOOLS"], ...a }).returning();
  const [version] = await db.insert(schema.automationVersions).values({ ...VERSION, ...v, automationId: automation!.id }).returning();
  await db.update(schema.automations).set({ versionId: version!.id }).where(eq(schema.automations.id, automation!.id));
  return automation!;
}

/** One connected account. Pass another's setup to add a second account to the same database. */
export async function setup(first?: { db: Db; close: () => Promise<void>; clock: { now: Date }; ig: Fake }, me = ME) {
  const { db, close } = first ?? (await testDb());
  await db.insert(schema.settings).values({ accountId: me, paused: false });
  const clock = first?.clock ?? { now: new Date("2027-01-10T06:00:00Z") };
  const ig = first?.ig ?? fakeInstagram(clock);
  const deps: Deps = {
    db,
    accountId: me,
    appUrl: "https://chatflow.test",
    tokenVersion: 1,
    now: () => clock.now,
    sleep: async () => {},
    meta: metaClient({ url: "https://graph.test", token: "t", secret: "s", accountId: me }),
  };

  let n = me === ME ? 0 : 1000;
  const seconds = () => Math.floor(clock.now.getTime() / 1000);
  const receiveAll = (entry: object[]) => ingest(db, me, parseEvents(JSON.parse(JSON.stringify({ entry })), me, clock.now), clock.now);
  const receive = (entry: object) => receiveAll([entry]);
  const messaging = (from: string, rest: object, to = me) =>
    receive({ id: me, time: clock.now.getTime(), messaging: [{ sender: { id: from }, recipient: { id: to }, timestamp: clock.now.getTime(), ...rest }] });

  return {
    db, close, clock, ig, deps, receive, receiveAll,
    pass: (ms: number) => { clock.now = new Date(clock.now.getTime() + ms); },
    comment: (person: string, text: string, { id = `c${++n}`, media = "REEL", ...from }: Record<string, string> = {}) =>
      receive({ id: me, time: seconds(), changes: [{ field: "comments", value: { id, text, from: { id: person, username: "someone", ...from }, media: { id: media, media_product_type: "REELS" } } }] }),
    tap: (person: string, payload: string, mid = `t${++n}`) => messaging(person, { postback: { mid, title: "x", payload } }),
    dm: (person: string, text: string, mid = `d${++n}`) => messaging(person, { message: { mid, text } }),
    echo: (person: string, text: string) => messaging(me, { message: { mid: `e${++n}`, text, is_echo: true } }, person),
    /** Does everything that's due right now. */
    drain: async (only?: Lane[]) => {
      for (const lane of only ?? (["answers", "first", "public", "answers"] as const)) while ((await tick(deps, lane)) === 0);
    },
    runs: () => db.select().from(schema.runs).where(eq(schema.runs.accountId, me)).orderBy(schema.runs.startedAt),
    messages: () => db.select().from(schema.messages).where(eq(schema.messages.accountId, me)).orderBy(schema.messages.id),
  };
}
