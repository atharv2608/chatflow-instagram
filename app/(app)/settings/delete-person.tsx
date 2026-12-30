"use client";

import { useState, useTransition } from "react";
import { removePerson } from "./actions";

export function DeletePerson() {
  const [name, setName] = useState("");
  const [result, setResult] = useState("");
  const [busy, start] = useTransition();
  return (
    <form
      className="mt-3 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!confirm(`Remove everything that identifies ${name}? This can't be undone.`)) return;
        start(async () => setResult(await removePerson(name).catch(() => "That didn’t work. Check your connection and try again.")));
      }}
    >
      <input aria-label="Instagram username or ID" name="person" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="@username…" autoComplete="off" autoCapitalize="none" spellCheck={false} className="field max-w-60" />
      <button type="submit" disabled={busy} className="btn btn-danger">{busy ? "Deleting…" : "Delete Their Data"}</button>
      <p role="status" className="basis-full text-sm empty:hidden">{result}</p>
    </form>
  );
}
