import type { Status } from "@/lib/automations";

const LOOK: Record<Status, [label: string, dot: string]> = {
  live: ["Live", "bg-good"],
  paused: ["Paused", "bg-warn"],
  draft: ["Draft", "bg-muted"],
  archived: ["Archived", "bg-line"],
};

export function StatusBadge({ status }: { status: Status }) {
  const [label, dot] = LOOK[status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap">
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
