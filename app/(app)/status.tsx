import type { ReactNode } from "react";
import type { Status } from "@/lib/automations";

const LOOK: Record<Status, [label: string, tone: string, dot: string]> = {
  live: ["Live", "text-good", "bg-current"],
  paused: ["Paused", "text-warn", "bg-current"],
  draft: ["Draft", "text-muted", "border-2 border-current"],
  archived: ["Archived", "text-muted", "border-2 border-current"],
};

export function StatusBadge({ status }: { status: Status }) {
  const [label, tone, dot] = LOOK[status];
  return <span className="badge text-ink"><span aria-hidden="true" className={`size-2 rounded-full ${tone} ${dot}`} />{label}</span>;
}

/** The words that start an automation. `short` keeps to one line: the first two, and how many more there are. */
export function Keywords({ any, words, short }: { any: boolean; words: string[]; short?: boolean }) {
  if (!any && !words.length) return <p className="text-sm text-muted">No keywords yet</p>;
  const more = short ? words.length - 2 : 0;
  return (
    <ul aria-label="Keywords" className={`flex items-center gap-1.5 ${short ? "" : "flex-wrap"}`}>
      {any ? <li className="tag">Any comment</li> : (short ? words.slice(0, 2) : words).map((w) => <li key={w} className="tag">{w}</li>)}
      {!any && more > 0 && <li className="shrink-0 text-[13px] text-muted">+{more}<span className="sr-only"> more</span></li>}
    </ul>
  );
}

export const Empty = ({ title, text, children }: { title: string; text: ReactNode; children?: ReactNode }) => (
  <div className="px-6 py-16 text-center">
    <h2 className="text-base">{title}</h2>
    <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{text}</p>
    {children && <div className="mt-5">{children}</div>}
  </div>
);
