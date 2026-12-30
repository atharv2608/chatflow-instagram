"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Icon } from "../icons";

/** Pages are kept for a few minutes, so this says how old the numbers are and gets new ones, for every page. */
export function Refresh({ at }: { at: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <span className="whitespace-nowrap" role="status">{busy ? "Updating…" : `Updated ${at}`}</span>
      <button type="button" className="btn btn-quiet size-9 p-0" aria-label="Refresh" title="Refresh" disabled={busy} onClick={() => start(() => router.refresh())}>
        <span className={busy ? "animate-spin" : undefined}><Icon name="refresh" size={16} /></span>
      </button>
    </div>
  );
}
