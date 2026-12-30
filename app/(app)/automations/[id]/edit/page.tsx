import { notFound } from "next/navigation";
import * as z from "zod";
import { getAutomation } from "@/lib/automations";
import { listMedia, mediaAge } from "@/lib/media";
import { accounts, db, requireOwner } from "@/lib/server";
import { Editor } from "../../editor";

export const metadata = { title: "Edit Automation" };
export const unstable_dynamicStaleTime = 0; // never edit a remembered copy: saving it could undo a newer change

export default async function EditAutomationPage({ params }: PageProps<"/automations/[id]/edit">) {
  await requireOwner();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getAutomation(db, id.data) : null;
  if (!found) notFound();
  const { accountId } = found; // not always the account that's selected
  const posts = await listMedia(db, accountId);
  const connected = accounts.some((a) => a.id === accountId);
  return <Editor key={found.id} target={{ id: found.id }} accountId={accountId} status={found.status} initial={found.draft} posts={posts} stale={connected && (await mediaAge(db, accountId)) > 3_600_000} />;
}
