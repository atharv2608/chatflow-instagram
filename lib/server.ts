import "server-only";
import { send } from "@vercel/queue";
import { drizzle } from "drizzle-orm/postgres-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import postgres from "postgres";
import { cache } from "react";
import * as z from "zod";
import { authEnv, createAuth } from "./auth";
import { metaClient } from "./meta";
import * as schema from "./schema";
import type { Deps } from "./worker";

const env = authEnv
  .extend({ DATABASE_URL: z.url(), DATABASE_CA_CERT: z.string().includes("BEGIN CERTIFICATE") })
  .parse(process.env);

// Supabase's transaction pooler doesn't support prepared statements.
const sql = postgres(env.DATABASE_URL, { prepare: false, max: 1, ssl: { ca: env.DATABASE_CA_CERT } });

export const db = drizzle(sql, { schema });
export const auth = createAuth(db, env);

/** Call this first in every page, query and Server Action. proxy.ts doesn't check sessions. */
export const requireOwner = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  // Checked again here so that changing OWNER_EMAIL locks out old sessions at once.
  if (session?.user.email !== env.OWNER_EMAIL) redirect("/login");
  return session;
});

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

export const workerDeps: Deps | null = instagram && {
  db,
  appUrl: env.BETTER_AUTH_URL,
  tokenVersion: instagram.IG_TOKEN_VERSION,
  meta: metaClient({
    url: "https://graph.facebook.com/v27.0",
    token: instagram.IG_ACCESS_TOKEN,
    secret: instagram.META_APP_SECRET,
    accountId: instagram.IG_ACCOUNT_ID,
  }),
};

/** Asks Vercel Queues to run the worker. The message is only a nudge: all the work is in Postgres. */
export async function wake(delayMs = 0) {
  if (delayMs === 0) return void (await send("wake", {}));
  // One nudge a minute is enough. It arrives at the end of its minute, so a later request with the same key is never lost.
  const minute = Math.ceil((Date.now() + delayMs) / 60_000);
  await send("wake", {}, { delaySeconds: Math.ceil((minute * 60_000 - Date.now()) / 1000), idempotencyKey: `at-${minute}` });
}
