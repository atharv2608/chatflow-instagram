import { notFound } from "next/navigation";
import * as z from "zod";
import { getAutomation } from "@/lib/automations";
import { listMedia, mediaAge } from "@/lib/media";
import { db, meta, requireOwner } from "@/lib/server";
import { Editor } from "../../editor";

export const metadata = { title: "Edit Automation" };

export default async function EditAutomationPage({ params }: PageProps<"/automations/[id]/edit">) {
  await requireOwner();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getAutomation(db, id.data) : null;
  if (!found) notFound();
  const posts = await listMedia(db);
  return <Editor key={found.id} id={found.id} status={found.status} initial={found.draft} posts={posts} stale={meta !== null && (await mediaAge(db)) > 3_600_000} />;
}
