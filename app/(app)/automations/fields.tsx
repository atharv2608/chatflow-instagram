"use client";

import Link from "next/link";
import { type ReactNode, useEffect } from "react";
import type { Draft, Errors } from "@/lib/automations";
import { bytes, LIMITS } from "@/lib/text";
import { Icon } from "../../icons";

/** What every field needs. Used by the editor and by the default texts in Settings. */
export type Fields = { d: Draft; errors: Errors; set: <K extends keyof Draft>(key: K, value: Draft[K]) => void };

export const ariaFor = ({ errors }: Pick<Fields, "errors">, key: keyof Errors) => ({ "aria-invalid": Boolean(errors[key]), "aria-describedby": errors[key] ? `${key}-error` : undefined });

/** The top of a form: back, title and message. On phones the buttons move to the bottom, where the tabs usually are. */
export function Bar({ back, dirty, message, title, actions }: { back: string; dirty: boolean; message: string; title: ReactNode; actions: ReactNode }) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return (
    <div className="sticky top-0 z-20 -mx-4 -mt-6 mb-6 border-b bg-page px-4 py-2.5 md:-mx-8 md:-mt-8 md:px-8">
      <div className="flex items-center gap-3">
        <Link href={back} aria-label="Back" className="btn btn-quiet size-9 shrink-0 p-0" onClick={(e) => { if (dirty && !confirm("Leave without saving your changes?")) e.preventDefault(); }}><Icon name="back" /></Link>
        <div className="flex min-w-0 flex-1 items-center gap-3">{title}</div>
        {dirty && !message && <span className="text-xs whitespace-nowrap text-muted max-md:hidden">Unsaved changes</span>}
        <div className="flex gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:grid max-md:auto-cols-fr max-md:grid-flow-col max-md:border-t max-md:bg-surface max-md:p-3">
          <button type="button" popoverTarget="preview" className="btn lg:hidden"><Icon name="eye" />Preview</button>
          {actions}
        </div>
      </div>
      <p aria-live="polite" className={`mt-1.5 text-sm font-medium empty:hidden ${message.startsWith("Saved") ? "text-good" : "text-bad"}`}>{message}</p>
    </div>
  );
}

/** With a summary, the step starts closed and shows that text. */
export function Step({ n, title, hint, summary, children }: { n: number; title: string; hint?: string; summary?: string; children: ReactNode }) {
  const head = <h2 className="text-base"><span aria-hidden="true" className="mr-3 inline-block w-3 font-normal text-muted tabular-nums">{n}</span>{title}</h2>;
  const body = <>{hint && <p className="text-sm text-muted">{hint}</p>}{children}</>;
  return summary === undefined ? (
    <section className="card p-5">{head}<div className="mt-4 space-y-4">{body}</div></section>
  ) : (
    <details className="card group">
      <summary className="flex list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-5 py-4 hover:bg-raised/50 group-open:hover:bg-transparent [&::-webkit-details-marker]:hidden">
        {head}
        <span className="min-w-0 truncate text-sm text-muted group-open:hidden max-md:order-last max-md:basis-full md:ml-auto md:max-w-[45%]">{summary}</span>
        <span className="text-muted group-open:rotate-180 max-md:ml-auto md:group-open:ml-auto"><Icon name="down" size={16} /></span>
      </summary>
      <div className="space-y-4 px-5 pb-5">{body}</div>
    </details>
  );
}

export const Problem = ({ id, children }: { id: string; children?: string }) => (children ? <p id={id} className="mt-1.5 flex gap-1.5 text-sm text-bad"><Icon name="warning" size={16} />{children}</p> : null);

/** Radio buttons with room for an explanation. */
export function Choice<T extends string | boolean>({ name, label, value, options, onChange }: {
  name: string; label: string; value: T; options: { value: T; title: string; text: string }[]; onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className={`grid gap-2 ${options.length === 2 ? "grid-cols-2" : "sm:grid-cols-3"}`}>
        {options.map((o) => (
          <label key={String(o.value)} className="flex gap-2.5 rounded-md border border-edge p-3 text-sm hover:bg-raised has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-0.5 shrink-0 outline-none" />
            <span><span className="block font-medium">{o.title}</span><span className="text-muted">{o.text}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** With a button, it looks like the message people get: the text, and the button under it. */
export function TextField({ d, errors, set, name, label, max, inBytes, rows = 3, button }: Fields & {
  name: "firstText" | "coverText" | "followText" | "contentText"; label: string; max: number; inBytes?: boolean; rows?: number; button?: { name: "buttonLabel" | "followLabel"; max: number };
}) {
  const used = inBytes ? bytes(d[name]) : d[name].length;
  return (
    <div>
      <div className="mb-1.5 flex justify-between gap-3 text-sm">
        <label htmlFor={name} className="font-medium">{label}</label>
        <span className={`tabular-nums ${used > max ? "font-semibold text-bad" : "text-muted"}`}>{used}/{max}{inBytes && " bytes"}</span>
      </div>
      <textarea id={name} name={name} rows={rows} value={d[name]} onChange={(e) => set(name, e.target.value)} className={`field block field-sizing-content ${rows > 1 ? "min-h-20" : ""} ${button ? "rounded-b-none" : ""}`} autoComplete="off" {...ariaFor({ errors }, name)} />
      {button && (
        <div className="flex items-center gap-3 rounded-b-md border border-t-0 border-edge px-3 py-1 has-[[aria-invalid=true]]:border-bad">
          <label htmlFor={button.name} className="text-xs text-muted">Button</label>
          <input id={button.name} name={button.name} value={d[button.name]} maxLength={button.max} onChange={(e) => set(button.name, e.target.value)} className="min-h-9 min-w-0 flex-1 rounded-md bg-transparent px-2 text-center text-base font-medium md:text-sm" autoComplete="off" {...ariaFor({ errors }, button.name)} />
        </div>
      )}
      <Problem id={`${name}-error`}>{errors[name]}</Problem>
      {button && <Problem id={`${button.name}-error`}>{errors[button.name]}</Problem>}
    </div>
  );
}

/** Link buttons under a message, each with its own address. */
export function LinkFields({ d, errors, set, name }: Fields & { name: "links" | "firstLinks" }) {
  const links = d[name];
  const change = (i: number, to: Partial<Draft["links"][number]>) => set(name, links.map((l, j) => (j === i ? { ...l, ...to } : l)));
  return (
    <>
      {links.map((l, i) => {
        const [url, label] = [`${name}.${i}.url`, `${name}.${i}.label`] as const;
        return (
          <fieldset key={i} className="border-t pt-4">
            <legend className="sr-only">Link button {i + 1}</legend>
            <p aria-hidden="true" className="mb-2 text-sm font-medium">Link button {i + 1}</p>
            <div className="grid grid-cols-[minmax(0,1fr)_36px] gap-3 sm:grid-cols-[minmax(0,1fr)_200px_36px]">
              <div className="max-sm:col-span-2">
                <label htmlFor={url} className="mb-1.5 block text-sm">Address</label>
                <input id={url} name={url} type="url" inputMode="url" value={l.url} maxLength={LIMITS.url} onChange={(e) => change(i, { url: e.target.value })} className="field" autoComplete="off" placeholder="https://…" spellCheck={false} {...ariaFor({ errors }, url)} />
                <Problem id={`${url}-error`}>{errors[url]}</Problem>
              </div>
              <div>
                <label htmlFor={label} className="mb-1.5 block text-sm">Name</label>
                <input id={label} name={label} value={l.label} maxLength={LIMITS.label} onChange={(e) => change(i, { label: e.target.value })} className="field" autoComplete="off" placeholder="Open…" {...ariaFor({ errors }, label)} />
                <Problem id={`${label}-error`}>{errors[label]}</Problem>
              </div>
              <button type="button" aria-label={`Remove link button ${i + 1}`} className="btn btn-quiet mt-[26px] size-9 p-0" onClick={() => set(name, links.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>
            </div>
          </fieldset>
        );
      })}
      {links.length < LIMITS[name] && (
        <button type="button" className="btn" onClick={() => set(name, [...links, { url: "", label: "" }])}><Icon name="plus" size={16} />Add Link Button</button>
      )}
    </>
  );
}

/** The steps that usually say the same in every automation. In the editor they start folded. */
export function TextSteps({ from, fold, ...fields }: Fields & { from: number; fold?: boolean }) {
  const { d, set } = fields;
  const [reply, ...more] = d.publicReplies.filter(Boolean);
  const summary = (text: string) => (fold ? text : undefined);
  return (
    <>
      <Step n={from} title="Reply under the comment" summary={summary(reply ? reply + (more.length ? ` + ${more.length} more` : "") : "No reply")} hint="Optional. It’s posted after the DM goes out. With more than one, each person gets a random pick.">
        {d.publicReplies.map((reply, i) => (
          <div key={i} className="flex gap-2">
            <input aria-label={`Public reply ${i + 1}`} name={`reply-${i}`} value={reply} maxLength={LIMITS.reply} autoComplete="off" placeholder="Check your DMs…" className="field" onChange={(e) => set("publicReplies", d.publicReplies.map((r, j) => (j === i ? e.target.value : r)))} />
            <button type="button" aria-label={`Remove public reply ${i + 1}`} className="btn btn-quiet size-9 shrink-0 p-0" onClick={() => set("publicReplies", d.publicReplies.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>
          </div>
        ))}
        {d.publicReplies.length < LIMITS.replies && (
          <button type="button" className="btn" onClick={() => set("publicReplies", [...d.publicReplies, ""])}><Icon name="plus" size={16} />Add Public Reply</button>
        )}
      </Step>

      <Step n={from + 1} title="First DM" summary={summary(d.firstText || "Nothing written yet")} hint="Instagram allows one DM per comment until the person answers, so this one needs a button.">
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" name="cover" checked={d.cover} onChange={(e) => set("cover", e.target.checked)} className="mt-0.5" />
          <span><span className="block font-medium">Show the Reel’s cover</span><span className="text-muted">A card with the picture on top. Instagram shows the middle square of the cover and allows two short lines under it.</span></span>
        </label>
        {d.cover ? (
          <>
            <TextField {...fields} name="firstText" label="Title" max={LIMITS.card} rows={1} />
            <TextField {...fields} name="coverText" label="Line under the title" max={LIMITS.card} rows={1} button={{ name: "buttonLabel", max: LIMITS.label }} />
          </>
        ) : (
          <TextField {...fields} name="firstText" label="Message" max={LIMITS.buttonText} button={{ name: "buttonLabel", max: LIMITS.label }} />
        )}
        {d.firstLinks.length > 0 && <p className="text-sm text-muted">Link buttons in this message open straight away, even for people who don’t follow you. Their clicks aren’t counted.</p>}
        <LinkFields {...fields} name="firstLinks" />
      </Step>

      <Step n={from + 2} title="Follow step" summary={summary({ require: "Require", ask: "Ask", off: "Off" }[d.followMode] + (d.followMode === "off" ? "" : ` · ${d.followText}`))}>
        <Choice
          name="followMode" label="Follow step" value={d.followMode} onChange={(v) => set("followMode", v)}
          options={[
            { value: "require", title: "Require", text: "They must follow first" },
            { value: "ask", title: "Ask", text: "Deliver, then ask" },
            { value: "off", title: "Off", text: "Don’t mention it" },
          ]}
        />
        {d.followMode === "require" && <p className="text-sm text-muted">Requiring a follow may go against Instagram’s spam policy. “Ask” is safer.</p>}
        {d.followMode !== "off" && <TextField {...fields} name="followText" label="Message to people who don’t follow you" max={LIMITS.buttonText} button={d.followMode === "require" ? { name: "followLabel", max: LIMITS.label } : undefined} />}
      </Step>
    </>
  );
}
