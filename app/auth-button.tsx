"use client";

import { useState } from "react";

const ACTIONS = {
  signIn: { path: "sign-in/social", body: { provider: "google", callbackURL: "/" }, label: "Continue with Google" },
  signOut: { path: "sign-out", body: {}, label: "Sign out" },
};

export function AuthButton({ action }: { action: keyof typeof ACTIONS }) {
  const { path, body, label } = ACTIONS[action];
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function run() {
    setState("busy");
    try {
      const response = await fetch(`/api/auth/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { url } = await response.json();
      window.location.assign(url ?? "/login");
    } catch {
      setState("failed");
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={run}
        disabled={state === "busy"}
        className="rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
      >
        {label}
      </button>
      <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
        {state === "failed" && "That didn't work. Wait a minute and try again."}
      </p>
    </div>
  );
}
