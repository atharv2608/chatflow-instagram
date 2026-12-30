"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { retryRun } from "@/lib/insights";
import { db, instagram, requireOwner, wakeSoon } from "@/lib/server";

export async function retry(id: string): Promise<string | null> {
  await requireOwner();
  if (!instagram) return "Instagram isn’t connected yet, so nothing can be sent.";
  const problem = await retryRun(db, z.string().max(64).parse(id), new Date());
  if (!problem) wakeSoon();
  revalidatePath("/", "layout");
  return problem;
}
