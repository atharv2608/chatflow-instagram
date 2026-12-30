"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import type { Draft, Errors } from "@/lib/automations";
import { bytes, LIMITS } from "@/lib/text";
import { Icon } from "../../icons";

/** What every field needs. Used by the editor and by the default texts in Settings. */
export type Fields = { d: Draft; errors: Errors; set: <K extends keyof Draft>(key: K, value: Draft[K]) => void };

export const ariaFor = ({ errors }: Pick<Fields, "errors">, key: keyof Errors) => ({ "aria-invalid": Boolean(errors[key]), "aria-describedby": errors[key] ? `${key}-error` : undefined });

export function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2.5 font-medium">
        <span aria-hidden="true" className="grid size-6 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink">{n}</span>
        {title}
      </h2>
      {hint && <p className="mt-1 ml-8.5 text-sm text-muted">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

export const Problem = ({ id, children }: { id: string; children?: string }) => (children ? <p id={id} className="mt-1.5 text-sm text-bad">{children}</p> : null);

/** Radio buttons that look like cards. */
export function Choice<T extends string | boolean>({ name, label, value, options, onChange }: {
  name: string; label: string; value: T; options: { value: T; title: string; text: string }[]; onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        {options.map((o) => (
          <label key={String(o.value)} className="flex gap-2.5 rounded-lg border p-3 text-sm hover:bg-page has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-accent">
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-0.5 shrink-0 accent-[var(--accent)] outline-none" />
            <span><span className="block font-medium">{o.title}</span><span className="text-muted">{o.text}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function TextField({ d, errors, set, name, label, max, inBytes, rows = 3 }: Fields & { name: "firstText" | "followText" | "contentText"; label: string; max: number; inBytes?: boolean; rows?: number }) {
  const used = inBytes ? bytes(d[name]) : d[name].length;
  return (
    <div>
      <div className="mb-1.5 flex justify-between gap-3 text-sm">
        <label htmlFor={name} className="font-medium">{label}</label>
        <span className={`tabular-nums ${used > max ? "font-medium text-bad" : "text-muted"}`}>{used}/{max}{inBytes && " bytes"}</span>
      </div>
      <textarea id={name} name={name} rows={rows} value={d[name]} onChange={(e) => set(name, e.target.value)} className="field field-sizing-content min-h-20" autoComplete="off" {...ariaFor({ errors }, name)} />
      <Problem id={`${name}-error`}>{errors[name]}</Problem>
    </div>
  );
}

export function LineField({ d, errors, set, name, label, max, ...props }: Fields & { name: "buttonLabel" | "followLabel"; label: string; max: number } & Pick<InputHTMLAttributes<HTMLInputElement>, "placeholder">) {
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">{label}</label>
      <input id={name} name={name} value={d[name]} maxLength={max} onChange={(e) => set(name, e.target.value)} className="field" autoComplete="off" {...props} {...ariaFor({ errors }, name)} />
      <Problem id={`${name}-error`}>{errors[name]}</Problem>
    </div>
  );
}

/** Up to three buttons under the message, each with its own address. */
export function LinkFields({ d, errors, set }: Fields) {
  const change = (i: number, to: Partial<Draft["links"][number]>) => set("links", d.links.map((l, j) => (j === i ? { ...l, ...to } : l)));
  return (
    <>
      {d.links.map((l, i) => {
        const [url, label] = [`links.${i}.url`, `links.${i}.label`] as const;
        return (
          <fieldset key={i} className="rounded-lg border p-4">
            <legend className="sr-only">Link button {i + 1}</legend>
            <div className="mb-3 flex items-center justify-between text-sm font-medium">
              <span aria-hidden="true">Link button {i + 1}</span>
              <button type="button" aria-label={`Remove link button ${i + 1}`} className="btn p-2" onClick={() => set("links", d.links.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
              <div>
                <label htmlFor={url} className="mb-1.5 block text-sm">Address</label>
                <input id={url} name={url} type="url" inputMode="url" value={l.url} maxLength={LIMITS.url} onChange={(e) => change(i, { url: e.target.value })} className="field" autoComplete="off" placeholder="https://…" spellCheck={false} {...ariaFor({ errors }, url)} />
                <Problem id={`${url}-error`}>{errors[url]}</Problem>
              </div>
              <div>
                <label htmlFor={label} className="mb-1.5 block text-sm">Name</label>
                <input id={label} name={label} value={l.label} maxLength={LIMITS.label} onChange={(e) => change(i, { label: e.target.value })} className="field" autoComplete="off" placeholder="Open…" {...ariaFor({ errors }, label)} />
                <Problem id={`${label}-error`}>{errors[label]}</Problem>
              </div>
            </div>
          </fieldset>
        );
      })}
      {d.links.length < LIMITS.links && (
        <button type="button" className="btn" onClick={() => set("links", [...d.links, { url: "", label: "" }])}><Icon name="plus" size={16} />Add Link Button</button>
      )}
    </>
  );
}

/** The steps that usually say the same in every automation. */
export function TextSteps({ from, ...fields }: Fields & { from: number }) {
  const { d, set } = fields;
  return (
    <>
      <Step n={from} title="Reply under the comment" hint="Optional. It’s posted after the DM goes out. With more than one, each person gets a random pick.">
        {d.publicReplies.map((reply, i) => (
          <div key={i} className="flex gap-2">
            <input aria-label={`Public reply ${i + 1}`} name={`reply-${i}`} value={reply} maxLength={LIMITS.reply} autoComplete="off" placeholder="Check your DMs…" className="field" onChange={(e) => set("publicReplies", d.publicReplies.map((r, j) => (j === i ? e.target.value : r)))} />
            <button type="button" aria-label={`Remove public reply ${i + 1}`} className="btn p-2" onClick={() => set("publicReplies", d.publicReplies.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>
          </div>
        ))}
        {d.publicReplies.length < LIMITS.replies && (
          <button type="button" className="btn" onClick={() => set("publicReplies", [...d.publicReplies, ""])}><Icon name="plus" size={16} />Add Public Reply</button>
        )}
      </Step>

      <Step n={from + 1} title="First DM" hint="Instagram allows one DM per comment until the person answers, so this one needs a button.">
        <TextField {...fields} name="firstText" label="Message" max={LIMITS.buttonText} />
        <LineField {...fields} name="buttonLabel" label="Button" max={LIMITS.label} />
      </Step>

      <Step n={from + 2} title="Follow step">
        <Choice
          name="followMode" label="Follow step" value={d.followMode} onChange={(v) => set("followMode", v)}
          options={[
            { value: "require", title: "Require", text: "They must follow first" },
            { value: "ask", title: "Ask", text: "Deliver, then ask" },
            { value: "off", title: "Off", text: "Don’t mention it" },
          ]}
        />
        {d.followMode === "require" && <p className="text-sm text-muted">Requiring a follow may go against Instagram’s spam policy. “Ask” is safer.</p>}
        {d.followMode !== "off" && <TextField {...fields} name="followText" label="Message to people who don’t follow you" max={LIMITS.buttonText} />}
        {d.followMode === "require" && <LineField {...fields} name="followLabel" label="Button" max={LIMITS.label} />}
      </Step>
    </>
  );
}
