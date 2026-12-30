import { connection } from "next/server";
import { KEEP_DAYS } from "@/lib/privacy";
import { listAccounts } from "@/lib/server";
import { Logo } from "../icons";

export const metadata = { title: "Privacy Policy", description: "What ChatFlow keeps when you comment on or message the Instagram account that uses it." };

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-8 space-y-3 border-t pt-6"><h2 className="text-lg">{title}</h2>{children}</section>
);
const list = "list-disc space-y-1.5 pl-5";

export default async function PrivacyPage() {
  await connection(); // the names can change after a build
  const names = (await listAccounts().catch(() => [])).flatMap((a) => a.username ?? []);
  const name = names.length === 1 ? names[0] : null;
  const link = "text-accent-ink underline underline-offset-2";
  const profiles = new Intl.ListFormat("en").formatToParts(names).map((p, i) =>
    p.type === "element" ? <a key={i} href={`https://www.instagram.com/${p.value}/`} className={link}>@{p.value}</a> : p.value,
  );
  return (
    <main className="mx-auto max-w-[65ch] px-6 py-12 leading-[1.65]">
      <p className="mb-10 flex items-center gap-2.5 text-lg font-semibold"><Logo />ChatFlow</p>
      <h1 className="text-3xl">Privacy Policy</h1>
      <p className="mt-2 text-sm text-muted">Last updated 30 December 2026</p>
      <p className="mt-6">
        ChatFlow is a private tool run by the owner of the Instagram {names.length > 1 ? "accounts" : "account"}{" "}
        {names.length ? profiles : "that messaged you"}. When you comment a keyword on one of {names.length > 1 ? "their" : "that account’s"} posts, or send it as a message, ChatFlow replies with what the post promised. This page explains what it keeps about you.
      </p>

      <Part title="What is kept">
        <ul className={list}>
          <li>Your Instagram username, and the ID Instagram gives the account for you.</li>
          <li>The ID of your comment or message, but not what you wrote.</li>
          <li>When you started, tapped a button, received the content and opened its link.</li>
          <li>Whether you followed {name ? `@${name}` : "the account"} when ChatFlow checked, and whether you still did when it checked again in the 30 days after, because some content is for followers.</li>
        </ul>
        <p>Your comments and messages are read only to look for the keyword, and are not saved by ChatFlow. They stay on Instagram as usual.</p>
      </Part>

      <Part title="What it is used for">
        <p>Only to send you what you asked for, to avoid messaging you twice, and to count how many people each post helped and how many stay followers. It is never sold, used for advertising or used to train AI.</p>
      </Part>

      <Part title="Who else handles it">
        <ul className={list}>
          <li>Meta, which runs Instagram and delivers the messages.</li>
          <li>Vercel, which runs the app. Like most hosts, it keeps short-lived technical logs, which can include your IP address if you open a link.</li>
          <li>Supabase, which stores the database.</li>
        </ul>
      </Part>

      <Part title="How long it is kept">
        <p>{KEEP_DAYS} days after your last activity, your username and all Instagram IDs are removed automatically. What stays is the times above and a random code, with nothing that says they were yours. The code keeps old buttons working: if you tap one later, you count as active again.</p>
      </Part>

      <Part title="Ask for your data, or have it deleted">
        <p>
          Send a message to {name ? <a href={`https://ig.me/m/${name}`} className={link}>@{name} on Instagram</a> : "the account that messaged you, on Instagram,"} that says “Delete my data” or
          “Show my data”. It is done within 30 days, usually much sooner, and removes the same things straight away. Your messages on Instagram itself are not affected; you can delete those in the Instagram app.
        </p>
      </Part>

      <Part title="Changes">
        <p>If this policy changes, the new version appears on this page with a new date.</p>
      </Part>
    </main>
  );
}
