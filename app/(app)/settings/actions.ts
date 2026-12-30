"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { type Errors, saveDefaults, SIGN_IN_AGAIN } from "@/lib/automations";
import { resumeLane } from "@/lib/insights";
import { deletePerson } from "@/lib/privacy";
import { session as sessions, settings } from "@/lib/schema";
import { db, instagram, ownAccount, requireOwner, signedInRecently, wakeSoon } from "@/lib/server";

// The page says which account it showed, because another tab may have switched since. A new account has no row yet.
const change = (accountId: string, set: Partial<typeof settings.$inferInsert>) =>
  db.insert(settings).values({ accountId, ...set }).onConflictDoUpdate({ target: settings.accountId, set });

export async function setPaused(accountId: string, paused: boolean): Promise<string | null> {
  const session = await requireOwner();
  const { id } = ownAccount(accountId);
  const on = z.boolean().parse(paused);
  if (!on) {
    if (!signedInRecently(session)) return SIGN_IN_AGAIN;
    // Otherwise adding the token at launch would start sending with nobody watching.
    if (!instagram) return "Instagram isn’t connected yet, so there’s nothing to turn on.";
  }
  await change(id, { paused: on, pauseReason: null });
  if (!on) wakeSoon();
  revalidatePath("/", "layout");
  return null;
}

export async function setForceAsk(accountId: string, forceAsk: boolean): Promise<string | null> {
  if (!signedInRecently(await requireOwner())) return SIGN_IN_AGAIN; // it changes all of this account's live automations
  await change(ownAccount(accountId).id, { forceAsk: z.boolean().parse(forceAsk) });
  revalidatePath("/", "layout");
  return null;
}

export async function resume(accountId: string, lane: "answers" | "first" | "public"): Promise<string | null> {
  const session = await requireOwner();
  if (!signedInRecently(session)) return SIGN_IN_AGAIN;
  await resumeLane(db, ownAccount(accountId).id, z.enum(["answers", "first", "public"]).parse(lane));
  wakeSoon();
  revalidatePath("/", "layout");
  return null;
}

/** Only fills in new automations. Those still need a recent sign-in to go live. */
export async function saveDefaultTexts(input: unknown): Promise<Errors | null> {
  await requireOwner();
  const problems = await saveDefaults(db, input);
  if (!problems) revalidatePath("/", "layout");
  return problems;
}

/** Returns what happened, in words. */
export async function removePerson(who: string): Promise<string> {
  if (!signedInRecently(await requireOwner())) return SIGN_IN_AGAIN;
  const removed = await deletePerson(db, z.string().max(60).parse(who));
  revalidatePath("/", "layout");
  if (removed === "busy") return "A message to this person is being sent right now. Try again in two minutes.";
  return removed ? "Done. Everything found under that name is removed, and the totals stay the same. If they’ve changed their username, delete the old one too." : "Nobody with that username or ID was found.";
}

export async function signOutOthers(): Promise<string | null> {
  const { session } = await requireOwner();
  await db.delete(sessions).where(and(eq(sessions.userId, session.userId), ne(sessions.id, session.id)));
  revalidatePath("/settings");
  return null;
}
