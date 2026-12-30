import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import type { listRuns, RunState } from "@/lib/insights";
import { explain } from "@/lib/reasons";
import { type IconName, Icon } from "../icons";
import { ActionButton } from "./action-button";
import { retry } from "./activity/actions";

export const STATE_LABELS: Record<RunState, [label: string, icon: IconName, color: string]> = {
  clicked: ["Clicked the link", "check", "text-good"],
  delivered: ["Delivered", "check", "text-good"],
  follow: ["Asked to follow", "more", "text-muted"],
  sent: ["Waiting for a tap", "more", "text-muted"],
  waiting: ["In the queue", "more", "text-muted"],
  failed: ["Failed", "warning", "text-bad"],
};

export const FOLLOW_LABELS = {
  new_follower: ["New follower", "check", "text-good"],
  following: ["Already following", "check", "text-muted"],
  unfollowed: ["Unfollowed", "close", "text-bad"],
  not_yet: ["Not following yet", "more", "text-muted"],
} satisfies Record<string, [label: string, icon: IconName, color: string]>;

type Row = Awaited<ReturnType<typeof listRuns>>["rows"][number];

function Follow({ r }: { r: Row }) {
  if (!r.follow) return <span className="text-muted">{r.tappedAt ? "Not checked" : "Not known yet"}</span>;
  const [label, icon, color] = FOLLOW_LABELS[r.follow];
  return (
    <>
      <span className="flex items-center gap-1.5"><span className={color}><Icon name={icon} size={15} /></span>{label}</span>
      {r.followedAt && <span className="block text-xs whitespace-nowrap text-muted">{r.unfollowedAt ? `Noticed ${formatDateTime(r.unfollowedAt)}` : `Confirmed ${formatDateTime(r.followedAt)}`}</span>}
      {r.followUnknown && <span className="block text-xs text-muted">Couldn’t check last time</span>}
    </>
  );
}

export function RunsTable({ rows, showAutomation }: { rows: Row[]; showAutomation?: boolean }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted">
          <tr className="border-b [&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
            <th scope="col">Person</th>
            {showAutomation && <th scope="col" className="hidden md:table-cell">Automation</th>}
            <th scope="col" className="hidden sm:table-cell">Follower</th>
            <th scope="col">Progress</th>
            <th scope="col" className="hidden lg:table-cell">Started</th>
            <th scope="col"><span className="sr-only">Retry</span></th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => {
            const [label, icon, color] = STATE_LABELS[r.state];
            return (
              <tr key={r.id} className="align-top [&>td]:px-4 [&>td]:py-3">
                <td><span className="font-medium break-all">{r.username ? <a href={`https://www.instagram.com/${encodeURIComponent(r.username)}/`} target="_blank" rel="noopener noreferrer" translate="no" className="hover:underline">@{r.username}</a> : r.personId.startsWith("gone:") ? "Name removed" : `ID ${r.personId}`}</span><span className="block text-xs text-muted">{r.source === "dm" ? "Sent a DM" : r.missed ? "Commented · Missed by Instagram" : "Commented"}</span></td>
                {showAutomation && <td className="hidden md:table-cell"><Link href={`/automations/${r.automationId}`} className="hover:underline">{r.automation}</Link></td>}
                <td className="hidden sm:table-cell"><Follow r={r} /></td>
                <td>
                  <span className="flex items-center gap-1.5"><span className={color}><Icon name={icon} size={15} /></span>{label}</span>
                  {r.state === "failed" && <span className="mt-1 block max-w-md text-muted">{explain(r.failReason)}</span>}
                  {r.follow && <span className="mt-2 block text-xs sm:hidden"><Follow r={r} /></span>}
                </td>
                <td className="hidden whitespace-nowrap text-muted lg:table-cell">{formatDateTime(r.startedAt)}</td>
                <td className="text-right">{r.canRetry && <ActionButton action={retry.bind(null, r.id)} className="btn px-3 py-1.5">Retry</ActionButton>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
