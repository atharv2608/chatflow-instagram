import type { ReactNode } from "react";
import type { Draft } from "@/lib/automations";
import { Thumb } from "../thumb";

const Theirs = ({ children }: { children: ReactNode }) => (
  <p className="ml-auto w-fit max-w-[80%] rounded-2xl bg-accent px-3 py-2 break-words text-on-accent">{children}</p>
);
const Ours = ({ text, button, links = [], card }: { text: string; button?: string; links?: Draft["links"]; card?: { picture?: string | null; line: string } }) => (
  <div className={`max-w-[85%] overflow-hidden rounded-2xl bg-raised ${card ? "" : "w-fit"}`}>
    {card && <Thumb src={card.picture} className="aspect-square w-full border-b" />}
    <p className={`px-3 pt-2 break-words whitespace-pre-wrap ${card ? "font-semibold" : ""} ${card?.line ? "" : "pb-2"}`}>{text || <span className="text-muted">Your message…</span>}</p>
    {card?.line && <p className="px-3 pt-0.5 pb-2 break-words text-muted">{card.line}</p>}
    {button !== undefined && <p className="border-t px-3 py-2 text-center font-medium break-words">{button || "Button"}</p>}
    {links.filter((l) => l.url).map((l, i) => <p key={i} className="border-t px-3 py-2 text-center font-medium break-words">{l.label || "Button"}<span aria-hidden="true"> ↗</span></p>)}
  </div>
);
const Note = ({ children }: { children: ReactNode }) => <p className="py-1 text-center text-xs text-muted">{children}</p>;

/** The whole conversation, as the person who commented would see it. */
export function Phone({ draft: d, thumbnailUrl }: { draft: Draft; thumbnailUrl?: string | null }) {
  const word = d.anyComment ? "Love this!" : (d.keywords[0] ?? "KEYWORD");
  const content = <Ours text={d.contentText} links={d.links} />;
  // Beside the form when there's room (see .preview), otherwise opened by the Preview button.
  return (
    <section id="preview" popover="auto" aria-label="Preview" className="preview">
      <div className="overflow-hidden rounded-lg border bg-surface">
        <p aria-hidden="true" className="border-b px-4 py-2.5 text-sm font-medium">Preview</p>
        <div className="h-[min(600px,72dvh)] space-y-2 overflow-y-auto overscroll-contain px-3 py-4 text-[13px] leading-snug" tabIndex={0} role="group" aria-label="Preview of the conversation">
          <Note>Comments</Note>
          <div className="flex gap-3 rounded-md border p-2.5">
            <Thumb src={thumbnailUrl} className="h-20 w-14 shrink-0 rounded" />
            <div className="min-w-0 space-y-1 self-center">
              <p className="break-words"><strong className="font-semibold">follower</strong> {word}</p>
              {d.publicReplies.some(Boolean) && <p className="break-words text-muted"><strong className="font-semibold">You</strong> {d.publicReplies.find(Boolean)}</p>}
            </div>
          </div>
          <Note>Direct messages</Note>
          <Ours text={d.firstText} button={d.buttonLabel} links={d.firstLinks} card={d.cover ? { picture: thumbnailUrl, line: d.coverText } : undefined} />
          <Theirs>{d.buttonLabel || "Button"}</Theirs>
          {d.followMode === "require" && (
            <>
              <Note>Only if they don’t follow you</Note>
              <Ours text={d.followText} button={d.followLabel} />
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
