"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { Draft, Errors } from "@/lib/automations";
import { Icon } from "../../../icons";
import { TextSteps } from "../../automations/fields";
import { Phone } from "../../automations/phone";
import { saveDefaultTexts } from "../actions";

export function DefaultsForm({ initial }: { initial: Draft }) {
  const [d, setDraft] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState("");
  const [saving, start] = useTransition();
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const submit = () =>
    start(async () => {
      try {
        const problems = await saveDefaultTexts(d);
        setErrors(problems ?? {});
        setMessage(problems ? Object.values(problems)[0]! : "Saved. New automations start with these.");
        if (!problems) setSaved(d);
      } catch {
        setMessage("Not saved. Check your connection and try again.");
      }
    });

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="sticky top-0 z-20 -mx-4 mb-6 border-b bg-page px-4 py-3 md:-mx-8 md:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/settings" aria-label="Back" className="btn border-transparent bg-transparent p-2" onClick={(e) => { if (dirty && !confirm("Leave without saving your changes?")) e.preventDefault(); }}><Icon name="back" /></Link>
          <h1 className="flex-1 text-lg font-semibold">Default Texts</h1>
          <button type="submit" disabled={saving || !dirty} className="btn btn-primary">{saving ? "Saving…" : "Save"}</button>
        </div>
        <p aria-live="polite" className={`mt-2 text-sm empty:hidden ${message.startsWith("Saved") ? "text-good" : "text-bad"}`}>{message}</p>
      </div>
      <p className="mb-4 max-w-2xl text-sm text-muted">Every new automation starts with these, in all your accounts, and you can change them there. Automations you already have stay as they are.</p>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <TextSteps from={1} d={d} errors={errors} set={(key, value) => { setDraft((old) => ({ ...old, [key]: value })); setErrors((old) => ({ ...old, [key]: undefined })); setMessage(""); }} />
        </div>
        <div className="lg:sticky lg:top-24 lg:self-start"><Phone draft={{ ...d, contentText: "What you write in each automation." }} /></div>
      </div>
    </form>
  );
}
