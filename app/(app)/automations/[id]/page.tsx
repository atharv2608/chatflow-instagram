import Link from "next/link";
import { notFound } from "next/navigation";
import * as z from "zod";
import { getAutomation } from "@/lib/automations";
import { formatNumber, formatTime } from "@/lib/format";
import { getDaily, getTotals, parseRange } from "@/lib/insights";
import { db, listAccounts, requireOwner } from "@/lib/server";
import { DailyChart } from "../../daily-chart";
import { People } from "../../people";
import { Refresh } from "../../refresh";
import { Funnel, Missed, RangePicker } from "../../stats";
import { StatusBadge } from "../../status";
import { Thumb } from "../../thumb";
import { RowActions } from "../row-actions";

export const metadata = { title: "Automation" };

export default async function AutomationPage({ params, searchParams }: PageProps<"/automations/[id]">) {
  await requireOwner();
  const id = z.uuid().safeParse((await params).id);
  const a = id.success ? await getAutomation(db, id.data) : null;
  if (!a) notFound();
  const query = await searchParams;
  const days = parseRange(query.days);
  const now = new Date();
  const only = { automationId: a.id };
  const totals = await getTotals(db, only, days, now);
  const daily = await getDaily(db, only, days, now);
  const accounts = await listAccounts();
  const { draft: d, post } = a;

  return (
    <>
      <header className="mb-6 flex items-start gap-4">
        <Thumb src={post?.thumbnailUrl} className="h-24 w-16 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold break-words">{d.name}</h1>
          <p className="mt-1 text-sm break-words text-muted">
            {accounts.length > 1 && <span translate="no">{accounts.find((x) => x.id === a.accountId)?.label ?? "Disconnected account"} · </span>}
            {d.anyComment ? "Any comment" : d.keywords.join(", ") || "No keywords yet"} ·{" "}
            {post ? <a href={post.permalink} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Open on Instagram</a> : d.mediaId === null ? "Any post" : "No post chosen"}
          </p>
          <div className="mt-2"><StatusBadge status={a.status} /></div>
        </div>
        <Link href={`/automations/${a.id}/edit`} className="btn">Edit</Link>
        <div><RowActions id={a.id} name={d.name} status={a.status} /></div>
      </header>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <RangePicker path={`/automations/${a.id}`} days={days} keep={typeof query.state === "string" ? { state: query.state } : undefined} />
        <Refresh at={formatTime(now)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-medium">How far people got</h2>
          <Funnel t={totals} showFollow={d.followMode === "require"} showClick={d.links.length > 0 || totals.clicked > 0} />
          {totals.followed > 0 && <p className="mt-4 border-t pt-4 text-sm">Still following: <strong className="font-medium tabular-nums">{formatNumber(totals.followed - totals.unfollowed)} of {formatNumber(totals.followed)}</strong></p>}
          {totals.missed > 0 && <div className="mt-4 border-t pt-4"><Missed t={totals} /></div>}
        </section>
        <section className="card p-5"><DailyChart days={daily} /></section>
      </div>

      <h2 className="mt-8 text-lg font-semibold">People</h2>
      <p className="mt-1 mb-3 text-sm text-muted">Everyone who ever started this automation, newest first. “New follower” means they followed after your DM asked them to. Followers are checked again for 30 days.</p>
      <People scope={only} path={`/automations/${a.id}`} query={query} keep={{ days: String(days) }} />
    </>
  );
}
