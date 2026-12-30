"use client";

import { type ReactNode, useState, useTransition } from "react";

/** Runs a Server Action that returns a problem to show, or null. */
export function ActionButton({ action, ask, children, className = "btn", disabled }: {
  action: () => Promise<string | null>; ask?: string; children: ReactNode; className?: string; disabled?: boolean;
}) {
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button" className={className} disabled={busy || disabled} aria-busy={busy}
        onClick={() => {
          if (ask && !confirm(ask)) return;
          start(async () => setProblem(await action().catch(() => "That didn’t work. Check your connection and try again.")));
        }}
      >
        {children}
      </button>
      <p role="alert" className="mt-1.5 max-w-xs text-sm text-bad empty:hidden">{problem}</p>
    </div>
  );
}
