import Link from "next/link";
import { formatNumber, formatRate } from "@/lib/format";
import { type Range, RANGES, type Totals } from "@/lib/insights";

export function RangePicker({ path, days, keep }: { path: string; days: Range; keep?: Record<string, string> }) {
  return (
    <nav aria-label="Time range" className="flex gap-1">
      {RANGES.map((r) => (
        <Link key={r} href={{ pathname: path, query: { ...keep, days: r } }} scroll={false} aria-current={r === days ? "page" : undefined}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${r === days ? "bg-accent-soft text-accent-ink" : "text-muted hover:bg-raised hover:text-ink"}`}>
          {r} days
        </Link>
      ))}
    </nav>
  );
}

export function Tiles({ t }: { t: Totals }) {
  const tiles = [
    { label: "People started", value: formatNumber(t.started), note: "Commented or sent a keyword" },
    { label: "Delivered", value: formatNumber(t.delivered), note: `${formatRate(t.delivered, t.started)} of people who started` },
    { label: "Clicked the link", value: formatNumber(t.clicked), note: t.withLink ? `${formatRate(t.clicked, t.withLink)} of people sent a link` : "No links sent" },
    { label: "Failed", value: formatNumber(t.failed), note: `${formatRate(t.failed, t.started)} of people who started` },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((x) => (
        <div key={x.label} className="card p-4">
          <dt className="text-sm text-muted">{x.label}</dt>
          <dd className="mt-1 text-2xl font-semibold">{x.value}</dd>
          <dd className="mt-0.5 text-xs text-muted">{x.note}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Comments Instagram never told us about, which lib/sweep.ts found. */
export function Missed({ t }: { t: Totals }) {
  return (
    <p className="text-sm">
      Missed by Instagram, found by ChatFlow: <strong className="font-medium tabular-nums">{formatNumber(t.missed)}</strong>
      {t.missed > 0 && <> · Sent a DM: <strong className="font-medium tabular-nums">{formatNumber(t.missedSent)} of {formatNumber(t.missed)}</strong></>}
      <span className="mt-0.5 block text-xs text-muted">Instagram doesn’t notify ChatFlow about every comment, so it also checks your posts about every 15 minutes.</span>
    </p>
  );
}

/** How far people got. Bars share one scale: everyone who started. */
export function Funnel({ t, showFollow, showClick }: { t: Totals; showFollow: boolean; showClick: boolean }) {
  const steps = [
    { label: "Started", n: t.started },
    // Someone who starts with a DM skips the first message, because they already wrote.
    { label: "Got the first DM", n: t.firstDm },
    { label: "Tapped or replied", n: t.tapped },
    ...(showFollow ? [{ label: "Confirmed as a follower", n: t.followed }] : []),
    { label: "Got the content", n: t.delivered },
    ...(showClick ? [{ label: "Clicked the link", n: t.clicked }] : []),
  ];
  return (
    <ol className="space-y-3">
      {steps.map((s) => (
        <li key={s.label} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm sm:grid-cols-[170px_minmax(0,1fr)_90px] sm:items-center">
          <span>{s.label}</span>
          <span className="order-last col-span-2 h-5 sm:order-none sm:col-span-1" aria-hidden="true">
            <span className="block h-full rounded-r bg-accent" style={{ width: `${t.started ? (100 * s.n) / t.started : 0}%`, minWidth: s.n ? 2 : 0 }} />
          </span>
          <span className="text-right tabular-nums"><strong className="font-medium">{formatNumber(s.n)}</strong> <span className="text-muted">{formatRate(s.n, t.started)}</span></span>
        </li>
      ))}
    </ol>
  );
}
