import Link from "next/link";
import { notFound } from "next/navigation";
import * as z from "zod";
import { getAutomation } from "@/lib/automations";
import { getDaily, getTotals, listRuns, parseRange } from "@/lib/insights";
import { db, listAccounts, requireOwner } from "@/lib/server";
import { DailyChart } from "../../daily-chart";
import { RunsTable } from "../../runs-table";
import { Funnel, RangePicker } from "../../stats";
import { StatusBadge } from "../../status";
import { Thumb } from "../../thumb";
import { RowActions } from "../row-actions";

export const metadata = { title: "Automation" };

export default async function AutomationPage({ params, searchParams }: PageProps<"/automations/[id]">) {
  await requireOwner();
  const id = z.uuid().safeParse((await params).id);
  const a = id.success ? await getAutomation(db, id.data) : null;
  if (!a) notFound();
  const days = parseRange((await searchParams).days);
  const now = new Date();
  const only = { automationId: a.id };
  const totals = await getTotals(db, only, days, now);
  const daily = await getDaily(db, only, days, now);
  const { rows, more } = await listRuns(db, only, now);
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

      <div className="mb-3"><RangePicker path={`/automations/${a.id}`} days={days} /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-medium">How far people got</h2>
          <Funnel t={totals} showFollow={d.followMode === "require"} showClick={Boolean(d.linkUrl) || totals.clicked > 0} />
        </section>
        <section className="card p-5"><DailyChart days={daily} /></section>
      </div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">People</h2>
      {rows.length ? <RunsTable rows={rows} /> : <p className="card px-6 py-10 text-center text-sm text-muted">Nobody has started this one yet.</p>}
      {more && <p className="mt-3 text-sm text-muted">Showing the newest 50. <Link href="/activity" className="underline underline-offset-2">See everyone in Activity</Link></p>}
    </>
  );
}
