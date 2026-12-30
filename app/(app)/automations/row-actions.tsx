"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { Saved, Status } from "@/lib/automations";
import { Icon } from "../../icons";
import { changeStatus, duplicate } from "./actions";

const item = "block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-raised disabled:opacity-60";

export function RowActions({ id, name, status }: { id: string; name: string; status: Status }) {
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const menu = `menu-${id}`;

  const run = (action: () => Promise<Saved>) => {
    document.getElementById(menu)?.hidePopover();
    start(async () => {
      try {
        const { errors } = await action();
        setProblem(errors ? (Object.values(errors)[0] ?? null) : null);
      } catch {
        setProblem("That didn’t work. Check your connection and try again.");
      }
    });
  };

  return (
    <>
      <button type="button" popoverTarget={menu} disabled={busy} aria-label={`Actions for ${name}`} className="btn border-transparent p-2" style={{ anchorName: `--${menu}` } as React.CSSProperties}>
        <Icon name="more" />
      </button>
      <div id={menu} popover="auto" className="card fixed inset-auto m-0 w-44 p-1 text-ink shadow-lg" style={{ positionAnchor: `--${menu}`, top: "anchor(bottom)", right: "anchor(right)", positionTryFallbacks: "flip-block" } as React.CSSProperties}>
        <Link href={`/automations/${id}/edit`} className={item}>Edit</Link>
        {status === "live" ? (
          <button type="button" className={item} onClick={() => run(() => changeStatus(id, "paused"))}>Pause</button>
        ) : (
          <button type="button" className={item} onClick={() => run(() => changeStatus(id, "live"))}>Go Live</button>
        )}
        <button type="button" className={item} onClick={() => run(() => duplicate(id))}>Duplicate</button>
        {status === "archived" ? (
          <button type="button" className={item} onClick={() => run(() => changeStatus(id, "paused"))}>Restore</button>
        ) : (
          <button type="button" className={item} onClick={() => run(() => changeStatus(id, "archived"))}>Archive</button>
        )}
      </div>
      <div role="alert" className="card fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-start gap-3 p-4 text-left text-sm whitespace-normal shadow-lg empty:hidden">
        {problem && (
          <>
            <span className="text-bad"><Icon name="warning" /></span>
            <span className="min-w-0 flex-1"><strong className="font-medium">{name}</strong>: {problem}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setProblem(null)}><Icon name="close" /></button>
          </>
        )}
      </div>
    </>
  );
}
