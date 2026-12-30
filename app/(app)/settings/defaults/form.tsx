"use client";

import { useState, useTransition } from "react";
import type { Draft, Errors } from "@/lib/automations";
import { Bar, TextSteps } from "../../automations/fields";
import { Phone } from "../../automations/phone";
import { saveDefaultTexts } from "../actions";

export function DefaultsForm({ initial }: { initial: Draft }) {
  const [d, setDraft] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState("");
  const [saving, start] = useTransition();
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);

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
      <Bar back="/settings" dirty={dirty} message={message} title={<h1 className="truncate px-2 text-lg">Default Texts</h1>} actions={<button type="submit" disabled={saving || !dirty} className="btn btn-primary">{saving ? "Saving…" : "Save"}</button>} />
      <p className="mb-4 max-w-2xl text-sm text-muted">Every new automation starts with these, in all your accounts, and you can change them there. Automations you already have stay as they are.</p>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <TextSteps from={1} d={d} errors={errors} set={(key, value) => { setDraft((old) => ({ ...old, [key]: value })); setErrors((old) => ({ ...old, [key]: undefined })); setMessage(""); }} />
        </div>
        <Phone draft={{ ...d, contentText: "What you write in each automation." }} />
      </div>
    </form>
  );
}
