"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { SIGN_IN_AGAIN } from "@/lib/automations";
import { resumeLane } from "@/lib/insights";
import { session as sessions, settings } from "@/lib/schema";
import { db, instagram, requireOwner, signedInRecently, wakeSoon } from "@/lib/server";

export async function setPaused(paused: boolean): Promise<string | null> {
  const session = await requireOwner();
  const on = z.boolean().parse(paused);
  if (!on) {
    if (!signedInRecently(session)) return SIGN_IN_AGAIN;
    // Otherwise adding the token at launch would start sending with nobody watching.
    if (!instagram) return "Instagram isn’t connected yet, so there’s nothing to turn on.";
  }
  await db.update(settings).set({ paused: on, pauseReason: null });
  if (!on) wakeSoon();
  revalidatePath("/", "layout");
  return null;
}

export async function setForceAsk(forceAsk: boolean): Promise<string | null> {
  await requireOwner();
  await db.update(settings).set({ forceAsk: z.boolean().parse(forceAsk) });
  revalidatePath("/", "layout");
  return null;
}

export async function resume(lane: "answers" | "first" | "public"): Promise<string | null> {
  const session = await requireOwner();
  if (!signedInRecently(session)) return SIGN_IN_AGAIN;
  await resumeLane(db, z.enum(["answers", "first", "public"]).parse(lane));
  wakeSoon();
  revalidatePath("/", "layout");
  return null;
}

export async function signOutOthers(): Promise<string | null> {
  const { session } = await requireOwner();
  await db.delete(sessions).where(and(eq(sessions.userId, session.userId), ne(sessions.id, session.id)));
  revalidatePath("/settings");
  return null;
}
