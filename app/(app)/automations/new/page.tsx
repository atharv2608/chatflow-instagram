import { newDraft } from "@/lib/automations";
import { listMedia, mediaAge } from "@/lib/media";
import { currentAccount, db, requireOwner } from "@/lib/server";
import { Editor } from "../editor";

export const metadata = { title: "New Automation" };
export const unstable_dynamicStaleTime = 0; // never edit a remembered copy: saving it could undo a newer change

export default async function NewAutomationPage() {
  await requireOwner();
  const { id, meta } = await currentAccount();
  const posts = await listMedia(db, id);
  return <Editor key={id} target={{ accountId: id }} accountId={id} status="draft" initial={await newDraft(db)} posts={posts} stale={meta !== null && (await mediaAge(db, id)) > 3_600_000} />;
}
