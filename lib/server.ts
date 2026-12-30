import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import postgres from "postgres";
import { cache } from "react";
import * as z from "zod";
import { authEnv, createAuth } from "./auth";
import * as schema from "./schema";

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
