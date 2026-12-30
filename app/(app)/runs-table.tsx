import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import type { listRuns, RunState } from "@/lib/insights";
import { explain } from "@/lib/reasons";
import { type IconName, Icon } from "../icons";
import { ActionButton } from "./action-button";
import { retry } from "./activity/actions";

const quiet = "text-muted", good = "text-good", bad = "text-bad";
export const STATE_LABELS: Record<RunState, [label: string, icon: IconName, tone: string]> = {
  clicked: ["Clicked the link", "link", good],
  delivered: ["Delivered", "check", good],
  follow: ["Asked to follow", "follow", quiet],
  sent: ["Waiting for a tap", "bubble", quiet],
  waiting: ["In the queue", "clock", quiet],
  failed: ["Failed", "warning", bad],
};

export const FOLLOW_LABELS = {
  new_follower: ["New follower", "follow", "text-accent-ink"],
  following: ["Already following", "check", quiet],
  unfollowed: ["Unfollowed", "unfollow", bad],
  not_yet: ["Not following yet", "clock", quiet],
} satisfies Record<string, [label: string, icon: IconName, tone: string]>;

type Row = Awaited<ReturnType<typeof listRuns>>["rows"][number];

const Tag = ({ look: [label, icon, tone] }: { look: [string, IconName, string] }) => <span className="badge"><span className={tone}><Icon name={icon} size={15} /></span>{label}</span>;

function Follow({ r }: { r: Row }) {
  if (!r.follow) return <span className="text-muted">{r.tappedAt ? "Not checked" : "Not known yet"}</span>;
  return (
    <>
      <Tag look={FOLLOW_LABELS[r.follow]} />
      {r.followedAt && <span className="mt-1 block text-xs text-muted">{r.unfollowedAt ? `Noticed ${formatDateTime(r.unfollowedAt)}` : `Confirmed ${formatDateTime(r.followedAt)}`}</span>}
      {r.followUnknown && <span className="mt-1 block text-xs text-muted">Couldn’t check last time</span>}
    </>
  );
}

function Person({ r }: { r: Row }) {
  const gone = r.personId.startsWith("gone:");
  return (
    <>
      <span className="font-medium [overflow-wrap:anywhere]">{r.username ? <a href={`https://www.instagram.com/${encodeURIComponent(r.username)}/`} target="_blank" rel="noopener noreferrer" translate="no" className="hover:underline">@{r.username}</a> : gone ? "Name removed" : `ID ${r.personId}`}</span>
      <span className="block text-xs text-muted">{r.source === "dm" ? "Sent a DM" : r.missed ? "Commented · Missed by Instagram" : "Commented"}<span className="lg:hidden"> · {formatDateTime(r.startedAt)}</span></span>
    </>
  );
}

export function RunsTable({ rows, showAutomation }: { rows: Row[]; showAutomation?: boolean }) {
  return (
    <table className="w-full text-sm max-sm:table-fixed">
      <thead className="text-left text-xs text-muted">
        <tr className="border-b [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium [&>th:first-child]:pl-4 [&>th:last-child]:pr-4">
          <th scope="col" className="max-sm:w-[48%]">Person</th>
          {showAutomation && <th scope="col" className="hidden md:table-cell">Automation</th>}
          <th scope="col" className="hidden sm:table-cell">Follower</th>
          <th scope="col" className="max-lg:pr-4!">Progress</th>
          <th scope="col" className="hidden lg:table-cell">Started</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {rows.map((r) => (
          <tr key={r.id} className="align-top [&>td]:px-3 [&>td]:py-3 [&>td:first-child]:pl-4 [&>td:last-child]:pr-4">
            <td><Person r={r} /></td>
            {showAutomation && <td className="hidden md:table-cell"><Link href={`/automations/${r.automationId}`} className="hover:underline">{r.automation}</Link></td>}
            <td className="hidden sm:table-cell"><Follow r={r} /></td>
            <td className="max-lg:pr-4!">
              <Tag look={STATE_LABELS[r.state]} />
              {r.state === "failed" && <span className="mt-1.5 block max-w-md text-muted">{explain(r.failReason)}</span>}
              {r.canRetry && <div className="mt-2"><ActionButton action={retry.bind(null, r.id)}>Retry</ActionButton></div>}
              {r.follow && <div className="mt-2 sm:hidden"><Follow r={r} /></div>}
            </td>
            <td className="hidden whitespace-nowrap text-muted lg:table-cell">{formatDateTime(r.startedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
