import Link from "next/link";
import { listAutomations } from "@/lib/automations";
import { formatDateTime, formatNumber, formatRate, formatTime } from "@/lib/format";
import { currentAccount, db, requireOwner } from "@/lib/server";
import { Icon } from "../../icons";
import { PageHead } from "../page-head";
import { Empty, Keywords, StatusBadge } from "../status";
import { Thumb } from "../thumb";
import { RowActions } from "./row-actions";

export const metadata = { title: "Automations" };

const FILTERS = { all: "All", live: "Live", paused: "Paused", draft: "Drafts", archived: "Archived" } as const;
type Filter = keyof typeof FILTERS;

export default async function AutomationsPage({ searchParams }: PageProps<"/automations">) {
  await requireOwner();
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const filter: Filter = typeof params.status === "string" && params.status in FILTERS ? (params.status as Filter) : "all";

  // ponytail: filtered in memory, because one person won't have thousands of automations
  const all = await listAutomations(db, (await currentAccount()).id);
  const matches = (f: Filter, status: string) => (f === "all" ? status !== "archived" : status === f);
  const needle = query.trim().toLowerCase();
  const rows = all.filter((a) => matches(filter, a.status) && (!needle || [a.name, a.caption, ...a.keywords].some((t) => t?.toLowerCase().includes(needle))));

  return (
    <>
      <PageHead title="Automations" at={formatTime(new Date())}><Link href="/automations/new" className="btn btn-primary max-sm:w-full"><Icon name="plus" size={16} />New Automation</Link></PageHead>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <Link key={f} href={{ pathname: "/automations", query: { ...(f !== "all" && { status: f }), ...(query && { q: query }) } }} aria-current={f === filter ? "page" : undefined} className="chip">
              {FILTERS[f]} <span className="font-normal tabular-nums">{all.filter((a) => matches(f, a.status)).length}</span>
            </Link>
          ))}
        </nav>
        <form className="w-full sm:ml-auto sm:w-64" role="search">
          {filter !== "all" && <input type="hidden" name="status" value={filter} />}
          <input type="search" name="q" defaultValue={query} aria-label="Search automations" placeholder="Search name or keyword…" autoComplete="off" className="field" />
        </form>
      </div>

      {rows.length === 0 ? (
        <div className="card"><Empty title={all.length ? "Nothing matches" : "No automations yet"} text={all.length ? "Try another filter or search." : "Pick a Reel and a keyword. ChatFlow sends your message to everyone who comments it."}>
          {!all.length && <Link href="/automations/new" className="btn btn-primary">Create Your First Automation</Link>}
        </Empty></div>
      ) : (
        <ul className="card divide-y">
          {rows.map((a) => (
            <li key={a.id} className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-4 py-3 text-sm first:rounded-t-lg last:rounded-b-lg hover:bg-raised/50 lg:grid-cols-[auto_minmax(0,1fr)_290px_190px_auto]">
              <Thumb src={a.thumbnailUrl} className={`h-16 w-11 rounded ${a.status === "archived" ? "opacity-60" : ""}`} />
              <div className="min-w-0 space-y-1">
                {/* The link covers the whole row. The menu comes later in the page, so it stays on top. */}
                <h2><Link href={`/automations/${a.id}`} className="block truncate after:absolute after:inset-0">{a.name}</Link></h2>
                <Keywords any={a.anyComment} words={a.keywords} short />
                <p className="truncate text-xs text-muted">{a.mediaId === null ? "Any post" : a.mediaId === "" ? "No post chosen" : a.caption?.split("\n")[0] || "Reel"}</p>
              </div>
              <dl className="grid grid-cols-3 gap-3 max-lg:order-1 max-lg:col-span-3 [&_dd]:font-semibold [&_dd]:tabular-nums [&_dt]:text-xs [&_dt]:text-muted">
                <div><dt>Started</dt><dd>{formatNumber(a.started)}</dd></div>
                <div><dt>Delivered</dt><dd>{formatNumber(a.delivered)} <span className="font-normal text-muted">{formatRate(a.delivered, a.started)}</span></dd></div>
                <div><dt>Clicked</dt><dd>{a.hasLink ? formatRate(a.clicked, a.delivered) : <span className="font-normal text-muted">No link</span>}</dd></div>
              </dl>
              <div className="max-lg:order-1 max-lg:col-span-3 max-lg:flex max-lg:items-center max-lg:justify-between"><StatusBadge status={a.status} /><p className="text-xs text-muted">Last started {a.lastRun ? formatDateTime(a.lastRun) : "never"}</p></div>
              <div className="relative"><RowActions id={a.id} name={a.name} status={a.status} /></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
