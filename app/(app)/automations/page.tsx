import Link from "next/link";
import { listAutomations } from "@/lib/automations";
import { formatDateTime, formatNumber, formatRate, formatTime } from "@/lib/format";
import { currentAccount, db, requireOwner } from "@/lib/server";
import { Icon } from "../../icons";
import { Refresh } from "../refresh";
import { StatusBadge } from "../status";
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
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Automations</h1>
        <div className="flex flex-wrap items-center gap-3"><Refresh at={formatTime(new Date())} /><Link href="/automations/new" className="btn btn-primary"><Icon name="plus" size={16} />New Automation</Link></div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav aria-label="Filter by status" className="flex gap-1 overflow-x-auto">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <Link key={f} href={{ pathname: "/automations", query: { ...(f !== "all" && { status: f }), ...(query && { q: query }) } }} aria-current={f === filter ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${f === filter ? "bg-accent-soft text-accent-ink" : "text-muted hover:bg-raised hover:text-ink"}`}>
              {FILTERS[f]} <span className="tabular-nums opacity-70">{all.filter((a) => matches(f, a.status)).length}</span>
            </Link>
          ))}
        </nav>
        <form className="w-full sm:ml-auto sm:w-64" role="search">
          {filter !== "all" && <input type="hidden" name="status" value={filter} />}
          <input type="search" name="q" defaultValue={query} aria-label="Search automations" placeholder="Search name or keyword…" autoComplete="off" className="field bg-surface" />
        </form>
      </div>

      {rows.length === 0 ? (
        <div className="card px-6 py-16 text-center">
          <h2 className="font-medium">{all.length ? "Nothing matches" : "No automations yet"}</h2>
          <p className="mx-auto mt-1 mb-5 max-w-sm text-sm text-muted">
            {all.length ? "Try another filter or search." : "Pick a Reel and a keyword. ChatFlow sends your message to everyone who comments it."}
          </p>
          {!all.length && <Link href="/automations/new" className="btn btn-primary">Create Your First Automation</Link>}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b [&>th]:px-3 [&>th]:py-3 [&>th]:font-medium">
                <th scope="col" className="!pl-4">Automation</th>
                <th scope="col">Status</th>
                <th scope="col" className="hidden text-right sm:table-cell">Started</th>
                <th scope="col" className="hidden text-right sm:table-cell">Delivered</th>
                <th scope="col" className="hidden text-right lg:table-cell">Clicked</th>
                <th scope="col" className="hidden lg:table-cell">Last Started</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((a) => (
                <tr key={a.id} className="hover:bg-page [&>td]:px-3 [&>td]:py-3">
                  <td className="!pl-4">
                    <div className="flex items-center gap-3">
                      <Thumb src={a.thumbnailUrl} className="h-14 w-10 shrink-0 rounded-md" />
                      <div className="min-w-0 max-w-[42vw] md:max-w-xs">
                        <Link href={`/automations/${a.id}`} className="block truncate font-medium hover:underline">{a.name}</Link>
                        <p className="truncate text-xs text-muted">
                          {a.anyComment ? "Any comment" : a.keywords.join(", ") || "No keywords yet"} · {a.mediaId === null ? "Any post" : a.mediaId === "" ? "No post chosen" : a.caption?.split("\n")[0] || "Reel"}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="hidden text-right tabular-nums sm:table-cell">{formatNumber(a.started)}</td>
                  <td className="hidden text-right tabular-nums sm:table-cell">{formatNumber(a.delivered)} <span className="text-muted">({formatRate(a.delivered, a.started)})</span></td>
                  <td className="hidden text-right tabular-nums lg:table-cell">{a.hasLink ? formatRate(a.clicked, a.delivered) : <span className="text-muted">No link</span>}</td>
                  <td className="hidden whitespace-nowrap text-muted lg:table-cell">{a.lastRun ? formatDateTime(a.lastRun) : "Never"}</td>
                  <td className="!pr-3 text-right"><RowActions id={a.id} name={a.name} status={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
