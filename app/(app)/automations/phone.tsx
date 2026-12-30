import type { ReactNode } from "react";
import type { Draft } from "@/lib/automations";
import { Thumb } from "../thumb";

const Theirs = ({ children }: { children: ReactNode }) => (
  <p className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-[#2370cd] px-3 py-2 break-words text-white">{children}</p>
);
const Ours = ({ text, buttons = [], link }: { text: string; buttons?: string[]; link?: boolean }) => (
  <div className="w-fit max-w-[85%] overflow-hidden rounded-2xl rounded-bl-md bg-raised">
    <p className="px-3 py-2 break-words whitespace-pre-wrap">{text || <span className="text-muted">Your message…</span>}</p>
    {buttons.map((button, i) => <p key={i} className="border-t px-3 py-2 text-center font-medium break-words text-accent-ink">{button || "Button"}{link && <span aria-hidden="true"> ↗</span>}</p>)}
  </div>
);
const Note = ({ children }: { children: ReactNode }) => <p className="py-1 text-center text-[11px] text-muted">{children}</p>;

/** The whole conversation, as the person who commented would see it. */
export function Phone({ draft: d, thumbnailUrl }: { draft: Draft; thumbnailUrl?: string | null }) {
  const word = d.anyComment ? "Love this!" : (d.keywords[0] ?? "KEYWORD");
  const content = <Ours text={d.contentText} buttons={d.links.filter((l) => l.url).map((l) => l.label)} link />;
  return (
    <section aria-label="Preview" className="mx-auto w-full max-w-[320px]">
      <div className="overflow-hidden rounded-[2.2rem] border-[6px] border-raised bg-surface shadow-sm">
        <div className="h-[600px] space-y-2 overflow-y-auto overscroll-contain px-3 py-4 text-[13px] leading-snug" tabIndex={0} role="group" aria-label="Preview of the conversation">
          <Note>Comments</Note>
          <div className="flex gap-3 rounded-xl border p-2.5">
            <Thumb src={thumbnailUrl} className="h-20 w-14 shrink-0 rounded-md" />
            <div className="min-w-0 space-y-2 self-center">
              <p className="break-words"><strong className="font-medium">follower</strong> {word}</p>
              {d.publicReplies.some(Boolean) && <p className="break-words text-muted"><strong className="font-medium">You</strong> {d.publicReplies.find(Boolean)}</p>}
            </div>
          </div>
          <Note>Direct messages</Note>
          <Ours text={d.firstText} buttons={[d.buttonLabel]} />
          <Theirs>{d.buttonLabel || "Button"}</Theirs>
          {d.followMode === "require" && (
            <>
              <Note>Only if they don’t follow you</Note>
              <Ours text={d.followText} buttons={[d.followLabel]} />
              <Theirs>{d.followLabel || "Button"}</Theirs>
              <Note>Once they follow</Note>
            </>
          )}
          {content}
          {d.followMode === "ask" && (
            <>
              <Note>Only if they don’t follow you</Note>
              <Ours text={d.followText} />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
