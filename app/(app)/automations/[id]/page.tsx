import Link from "next/link";
import { notFound } from "next/navigation";
import * as z from "zod";
import { getAutomation } from "@/lib/automations";
import { formatTime } from "@/lib/format";
import { getDaily, getTotals, parseRange } from "@/lib/insights";
import { db, listAccounts, requireOwner } from "@/lib/server";
import { DailyChart } from "../../daily-chart";
import { People } from "../../people";
import { Refresh } from "../../refresh";
import { Extras, Funnel, RangePicker } from "../../stats";
import { Keywords, StatusBadge } from "../../status";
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
      <header className="mb-6 flex flex-wrap items-start gap-4">
        <Thumb src={post?.thumbnailUrl} className="aspect-[9/14] w-16 shrink-0 rounded-md md:w-[72px]" />
        <div className="min-w-0 flex-1 basis-48 space-y-2">
          <h1 className="text-2xl [overflow-wrap:anywhere]">{d.name}</h1>
          <Keywords any={d.anyComment} words={d.keywords} />
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <StatusBadge status={a.status} />
            {accounts.length > 1 && <span translate="no">{accounts.find((x) => x.id === a.accountId)?.label ?? "Disconnected account"}</span>}
            {post ? <a href={post.permalink} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">Open on Instagram</a> : d.mediaId === null ? "Any post" : "No post chosen"}
          </p>
        </div>
        <div className="flex gap-2 max-sm:basis-full">
          <Link href={`/automations/${a.id}/edit`} className="btn max-sm:flex-1">Edit</Link>
          <div><RowActions id={a.id} name={d.name} status={a.status} /></div>
        </div>
      </header>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="max-sm:basis-full"><RangePicker path={`/automations/${a.id}`} days={days} keep={typeof query.state === "string" ? { state: query.state } : undefined} /></div>
        <Refresh at={formatTime(now)} />
      </div>
      <section aria-label="Results" className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card p-4 md:p-5">
            <h2 className="mb-4 text-sm font-medium">How far people got</h2>
            <Funnel t={totals} showFollow={d.followMode === "require"} showClick={d.links.length > 0 || totals.clicked > 0} />
          </div>
          <div className="card p-4 md:p-5"><DailyChart days={daily} /></div>
        </div>
        <Extras t={totals} />
      </section>

      <h2 className="mt-8 text-base">People</h2>
      <p className="mt-1 mb-4 max-w-2xl text-sm text-muted">Everyone who ever started this automation, newest first. “New follower” means they followed after your DM asked them to. Followers are checked again for 30 days.</p>
      <People scope={only} path={`/automations/${a.id}`} query={query} keep={{ days: String(days) }} />
    </>
  );
}
