import Link from "next/link";
import { formatNumber, formatRate, formatTime } from "@/lib/format";
import { getDaily, getHealth, getTop, getTotals, parseRange } from "@/lib/insights";
import { currentAccount, db, instagram, requireOwner } from "@/lib/server";
import { Attention } from "./attention";
import { DailyChart } from "./daily-chart";
import { Refresh } from "./refresh";
import { Missed, RangePicker, Tiles } from "./stats";
import { StatusBadge } from "./status";
import { Thumb } from "./thumb";

export const metadata = { title: "Home" };

export default async function HomePage({ searchParams }: PageProps<"/">) {
  await requireOwner();
  const days = parseRange((await searchParams).days);
  const now = new Date();
  const { id: accountId } = await currentAccount();
  const health = await getHealth(db, accountId, now);
  const totals = await getTotals(db, { accountId }, days, now);
  const daily = await getDaily(db, { accountId }, days, now);
  const top = await getTop(db, accountId, days, now);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Home</h1>
        <div className="flex flex-wrap items-center gap-3"><RangePicker path="/" days={days} /><Refresh at={formatTime(now)} /></div>
      </div>
      <Attention health={health} connected={instagram !== null} />
      <Tiles t={totals} />
      <div className="card mt-3 p-4"><Missed t={totals} /></div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="card p-5"><DailyChart days={daily} /></section>
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-medium">Top automations</h2>
          {top.length ? (
            <ol className="divide-y">
              {top.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <Thumb src={a.thumbnailUrl} className="h-11 w-8 shrink-0 rounded" />
                  <Link href={`/automations/${a.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{a.name}</Link>
                  {a.status !== "live" && <StatusBadge status={a.status} />}
                  <span className="text-right whitespace-nowrap tabular-nums">{formatNumber(a.delivered)} <span className="text-muted">delivered ({formatRate(a.delivered, a.started)})</span></span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="py-8 text-center text-sm text-muted">
              <p className="mb-4">Nobody has started an automation in the last {days} days.</p>
              <Link href="/automations" className="btn">Go to Automations</Link>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
