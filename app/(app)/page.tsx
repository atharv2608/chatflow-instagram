import Link from "next/link";
import { formatNumber, formatRate, formatTime } from "@/lib/format";
import { getDaily, getHealth, getTop, getTotals, parseRange } from "@/lib/insights";
import { currentAccount, db, instagram, requireOwner } from "@/lib/server";
import { Attention } from "./attention";
import { DailyChart } from "./daily-chart";
import { PageHead } from "./page-head";
import { Extras, RangePicker, Tiles } from "./stats";
import { Empty, StatusBadge } from "./status";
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
      <PageHead title="Home" at={formatTime(now)}><RangePicker path="/" days={days} /></PageHead>
      <Attention health={health} connected={instagram !== null} />
      <section aria-label="Results" className="space-y-4">
        <Tiles t={totals} />
        <div className="card p-4 md:p-5">
          {totals.started ? <DailyChart days={daily} /> : (
            <Empty title="Quiet so far" text={`Nobody has started an automation in the last ${days} days.`}><Link href="/automations" className="btn">Go to Automations</Link></Empty>
          )}
        </div>
        <Extras t={totals} />
      </section>
      {top.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-base">Top automations</h2>
          <ol className="card divide-y">
            {top.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <Thumb src={a.thumbnailUrl} className="h-12 w-9 shrink-0 rounded" />
                <div className="min-w-0 flex-1">
                  <Link href={`/automations/${a.id}`} className="block truncate font-medium hover:underline">{a.name}</Link>
                  <p className="truncate text-muted">{a.anyComment ? "Any comment" : a.keywords.join(", ")}</p>
                </div>
                {a.status !== "live" && <StatusBadge status={a.status} />}
                <p className="text-right whitespace-nowrap text-muted tabular-nums"><strong className="font-semibold text-ink">{formatNumber(a.delivered)}</strong> delivered<span className="block text-xs">{formatRate(a.delivered, a.started)} of started</span></p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
