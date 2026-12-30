import Link from "next/link";
import type { ReactNode } from "react";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { Health } from "@/lib/insights";
import { explain } from "@/lib/reasons";
import { Icon } from "../icons";

const LANES = { first: "First DMs", answers: "Replies to taps", public: "Public replies" };

/** Problems that need the owner, worst first. Empty when all is well. */
export function Attention({ health: h, connected }: { health: Health; connected: boolean }) {
  const items: { key: string; title: string; text: ReactNode; bad?: boolean }[] = [];
  const settings = <Link href="/settings" className="text-ink underline underline-offset-2">Open Settings</Link>;
  if (h.pauseReason) items.push({ key: "stopped", bad: true, title: "ChatFlow stopped sending", text: <>{explain(h.pauseReason)} {settings}</> });
  if (!connected) items.push({ key: "connect", title: "Instagram isn’t connected yet", text: "Nothing can be received or sent here until its values are added. The README explains how." });
  for (const b of h.blocked)
    items.push({
      key: b.name,
      bad: b.needsOwner,
      title: `${LANES[b.name]} are on hold`,
      text: b.needsOwner ? <>{explain(b.reason)} {settings}</> : <>{explain(b.reason)} They continue by themselves at {formatDateTime(b.until)}.</>,
    });
  if (connected && h.live > 0 && h.quiet)
    items.push({ key: "quiet", title: "Nothing has arrived from Instagram for two days", text: "If people have been commenting, the connection may be broken." });
  if (h.waiting.first > 100)
    items.push({ key: "queue", title: `${formatNumber(h.waiting.first)} people are waiting for their first DM`, text: "Instagram allows about 700 an hour. To let people skip the line, turn on “Also when someone sends a keyword as a DM” and pin a comment that tells them to DM you the keyword." });
  if (h.failedToday > 0)
    items.push({ key: "failed", title: `${formatNumber(h.failedToday)} failed in the last 24 hours`, text: <Link href="/activity?state=failed" className="text-ink underline underline-offset-2">See why</Link> });

  if (!items.length) return null;
  return (
    <section aria-labelledby="attention" className="mb-6">
      <h2 id="attention" className="mb-2 text-base">Needs attention</h2>
      <ul className="card divide-y">
        {items.map((i) => (
          <li key={i.key} className="flex gap-3 px-4 py-3 text-sm">
            <span className={`mt-px ${i.bad ? "text-bad" : "text-warn"}`}><Icon name="warning" /></span>
            <div><p className="font-medium">{i.title}</p><p className="text-muted">{i.text}</p></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
