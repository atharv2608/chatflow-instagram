"use client";

import { useState } from "react";
import { LIMITS, normalize } from "@/lib/text";
import { Icon } from "../../icons";

/** Type a word, then Enter or a comma. */
export function TagInput({ id, value, onChange, placeholder, invalid, describedBy }: {
  id: string; value: string[]; onChange: (value: string[]) => void; placeholder: string; invalid?: boolean; describedBy?: string;
}) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const seen = new Set(value.map(normalize));
    const fresh = raw.split(",").map((t) => t.trim()).filter((t) => {
      const key = normalize(t);
      return key && !seen.has(key) && seen.add(key);
    });
    if (fresh.length) onChange([...value, ...fresh].slice(0, LIMITS.keywords));
    setText("");
  };
  return (
    <div aria-invalid={invalid || undefined} className="field flex flex-wrap items-center gap-1.5 focus-within:outline-2 focus-within:outline-accent">
      {value.map((tag) => (
        <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded-md bg-accent-soft py-1 pr-1 pl-2 text-sm font-medium text-accent-ink">
          <span className="truncate">{tag}</span>
          <button type="button" aria-label={`Remove ${tag}`} className="rounded p-0.5 hover:bg-surface" onClick={() => onChange(value.filter((t) => t !== tag))}><Icon name="close" size={13} /></button>
        </span>
      ))}
      <input
        id={id} name={id} value={text} maxLength={LIMITS.keyword} autoComplete="off" spellCheck={false} aria-describedby={describedBy}
        placeholder={value.length ? "Add another…" : placeholder}
        className="min-w-32 flex-1 bg-transparent py-1 outline-none placeholder:text-muted"
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(text); }
          if (e.key === "Backspace" && !text) onChange(value.slice(0, -1));
        }}
        onBlur={() => add(text)}
      />
    </div>
  );
}
