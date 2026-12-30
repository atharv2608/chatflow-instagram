import "server-only";
import { send } from "@vercel/queue";
import { drizzle } from "drizzle-orm/postgres-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import postgres from "postgres";
import { cache } from "react";
import * as z from "zod";
import { authEnv, createAuth } from "./auth";
import { metaClient, safeError } from "./meta";
import * as schema from "./schema";
import type { Deps } from "./worker";

const env = authEnv
  .extend({ DATABASE_URL: z.url(), DATABASE_CA_CERT: z.string().includes("BEGIN CERTIFICATE") })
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

// Enough to read the Reels, but not to receive or send.
const reader = z
  .object({ IG_ACCESS_TOKEN: z.string().min(1), IG_ACCOUNT_ID: z.string().regex(/^\d+$/), META_APP_SECRET: z.string().min(1) })
  .safeParse(process.env);
export const meta = reader.success
  ? metaClient({
      url: "https://graph.facebook.com/v27.0",
      token: reader.data.IG_ACCESS_TOKEN,
      secret: reader.data.META_APP_SECRET,
      accountId: reader.data.IG_ACCOUNT_ID,
    })
  : null;

// Left out of every environment until launch. Without all of them the webhook answers 404 and the worker does nothing.
const instagramEnv = z
  .object({
    IG_ACCESS_TOKEN: z.string().min(1),
    IG_ACCOUNT_ID: z.string().regex(/^\d+$/),
    IG_TOKEN_VERSION: z.coerce.number().int().positive(), // raise it with every new token
    META_APP_SECRET: z.string().min(1),
    WEBHOOK_VERIFY_TOKEN: z.string().min(16),
  })
  .safeParse(process.env);
export const instagram = instagramEnv.success ? instagramEnv.data : null;

export const workerDeps: Deps | null = instagram && meta && {
  db,
  appUrl: env.BETTER_AUTH_URL,
  tokenVersion: instagram.IG_TOKEN_VERSION,
  meta,
};

/** Asks Vercel Queues to run the worker. The message is only a nudge: all the work is in Postgres. */
export async function wake(delayMs = 0) {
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
