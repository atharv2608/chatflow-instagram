"use client";

import { useState } from "react";

const ACTIONS = {
  signIn: { path: "sign-in/social", body: { provider: "google", callbackURL: "/" }, label: "Continue with Google" },
  signOut: { path: "sign-out", body: {}, label: "Sign Out" },
};

export function AuthButton({ action, className = "btn" }: { action: keyof typeof ACTIONS; className?: string }) {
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
        className={className}
      >
        {label}
      </button>
      <p role="alert" className="mt-2 text-sm text-bad empty:hidden">{state === "failed" && "That didn’t work. Wait a minute and try again."}</p>
    </div>
  );
}
