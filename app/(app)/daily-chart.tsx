"use client";

import { useState } from "react";
import { formatNumber } from "@/lib/format";

type Day = { day: string; started: number; delivered: number };
const label = (day: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(day));

/** A round number at or above the highest value, so the gridlines are easy to read. */
function ceiling(max: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(max, 4)));
  return [1, 2, 4, 6, 8, 10].map((m) => m * unit).find((n) => n >= max && n % 2 === 0) ?? 10 * unit;
}

const Legend = () => (
  <span className="flex gap-4 text-xs text-muted">
    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-accent" />Got the content</span>
    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-rest" />Not yet</span>
  </span>
);

export function DailyChart({ days }: { days: Day[] }) {
  const [at, setAt] = useState<number | null>(null);
  const top = ceiling(Math.max(...days.map((d) => d.started)));
  const shown = at === null ? null : days[at];
  const ticks = [0, Math.floor((days.length - 1) / 2), days.length - 1];

  return (
    <figure>
      <figcaption className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="text-sm font-medium">People started per day</span>
        <Legend />
      </figcaption>
      {/* One tab stop for the whole chart. The arrow keys move between days. */}
      <div
        role="group" tabIndex={0} aria-label="Daily chart. Use the left and right arrow keys to read each day."
        className="relative ml-9 h-44 rounded md:h-52"
        onMouseLeave={() => setAt(null)} onBlur={() => setAt(null)} onFocus={() => setAt((i) => i ?? days.length - 1)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!step) return;
          e.preventDefault();
          setAt((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length - 1) + step)));
        }}
      >
        {[1, 0.5, 0].map((f) => (
          <div key={f} aria-hidden="true" className="absolute inset-x-0 border-t" style={{ bottom: `${f * 100}%` }}>
            <span className="absolute right-full mr-2 -translate-y-1/2 text-xs text-muted tabular-nums">{formatNumber(top * f)}</span>
          </div>
        ))}
        <div aria-hidden="true" className="absolute inset-0 flex">
          {days.map((d, i) => (
            <div key={`${days.length}-${d.day}`} className={`flex h-full min-w-0 flex-1 items-end justify-center px-px ${at === i ? "bg-raised" : ""}`} onMouseEnter={() => setAt(i)}>
              <div className="flex w-full max-w-5 flex-col justify-end gap-0.5 overflow-hidden rounded-t-[3px]" style={{ height: `${(100 * d.started) / top}%`, minHeight: d.started ? 2 : 0 }}>
                {d.started > d.delivered && <div className="bg-rest" style={{ flex: d.started - d.delivered }} />}
                {d.delivered > 0 && <div className="bg-accent" style={{ flex: d.delivered }} />}
              </div>
            </div>
          ))}
        </div>
        <div role="status" className="pointer-events-none absolute inset-0">
          {shown && at !== null && (
            <div className="absolute top-0 w-max -translate-x-1/2 rounded-md border bg-surface px-3 py-2 text-xs shadow-pop" style={{ left: `clamp(5.5rem, ${((at + 0.5) / days.length) * 100}%, calc(100% - 5.5rem))` }}>
              <p className="text-muted">{label(shown.day)}</p>
              <p><strong className="text-sm font-semibold">{formatNumber(shown.started)}</strong> started</p>
              <p>{formatNumber(shown.delivered)} of them got the content</p>
            </div>
          )}
        </div>
      </div>
      <div aria-hidden="true" className="mt-2 ml-9 flex justify-between text-xs text-muted">{ticks.map((i) => <span key={i}>{label(days[i]!.day)}</span>)}</div>
      <details className="mt-4 text-sm">
        <summary className="w-fit text-accent-ink">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full max-w-sm text-left tabular-nums">
            <thead className="text-xs text-muted"><tr><th scope="col" className="py-1 font-medium">Day</th><th scope="col" className="text-right font-medium">Started</th><th scope="col" className="text-right font-medium">Got the content</th></tr></thead>
            <tbody>{days.toReversed().map((d) => <tr key={d.day} className="border-t"><td className="py-1">{label(d.day)}</td><td className="text-right">{formatNumber(d.started)}</td><td className="text-right">{formatNumber(d.delivered)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
