"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { duplicateAutomation, type Draft, saveAutomation, type Saved, setStatus, SIGN_IN_AGAIN } from "@/lib/automations";
import { listMedia, syncMedia } from "@/lib/media";
import { safeError } from "@/lib/meta";
import { accounts, db, ownAccount, requireOwner, signedInRecently } from "@/lib/server";

// Server Actions are public endpoints: each one checks the session and its input itself.
const uuid = z.uuid();

export async function save(target: { accountId: string } | { id: string }, draft: Draft, goLive: boolean): Promise<Saved> {
  const session = await requireOwner();
  if ("accountId" in target && !target.accountId) return { errors: { form: "Connect an Instagram account first. The README explains how." } };
  const checked = "id" in target ? { id: uuid.parse(target.id) } : { accountId: ownAccount(target.accountId).id };
  // Changing what a live automation says is as sensitive as going live.
  const result = await saveAutomation(db, checked, draft, goLive === true, { mayBeLive: signedInRecently(session) });
  revalidatePath("/", "layout");
  return result;
}

export async function changeStatus(id: string, status: "live" | "paused" | "archived"): Promise<Saved> {
  const session = await requireOwner();
  const to = z.enum(["live", "paused", "archived"]).parse(status);
  if (to === "live" && !signedInRecently(session)) return { errors: { form: SIGN_IN_AGAIN } };
  const result = await setStatus(db, uuid.parse(id), to);
  revalidatePath("/", "layout");
  return result;
}

export async function duplicate(id: string): Promise<Saved> {
  await requireOwner();
  const result = await duplicateAutomation(db, uuid.parse(id));
  revalidatePath("/automations");
  return result;
}

export async function refreshMedia(accountId: string) {
  await requireOwner();
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return { error: "This account isn’t connected here, so this is the last saved list." };
  try {
    await syncMedia(db, account.id, account.meta);
    return { media: await listMedia(db, account.id) };
  } catch (e) {
    console.error("media:", safeError(e));
    return { error: "Instagram didn’t answer. Try again in a minute." };
  }
}
