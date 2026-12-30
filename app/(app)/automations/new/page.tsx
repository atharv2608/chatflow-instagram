import type { Draft } from "@/lib/automations";
import { listMedia, mediaAge } from "@/lib/media";
import { currentAccount, db, requireOwner } from "@/lib/server";
import { Editor } from "../editor";

export const metadata = { title: "New Automation" };
export const unstable_dynamicStaleTime = 0; // never edit a remembered copy: saving it could undo a newer change

const STARTER: Draft = {
  name: "New automation",
  mediaId: "",
  anyComment: false,
  keywords: [],
  excluded: [],
  dmKeyword: false,
  publicReplies: ["Sent! Check your DMs 📩"],
  firstText: "Hey! Tap below and I’ll send it to you.",
  buttonLabel: "Send it to me",
  followMode: "require",
  followText: "Follow me first, then tap below and I’ll send it.",
  followLabel: "I’m following now",
  contentText: "",
  linkUrl: "",
  linkLabel: "Open",
};

export default async function NewAutomationPage() {
  await requireOwner();
  const { id, meta } = await currentAccount();
  const posts = await listMedia(db, id);
  return <Editor key={id} target={{ accountId: id }} accountId={id} status="draft" initial={STARTER} posts={posts} stale={meta !== null && (await mediaAge(db, id)) > 3_600_000} />;
}
