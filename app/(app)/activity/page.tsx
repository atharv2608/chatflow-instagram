import Link from "next/link";
import { isRunState, listRuns, type RunState } from "@/lib/insights";
import { currentAccount, db, requireOwner } from "@/lib/server";
import { RunsTable, STATE_LABELS } from "../runs-table";

export const metadata = { title: "Activity" };

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  await requireOwner();
  const params = await searchParams;
  const state = isRunState(params.state) ? params.state : undefined;
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(params.page)) || 1));
  const { rows, more } = await listRuns(db, { accountId: (await currentAccount()).id }, new Date(), { state, page });
  const href = (s: RunState | undefined, p = 1) => ({ pathname: "/activity", query: { ...(s && { state: s }), ...(p > 1 && { page: p }) } });

  return (
    <>
      <h1 className="text-2xl font-semibold">Activity</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Everyone who started an automation, newest first.</p>
      <nav aria-label="Filter by progress" className="mb-4 flex gap-1 overflow-x-auto">
        {([undefined, ...Object.keys(STATE_LABELS)] as (RunState | undefined)[]).map((s) => (
          <Link key={s ?? "all"} href={href(s)} aria-current={s === state ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${s === state ? "bg-accent-soft text-accent-ink" : "text-muted hover:bg-raised hover:text-ink"}`}>
            {s ? STATE_LABELS[s][0] : "Everyone"}
          </Link>
        ))}
      </nav>
      {rows.length ? <RunsTable rows={rows} showAutomation /> : (
        <div className="card px-6 py-16 text-center">
          <h2 className="font-medium">{state || page > 1 ? "Nobody here" : "No activity yet"}</h2>
          <p className="mt-1 text-sm text-muted">{state || page > 1 ? "Try another filter." : "When someone comments a keyword, they appear here."}</p>
        </div>
      )}
      {(more || page > 1) && (
        <nav aria-label="Pages" className="mt-4 flex justify-between">
          {page > 1 ? <Link href={href(state, page - 1)} className="btn">Newer</Link> : <span />}
          {more && <Link href={href(state, page + 1)} className="btn">Older</Link>}
        </nav>
      )}
    </>
  );
}
