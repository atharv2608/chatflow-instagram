import Link from "next/link";
import type { ReactNode } from "react";
import { formatNumber, formatRate } from "@/lib/format";
import { type Range, RANGES, type Totals } from "@/lib/insights";

export function RangePicker({ path, days, keep }: { path: string; days: Range; keep?: Record<string, string> }) {
  return (
    <nav aria-label="Time range" className="inline-flex rounded-md border bg-surface p-0.5 max-sm:flex">
      {RANGES.map((r) => (
        <Link key={r} href={{ pathname: path, query: { ...keep, days: r } }} scroll={false} aria-current={r === days ? "page" : undefined} className="chip rounded max-sm:flex-1 max-sm:justify-center">
          {r} days
        </Link>
      ))}
    </nav>
  );
}

const Figure = ({ label, n, note, bad }: { label: string; n: number; note: ReactNode; bad?: boolean }) => (
  <div className="p-4 md:px-5">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className={`mt-1 text-2xl font-semibold tabular-nums ${bad ? "text-bad" : ""}`}>{formatNumber(n)}</dd>
    <dd className="mt-0.5 text-xs text-muted">{note}</dd>
  </div>
);
/** Figures side by side, with a hairline between them. */
const grid = "card grid gap-px overflow-hidden bg-line! [&>div]:bg-surface";

export function Tiles({ t }: { t: Totals }) {
  const ofStarted = (n: number) => (t.started ? `${formatRate(n, t.started)} of started` : "Nobody yet");
  return (
    <dl className={`${grid} grid-cols-2 [&>div:first-child]:max-lg:col-span-2 lg:grid-cols-5`}>
      <Figure label="People started" n={t.started} note="By comment or DM" />
      <Figure label="Delivered" n={t.delivered} note={ofStarted(t.delivered)} />
      <Figure label="Clicked the link" n={t.clicked} note={t.withLink ? `${formatRate(t.clicked, t.withLink)} of links sent` : "No links sent"} />
      <Figure label="New followers" n={t.newFollowers} note="After your DM asked" />
      <Figure label="Failed" n={t.failed} note={ofStarted(t.failed)} bad={t.failed > 0} />
    </dl>
  );
}

/** Who stayed, and the comments Instagram never told us about, which lib/sweep.ts found. */
export const Extras = ({ t }: { t: Totals }) => (
  <dl className={`${grid} md:auto-cols-fr md:grid-flow-col`}>
    {t.followed > 0 && <Figure label="Still following" n={t.followed - t.unfollowed} note={`of ${formatNumber(t.followed)} confirmed followers`} />}
    <Figure label="Missed by Instagram, found by ChatFlow" n={t.missed} note={<>{t.missed > 0 && <>Sent a DM: {formatNumber(t.missedSent)} of {formatNumber(t.missed)}. </>}Instagram doesn’t report every comment, so ChatFlow also checks your posts about every 15 minutes.</>} />
  </dl>
);

/** How far people got. Bars share one scale: everyone who started. */
export function Funnel({ t, showFollow, showClick }: { t: Totals; showFollow: boolean; showClick: boolean }) {
  const steps: [label: string, n: number][] = [
    ["Started", t.started],
    // Someone who starts with a DM skips the first message, because they already wrote.
    ["Got the first DM", t.firstDm],
    ["Tapped or replied", t.tapped],
    ...(showFollow ? [["Confirmed as a follower", t.followed] as [string, number]] : []),
    ["Got the content", t.delivered],
    ...(showClick ? [["Clicked the link", t.clicked] as [string, number]] : []),
  ];
  return (
    <ol className="space-y-4">
      {steps.map(([label, n]) => (
        <li key={label} className="text-sm">
          <div className="flex justify-between gap-3">
            <span>{label}</span>
            <span className="tabular-nums"><strong className="font-semibold">{formatNumber(n)}</strong> <span className="inline-block w-11 text-right text-muted">{formatRate(n, t.started)}</span></span>
          </div>
          <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised">
            <div className="h-full rounded-full bg-accent" style={{ width: `${t.started ? (100 * n) / t.started : 0}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}
