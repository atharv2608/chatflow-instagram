import Link from "next/link";
import { formatNumber } from "@/lib/format";
import { countRuns, isRunFilter, listRuns, type RunFilter, type Scope } from "@/lib/insights";
import { db, requireOwner } from "@/lib/server";
import { FOLLOW_LABELS, RunsTable, STATE_LABELS } from "./runs-table";
import { Empty } from "./status";

/** Who they are, then how far they got. */
const FILTERS: [RunFilter | "all", string][][] = [[
  ["all", "Everyone"],
  ["new_follower", "New followers"],
  ["following", FOLLOW_LABELS.following[0]],
  ["unfollowed", FOLLOW_LABELS.unfollowed[0]],
  ["missed", "Missed by Instagram"],
], [
  ...(["follow", "sent", "delivered", "clicked", "waiting", "failed"] as const).map((s): [RunFilter, string] => [s, STATE_LABELS[s][0]]),
]];

/** The list of people with its filters and pages. `keep` is what else is in the address. */
export async function People({ scope, path, query, keep, showAutomation }: {
  scope: Scope; path: string; query: Record<string, string | string[] | undefined>; keep?: Record<string, string>; showAutomation?: boolean;
}) {
  await requireOwner();
  const filter = isRunFilter(query.state) ? query.state : undefined;
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(query.page)) || 1));
  const counts = await countRuns(db, scope);
  const { rows, more } = await listRuns(db, scope, new Date(), { filter, page });
  const href = (f: RunFilter | "all" | undefined, p = 1) => ({ pathname: path, query: { ...keep, ...(f && f !== "all" && { state: f }), ...(p > 1 && { page: p }) } });

  if (!counts.all)
    return (
      <div className="card"><Empty title="Nobody yet" text="When someone comments a keyword, they appear here." /></div>
    );
  return (
    <>
      <nav aria-label="Filter people" className="mb-3 space-y-0.5">
        {FILTERS.map((row, i) => (
          <div key={i} className="flex flex-wrap gap-1 empty:hidden">
            {row.filter(([f]) => counts[f] || f === filter).map(([f, label]) => (
              <Link key={f} href={href(f)} scroll={false} aria-current={f === (filter ?? "all") ? "page" : undefined} className="chip">
                {label} <span className="font-normal tabular-nums">{formatNumber(counts[f])}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
      {rows.length ? <div className="card"><RunsTable rows={rows} showAutomation={showAutomation} /></div> : <p className="py-10 text-center text-sm text-muted">Nobody here. Try another filter.</p>}
      {(more || page > 1) && (
        <nav aria-label="Pages" className="mt-4 flex justify-between">
          {page > 1 ? <Link href={href(filter, page - 1)} className="btn">Newer</Link> : <span />}
          {more && <Link href={href(filter, page + 1)} className="btn">Older</Link>}
        </nav>
      )}
    </>
  );
}
