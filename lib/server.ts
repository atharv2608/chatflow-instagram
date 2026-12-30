import "server-only";
import { send } from "@vercel/queue";
import { and, eq, gt, isNotNull, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import postgres from "postgres";
import { cache } from "react";
import * as z from "zod";
import { authEnv, createAuth } from "./auth";
import { checkFollows } from "./follows";
import { metaClient, safeError } from "./meta";
import { cleanUp } from "./privacy";
import * as schema from "./schema";
import { lanes, settings } from "./schema";
import { sweepComments } from "./sweep";
import { work } from "./worker";

const env = authEnv
  .extend({ APP_URL: z.url().optional(), DATABASE_URL: z.url(), DATABASE_CA_CERT: z.string().includes("BEGIN CERTIFICATE") })
  .parse(process.env);

// Supabase's transaction pooler doesn't support prepared statements. It also hangs if a second query is sent before
// the first is answered, so max_pipeline must stay 1. A plain Postgres doesn't show this, so tests won't catch it.
const sql = postgres(env.DATABASE_URL, { prepare: false, max: 1, max_pipeline: 1, ssl: { ca: env.DATABASE_CA_CERT } });

export const db = drizzle(sql, { schema });
export const auth = createAuth(db, env);

/** Call this first in every page, query and Server Action. proxy.ts doesn't check sessions. */
export const requireOwner = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  // Checked again here so that changing OWNER_EMAIL locks out old sessions at once.
  if (session?.user.email !== env.OWNER_EMAIL) redirect("/login");
  return session;
});

/** Going live and resuming need a sign-in from the last day, so a stolen older session can't start sending. */
export const signedInRecently = (session: { session: { createdAt: Date } }) => Date.now() - session.session.createdAt.getTime() < 86_400_000;

/**
 * The Instagram accounts: IG_ACCESS_TOKEN and IG_ACCOUNT_ID, then the same with _2, _3 and so on. This is enough to
 * read their Reels, but not to receive or send.
 */
export const accounts = Object.keys(process.env)
  .flatMap((key) => /^IG_ACCESS_TOKEN(|_\d+)$/.exec(key)?.[1] ?? [])
  .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
  .flatMap((n) => {
    const [token, id, secret] = [process.env[`IG_ACCESS_TOKEN${n}`], process.env[`IG_ACCOUNT_ID${n}`], process.env.META_APP_SECRET];
    if (!token) return [];
    if (secret && /^\d+$/.test(id ?? "")) return [{ id: id!, meta: metaClient({ url: "https://graph.facebook.com/v27.0", token, secret, accountId: id! }) }];
    console.error(`IG_ACCESS_TOKEN${n} is ignored: it needs ${secret ? `IG_ACCOUNT_ID${n}, numbers only` : "META_APP_SECRET"}`);
    return [];
  })
  .filter((a, i, all) => all.findIndex((b) => b.id === a.id) === i);

const COOKIE = "account";
/** The account the owner is looking at. Only for showing pages: a change must name its account, because another tab may have switched. */
export const currentAccount = cache(async () => {
  const id = (await cookies()).get(COOKIE)?.value;
  return accounts.find((a) => a.id === id) ?? accounts[0] ?? { id: "", meta: null }; // "" matches nothing in the database
});
export const chooseAccount = async (id: string) =>
  (await cookies()).set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 31_536_000 });

/** Checks an account ID that came from the browser. */
export function ownAccount(id: unknown) {
  const account = accounts.find((a) => a.id === id);
  if (!account) throw new Error("Unknown account");
  return account;
}

/** The accounts with their names and pictures. A new one has no name until the worker has run once. */
export const listAccounts = cache(async () => {
  const rows = await db.select({ id: settings.accountId, username: settings.username, pictureUrl: settings.pictureUrl, stopped: isNotNull(settings.pauseReason) }).from(settings);
  // Only a stop that waits for the owner. A limit set by Instagram ends by itself.
  const held = await db.select({ id: lanes.accountId }).from(lanes).where(and(gt(lanes.blockedUntil, new Date()), like(lanes.reason, "%failures in a row%")));
  return accounts.map(({ id }, i) => {
    const row = rows.find((r) => r.id === id);
    return { id, username: row?.username ?? null, label: row?.username ?? `Account ${i + 1}`, pictureUrl: row?.pictureUrl ?? null, stopped: Boolean(row?.stopped) || held.some((l) => l.id === id) };
  });
});

// Left out of every environment until launch. Without all of them the webhook answers 404 and the worker does nothing.
const instagramEnv = z
  .object({
    IG_TOKEN_VERSION: z.coerce.number().int().positive(), // raise it with every new token
    META_APP_SECRET: z.string().min(1),
    WEBHOOK_VERIFY_TOKEN: z.string().min(16),
  })
  .safeParse(process.env);
export const instagram = instagramEnv.success && accounts.length ? instagramEnv.data : null;

const profileUntil = new Map<string, number>();
/** Keeps an account's name and picture up to date, once a day. */
async function saveProfile({ id, meta }: (typeof accounts)[number]) {
  if (Date.now() < (profileUntil.get(id) ?? 0)) return;
  const profile = await meta.profile();
  if (profile.username) await db.update(settings).set(profile).where(eq(settings.accountId, id));
  profileUntil.set(id, Date.now() + 86_400_000);
}

/** Sends what's due for every account, then arranges to be called again for the rest. */
export async function runWorker() {
  await cleanUp(db, new Date()).catch((e) => console.error("clean-up:", safeError(e)));
  if (!instagram) return console.log("worker: Instagram isn't connected");
  const appUrl = env.APP_URL ?? env.BETTER_AUTH_URL; // the address in link buttons
  // Side by side, so a long line or a problem in one account doesn't hold up the others.
  const results = await Promise.allSettled(
    accounts.map(async (a) => {
      const next = await work({ db, appUrl, accountId: a.id, meta: a.meta, tokenVersion: instagram.IG_TOKEN_VERSION });
      await saveProfile(a).catch((e) => console.error("profile:", safeError(e)));
      return next;
    }),
  );
  const next = Math.min(...results.map((r) => (r.status === "fulfilled" ? (r.value ?? Infinity) : Infinity)));
  if (next < 3_600_000) await wake(next); // the 15-minute schedule covers anything later
  // Last, so it never holds up a message.
  const found = await Promise.all(
    accounts.map(async (a) => {
      const d = { db, accountId: a.id, meta: a.meta };
      const missed = sweepComments(d).catch((e) => console.error("sweep:", safeError(e)));
      await checkFollows(d).catch((e) => console.error("follows:", safeError(e)));
      return missed;
    }),
  );
  if (found.includes(true)) await wake();
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw new Error(safeError(failed.reason)); // the queue logs this and tries again
}

/** Asks Vercel Queues to run the worker. The message is only a nudge: all the work is in Postgres. */
export async function wake(delayMs = 0) {
  if (process.env.NODE_ENV === "development") {
    // No queue on localhost. instrumentation.ts replaces the schedule.
    setTimeout(() => runWorker().catch((e) => console.error("worker:", safeError(e))), delayMs);
    return;
  }
  if (delayMs === 0) return void (await send("wake", {}));
  // One nudge a minute is enough. It arrives at the end of its minute, so a later request with the same key is never lost.
  const minute = Math.ceil((Date.now() + delayMs) / 60_000);
  await send("wake", {}, { delaySeconds: Math.ceil((minute * 60_000 - Date.now()) / 1000), idempotencyKey: `at-${minute}` });
}

/** For Server Actions: wakes the worker after the response. If that fails, the 15-minute schedule does it. */
export const wakeSoon = () =>
  after(async () => {
    if (instagram) await wake().catch((e) => console.error("wake:", safeError(e)));
  });
