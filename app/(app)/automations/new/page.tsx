import type { Draft } from "@/lib/automations";
import { listMedia, mediaAge } from "@/lib/media";
import { db, meta, requireOwner } from "@/lib/server";
import { Editor } from "../editor";

export const metadata = { title: "New Automation" };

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
  const posts = await listMedia(db);
  return <Editor id={null} status="draft" initial={STARTER} posts={posts} stale={meta !== null && (await mediaAge(db)) > 3_600_000} />;
}
