"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { duplicateAutomation, type Draft, getAutomation, saveAutomation, type Saved, setStatus } from "@/lib/automations";
import { listMedia, syncMedia } from "@/lib/media";
import { safeError } from "@/lib/meta";
import { db, meta, requireOwner, SIGN_IN_AGAIN, signedInRecently } from "@/lib/server";

// Server Actions are public endpoints: each one checks the session and its input itself.
const uuid = z.uuid();

export async function save(id: string | null, draft: Draft, goLive: boolean): Promise<Saved> {
  const session = await requireOwner();
  const target = uuid.nullable().parse(id);
  // Changing what a live automation says is as sensitive as going live.
  if (!signedInRecently(session) && (goLive || (target && (await getAutomation(db, target))?.status === "live")))
    return { errors: { form: SIGN_IN_AGAIN } };
  const result = await saveAutomation(db, target, draft, goLive === true);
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

export async function refreshMedia() {
  await requireOwner();
  if (!meta) return { error: "This copy of ChatFlow isn’t connected to Instagram, so it shows the last saved list." };
  try {
    await syncMedia(db, meta);
    return { media: await listMedia(db) };
  } catch (e) {
    console.error("media:", safeError(e));
    return { error: "Instagram didn’t answer. Try again in a minute." };
  }
}
