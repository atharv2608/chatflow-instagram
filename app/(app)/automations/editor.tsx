"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";
import type { Draft, Errors, Status } from "@/lib/automations";
import { formatDay } from "@/lib/format";
import { bytes, LIMITS } from "@/lib/text";
import { Icon } from "../../icons";
import { StatusBadge } from "../status";
import { Thumb } from "../thumb";
import { refreshMedia, save } from "./actions";
import { Phone } from "./phone";
import { TagInput } from "./tag-input";

export type Post = { id: string; type: string; caption: string; thumbnailUrl: string | null; postedAt: Date };

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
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

const Problem = ({ id, children }: { id: string; children?: string }) => (children ? <p id={id} className="mt-1.5 text-sm text-bad">{children}</p> : null);

/** Radio buttons that look like cards. */
function Choice<T extends string | boolean>({ name, label, value, options, onChange }: {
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

export function Editor({ target, accountId, status, initial, posts: firstPosts, stale }: { target: { id: string } | { accountId: string }; accountId: string; status: Status; initial: Draft; posts: Post[]; stale: boolean }) {
  const router = useRouter();
  const id = "id" in target ? target.id : null;
  const [d, setDraft] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [posts, setPosts] = useState(firstPosts);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState("");
  const [saving, startSaving] = useTransition();
  const [refreshing, startRefresh] = useTransition();
  const [mediaNote, setMediaNote] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((old) => ({ ...old, [key]: value }));
    setErrors((old) => ({ ...old, [key]: undefined }));
    setMessage("");
  };

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const refresh = () =>
    startRefresh(async () => {
      try {
        const result = await refreshMedia(accountId);
        if (result.media) setPosts(result.media);
        setMediaNote(result.error ?? "");
      } catch {
        setMediaNote("The list couldn’t be refreshed. Check your connection and try again.");
      }
    });
  // Loads new Reels when the saved list is old. Runs once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (stale) refresh(); }, []);

  const submit = (goLive: boolean) =>
    startSaving(async () => {
      try {
        const result = await save(target, d, goLive);
        if (result.errors) {
          setErrors(result.errors);
          setMessage(result.errors.form ?? "Not saved. Fix the fields marked in red.");
          requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(div), [aria-invalid="true"] input')?.focus());
          return;
        }
        setErrors({});
        setSaved(d);
        if (goLive) router.push(`/automations/${result.id}`);
        else {
          setMessage("Saved.");
          if (!id) router.replace(`/automations/${result.id}/edit`);
        }
      } catch {
        setMessage("Not saved. Check your connection and try again.");
      }
    });

  const aria = (key: keyof Draft) => ({ "aria-invalid": Boolean(errors[key]), "aria-describedby": errors[key] ? `${key}-error` : undefined });

  const textField = (key: "firstText" | "followText" | "contentText", label: string, limit: { max: number; inBytes?: boolean }, rows = 3) => {
    const used = limit.inBytes ? bytes(d[key]) : d[key].length;
    return (
      <div>
        <div className="mb-1.5 flex justify-between gap-3 text-sm">
          <label htmlFor={key} className="font-medium">{label}</label>
          <span className={`tabular-nums ${used > limit.max ? "font-medium text-bad" : "text-muted"}`}>{used}/{limit.max}{limit.inBytes && " bytes"}</span>
        </div>
        <textarea id={key} name={key} rows={rows} value={d[key]} onChange={(e) => set(key, e.target.value)} className="field field-sizing-content min-h-20" autoComplete="off" {...aria(key)} />
        <Problem id={`${key}-error`}>{errors[key]}</Problem>
      </div>
    );
  };
  const lineField = (key: "buttonLabel" | "followLabel" | "linkLabel" | "linkUrl", label: string, max: number, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={key} className="mb-1.5 block text-sm font-medium">{label}</label>
      <input id={key} name={key} value={d[key]} maxLength={max} onChange={(e) => set(key, e.target.value)} className="field" autoComplete="off" {...props} {...aria(key)} />
      <Problem id={`${key}-error`}>{errors[key]}</Problem>
    </div>
  );

  const chosen = posts.find((p) => p.id === d.mediaId);
  const live = status === "live";

  return (
    <form ref={form} onSubmit={(e) => { e.preventDefault(); submit(live); }}>
      <div className="sticky top-0 z-20 -mx-4 mb-6 border-b bg-page px-4 py-3 md:-mx-8 md:px-8">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link href={id ? `/automations/${id}` : "/automations"} aria-label="Back" className="btn border-transparent bg-transparent p-2" onClick={(e) => { if (dirty && !confirm("Leave without saving your changes?")) e.preventDefault(); }}>
            <Icon name="back" />
          </Link>
          <div className="min-w-40 flex-1">
            <input aria-label="Automation name" name="name" value={d.name} maxLength={LIMITS.name} onChange={(e) => set("name", e.target.value)} autoComplete="off" placeholder="Name this automation…" className="w-full rounded-md bg-transparent px-2 py-1 text-lg font-semibold hover:bg-raised" {...aria("name")} />
            <Problem id="name-error">{errors.name}</Problem>
          </div>
          <StatusBadge status={status} />
          {live ? (
            <button type="submit" disabled={saving} className="btn btn-primary">{saving ? "Publishing…" : "Publish Changes"}</button>
          ) : (
            <>
              <button type="button" disabled={saving} onClick={() => submit(false)} className="btn">{saving ? "Saving…" : status === "draft" ? "Save Draft" : "Save"}</button>
              <button type="button" disabled={saving} onClick={() => submit(true)} className="btn btn-primary">Go Live</button>
            </>
          )}
        </div>
        <p aria-live="polite" className={`mt-2 text-sm empty:hidden ${message === "Saved." ? "text-good" : "text-bad"}`}>{message}</p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Step n={1} title="Where should it listen?">
            <Choice
              name="where" label="Where" value={d.mediaId === null} onChange={(any) => set("mediaId", any ? null : "")}
              options={[
                { value: false, title: "One Reel or post", text: "Choose it below" },
                { value: true, title: "Any Reel or post", text: "Including ones you post later" },
              ]}
            />
            {d.mediaId !== null && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                  <span id="posts-label" className="font-medium">Your Reels and posts</span>
                  <button type="button" onClick={refresh} disabled={refreshing} className="inline-flex items-center gap-1.5 text-accent-ink hover:underline disabled:opacity-60"><Icon name="refresh" size={14} />{refreshing ? "Loading…" : "Refresh"}</button>
                </div>
                {posts.length ? (
                  <div role="radiogroup" aria-labelledby="posts-label" className="grid max-h-[430px] grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3 overflow-y-auto overscroll-contain p-1">
                    {posts.map((p) => (
                      <label key={p.id} title={p.caption} className="group block overflow-hidden rounded-lg border-2 text-xs hover:border-muted has-checked:border-accent has-focus-visible:outline-2 has-focus-visible:outline-accent">
                        <input type="radio" name="mediaId" className="sr-only" checked={d.mediaId === p.id} onChange={() => set("mediaId", p.id)} {...aria("mediaId")} />
                        <Thumb src={p.thumbnailUrl} className="aspect-[9/14] w-full" />
                        <span className="block p-2 group-has-checked:bg-accent-soft"><span className="line-clamp-2 min-h-8">{p.caption || "No caption"}</span><span className="mt-1 block text-muted">{formatDay(p.postedAt)}</span></span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted">{refreshing ? "Loading your Reels…" : "No Reels or posts found yet."}</p>
                )}
                <p aria-live="polite" className="mt-2 text-sm text-warn empty:hidden">{mediaNote}</p>
                <Problem id="mediaId-error">{errors.mediaId}</Problem>
              </div>
            )}
          </Step>

          <Step n={2} title="Which comments start it?">
            <Choice
              name="which" label="Which comments" value={d.anyComment} onChange={(any) => setDraft((old) => ({ ...old, anyComment: any, dmKeyword: any ? false : old.dmKeyword }))}
              options={[
                { value: false, title: "Comments with a keyword", text: "Capitals don’t matter" },
                { value: true, title: "Any comment", text: "Everyone who comments" },
              ]}
            />
            {!d.anyComment && (
              <>
                <div>
                  <label htmlFor="keywords" className="mb-1.5 block text-sm font-medium">Keywords</label>
                  <TagInput id="keywords" value={d.keywords} onChange={(v) => set("keywords", v)} placeholder="e.g. TOOLS, then Enter…" invalid={Boolean(errors.keywords)} describedBy="keywords-error" />
                  <Problem id="keywords-error">{errors.keywords}</Problem>
                </div>
                <div>
                  <label className="flex items-start gap-2.5 text-sm">
                    <input type="checkbox" name="dmKeyword" checked={d.dmKeyword} onChange={(e) => set("dmKeyword", e.target.checked)} className="mt-0.5 accent-[var(--accent)]" {...aria("dmKeyword")} />
                    <span><span className="block font-medium">Also when someone sends a keyword as a DM</span><span className="text-muted">Helps when a Reel takes off, because these replies aren’t held back by Instagram’s hourly limit on first messages</span></span>
                  </label>
                  <Problem id="dmKeyword-error">{errors.dmKeyword}</Problem>
                </div>
              </>
            )}
            {d.anyComment && <Problem id="keywords-error">{errors.keywords}</Problem>}
            <details open={initial.excluded.length > 0} className="text-sm">
              <summary className="font-medium text-accent-ink">Ignore some comments</summary>
              <div className="mt-3">
                <label htmlFor="excluded" className="mb-1.5 block font-medium">Ignore comments with these words</label>
                <TagInput id="excluded" value={d.excluded} onChange={(v) => set("excluded", v)} placeholder="e.g. spam…" />
              </div>
            </details>
          </Step>

          <Step n={3} title="Reply under the comment" hint="Optional. It’s posted after the DM goes out. With more than one, each person gets a random pick.">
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

          <Step n={4} title="First DM" hint="Instagram allows one DM per comment until the person answers, so this one needs a button.">
            {textField("firstText", "Message", { max: LIMITS.buttonText })}
            {lineField("buttonLabel", "Button", LIMITS.label)}
          </Step>

          <Step n={5} title="Follow step">
            <Choice
              name="followMode" label="Follow step" value={d.followMode} onChange={(v) => set("followMode", v)}
              options={[
                { value: "require", title: "Require", text: "They must follow first" },
                { value: "ask", title: "Ask", text: "Deliver, then ask" },
                { value: "off", title: "Off", text: "Don’t mention it" },
              ]}
            />
            {d.followMode === "require" && <p className="text-sm text-muted">Requiring a follow may go against Instagram’s spam policy. “Ask” is safer.</p>}
            {d.followMode !== "off" && textField("followText", "Message to people who don’t follow you", { max: LIMITS.buttonText })}
            {d.followMode === "require" && lineField("followLabel", "Button", LIMITS.label)}
          </Step>

          <Step n={6} title="What they get">
            {textField("contentText", "Message", d.linkUrl ? { max: LIMITS.buttonText } : { max: LIMITS.textBytes, inBytes: true }, 6)}
            {lineField("linkUrl", "Link button address (optional)", LIMITS.url, { type: "url", inputMode: "url", placeholder: "https://…", spellCheck: false })}
            {d.linkUrl && lineField("linkLabel", "Link button name", LIMITS.label)}
          </Step>
        </div>

        <div className="lg:sticky lg:top-24 lg:self-start"><Phone draft={d} thumbnailUrl={chosen?.thumbnailUrl} /></div>
      </div>
    </form>
  );
}
