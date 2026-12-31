import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const HOUR = 3_600_000;

// ---- Receiving ----

export type MetaEvent =
  | { type: "comment"; key: string; at: Date; personId: string; username: string | null; commentId: string; mediaIds: string[]; text: string }
  | { type: "tap"; key: string; at: Date; personId: string; runId: string }
  | { type: "text"; key: string; at: Date; personId: string; text: string }
  | { type: "echo"; at: Date; personId: string; metaId: string; text: string };

export function validSignature(raw: Uint8Array, header: string | null, secret: string) {
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}

const str = (value: unknown) => (typeof value === "string" && value.length <= 5000 ? value : "");
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** Turns a signed webhook body into the events we act on. Anything unexpected is left out. */
export function parseEvents(body: any, accountId: string, now: Date): MetaEvent[] {
  const events: MetaEvent[] = [];
  for (const entry of list(body?.entry)) {
    if (entry?.id !== accountId) continue;
    const when = (value: unknown) => new Date(Number(value) < 1e12 ? Number(value) * 1000 : Number(value)); // seconds or ms
    // Meta retries for up to 36 hours. Anything older is a replay. NaN fails both checks.
    const recent = (at: Date) => at.getTime() > now.getTime() - 48 * HOUR && at.getTime() < now.getTime() + HOUR;

    for (const change of list(entry.changes)) {
      const v = change?.value;
      const at = when(entry.time);
      const commentId = str(v?.comment_id) || str(v?.id); // the docs and the live API differ
      const personId = str(v?.from?.id);
      if (change?.field !== "comments" || !commentId || !personId || !recent(at)) continue;
      if (personId === accountId || v.from.self_ig_scoped_id) continue; // our own comment
      events.push({
        type: "comment",
        key: `c:${commentId}`,
        at,
        personId,
        username: str(v.from.username) || null,
        commentId,
        mediaIds: [str(v.media?.id), str(v.media?.original_media_id)].filter(Boolean), // boosted Reels carry both
        text: str(v.text),
      });
    }

    for (const m of list(entry.messaging)) {
      const at = when(m?.timestamp ?? entry.time);
      const metaId = str(m?.postback?.mid) || str(m?.message?.mid);
      if (!metaId || !recent(at)) continue;
      if (m.message?.is_echo) {
        const text = str(m.message.text) || str(m.message.attachments?.[0]?.payload?.generic?.elements?.[0]?.title);
        const personId = str(m.recipient?.id);
        if (text && personId) events.push({ type: "echo", at, personId, metaId, text });
        continue;
      }
      const personId = str(m.sender?.id);
      if (!personId || personId === accountId) continue;
      const runId = /^run:([\w-]{22})$/.exec(str(m.postback?.payload))?.[1];
      if (runId) events.push({ type: "tap", key: `m:${metaId}`, at, personId, runId });
      else if (str(m.message?.text)) events.push({ type: "text", key: `m:${metaId}`, at, personId, text: m.message.text });
    }
  }
  return events;
}

// ---- Sending ----

export const hashBody = (text: string) => createHash("sha256").update(text.trim()).digest("base64url");

type Link = { title: string; url: string };
const withLinks = (title: string, runId: string, links: Link[]) => [{ type: "postback", title, payload: `run:${runId}` }, ...links.map((l) => ({ type: "web_url", ...l }))];

export const button = (text: string, title: string, runId: string, links: Link[] = []) => ({
  attachment: {
    type: "template",
    payload: { template_type: "button", text, buttons: withLinks(title, runId, links) },
  },
});
/** The same with a picture, which Instagram crops to a square. */
export const card = (picture: string, text: string, subtitle: string, title: string, runId: string, links: Link[] = []) => ({
  attachment: {
    type: "template",
    payload: { template_type: "generic", elements: [{ title: text, ...(subtitle && { subtitle }), image_url: picture, buttons: withLinks(title, runId, links) }] },
  },
});
export const linkButtons = (text: string, links: Link[]) => ({
  attachment: {
    type: "template",
    payload: { template_type: "button", text, buttons: links.map((l) => ({ type: "web_url", ...l })) },
  },
});

/**
 * temporary: try again later. limited: stop until retryAt. auth, blocked: stop everything.
 * permanent: never works. unknown: no answer, so it may or may not have been sent.
 */
export type Failure = "temporary" | "limited" | "auth" | "blocked" | "permanent" | "unknown";

export class MetaError extends Error {
  constructor(readonly kind: Failure, readonly code: string, readonly retryMs = 0) {
    super(`${kind} ${code}`); // Meta's own message is left out: it can contain IDs
  }
}

/** What may go in a log. Database errors carry the query's values, which include people's IDs and usernames. */
export function safeError(e: unknown): string {
  if (e instanceof MetaError) return e.message;
  const { name, code, cause } = (e ?? {}) as { name?: string; code?: unknown; cause?: { code?: unknown } };
  return [name ?? "Error", cause?.code ?? code].filter(Boolean).join(" ");
}

/** Replaces database errors in what's about to be logged, wherever they come from: our code, Next.js or Better Auth. */
export function safeLog(args: unknown[]): unknown[] {
  const fromDatabase = (e: unknown): boolean =>
    typeof e === "string" ? e.includes("Failed query:") : e instanceof Error && (e.message.includes("Failed query:") || "query" in e || "parameters" in e || fromDatabase(e.cause));
  return args.map((a) => (fromDatabase(a) ? `database error: ${safeError(a)}` : a));
}

const LIMITED = new Set([4, 17, 613, 80002, 80006]);

export function classify(status: number, error: any, waitMinutes: number): MetaError {
  const code = Number(error?.code);
  const label = error?.code === undefined ? `http ${status}` : [code, error.error_subcode].filter(Boolean).join("/");
  if (LIMITED.has(code) || status === 429) return new MetaError("limited", label, waitMinutes * 60_000 || HOUR);
  if (code === 190) return new MetaError("auth", label);
  if (error?.error_subcode === 2534029) return new MetaError("blocked", label);
  if (code === 1 || code === 2) return new MetaError("temporary", label);
  if (error?.code === undefined) return new MetaError("unknown", label); // not Meta's error format, e.g. a gateway page
  return new MetaError(status >= 500 ? "temporary" : "permanent", label);
}

/** The highest percentage in Meta's usage headers, and the wait it asks for in minutes. */
export function usage(headers: Headers) {
  let percent = 0;
  let minutes = 0;
  const visit = (value: unknown, key = "") => {
    if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) visit(v, k);
    else if (key === "estimated_time_to_regain_access") minutes = Math.max(minutes, Number(value) || 0);
    else if (/^(call_count|total_cputime|total_time)$/.test(key)) percent = Math.max(percent, Number(value) || 0);
  };
  for (const name of ["x-app-usage", "x-business-use-case-usage"]) {
    try {
      visit(JSON.parse(headers.get(name) ?? "null"));
    } catch {} // a header we can't read just means no early warning
  }
  return { percent, minutes };
}

export type Meta = ReturnType<typeof metaClient>;

const COVER = "media_type,thumbnail_url,media_url";
const coverOf = (m: any) => str(m?.thumbnail_url) || (m?.media_type === "VIDEO" ? null : str(m?.media_url) || null);

export function metaClient(o: { url: string; token: string; secret: string; accountId: string }) {
  const proof = createHmac("sha256", o.secret).update(o.token).digest("hex");

  async function call(path: string, query: Record<string, string>, body?: object) {
    let response: Response;
    let json: any;
    try {
      response = await fetch(`${o.url}${path}?${new URLSearchParams({ ...query, appsecret_proof: proof })}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${o.token}`, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
      });
      json = await response.json().catch(() => null);
    } catch (e) {
      throw new MetaError("unknown", e instanceof Error ? e.name : "network");
    }
    const { percent, minutes } = usage(response.headers);
    if (!response.ok) throw classify(response.status, json?.error, minutes);
    return { json, percent };
  }

  return {
    async send(recipient: { id: string } | { comment_id: string }, message: object) {
      const { json, percent } = await call(`/${o.accountId}/messages`, {}, { recipient, message });
      return { metaId: str(json?.message_id) || null, recipientId: str(json?.recipient_id) || null, percent };
    },
    async publicReply(commentId: string, message: string) {
      const { json, percent } = await call(`/${encodeURIComponent(commentId)}/replies`, {}, { message });
      return { metaId: str(json?.id) || null, recipientId: null, percent };
    },
    /** The connected account's own name and picture. */
    async profile() {
      const { json } = await call(`/${o.accountId}`, { fields: "username,profile_picture_url" });
      return { username: str(json?.username) || null, pictureUrl: str(json?.profile_picture_url) || null };
    },
    /** The newest Reels and posts, up to 200. */
    async media() {
      const fields = `id,caption,media_product_type,permalink,timestamp,comments_count,${COVER}`;
      const items: any[] = [];
      let after = "";
      do {
        const { json } = await call(`/${o.accountId}/media`, { fields, limit: "50", ...(after && { after }) });
        items.push(...list(json?.data));
        after = json?.paging?.next ? str(json.paging.cursors?.after) : "";
      } while (after && items.length < 200);
      return items
        .filter((m) => str(m?.id) && str(m.permalink).startsWith("https://www.instagram.com/") && !Number.isNaN(Date.parse(m.timestamp)))
        .map((m) => ({
          id: m.id as string,
          type: str(m.media_product_type) || str(m.media_type),
          caption: str(m.caption),
          permalink: m.permalink as string,
          thumbnailUrl: coverOf(m),
          postedAt: new Date(m.timestamp),
          comments: Number(m.comments_count) || 0,
        }));
    },
    /** The cover of the post a comment is on. Asked for each time, because the links stop working after a few days. */
    async coverFor(commentId: string) {
      const { json } = await call(`/${encodeURIComponent(commentId)}`, { fields: `media{${COVER}}` });
      return coverOf(json?.media);
    },
    /** One page of a post's comments, newest first. Instagram leaves some out, so this can't replace notifications. */
    async comments(mediaId: string, after = "") {
      const fields = "id,text,timestamp,hidden,from,replies{from}";
      const { json, percent } = await call(`/${encodeURIComponent(mediaId)}/comments`, { fields, limit: "50", ...(after && { after }) });
      return {
        comments: list(json?.data)
          .filter((c) => str(c?.id) && str(c.from?.id) && !Number.isNaN(Date.parse(c.timestamp)))
          .map((c) => ({
            id: c.id as string,
            at: new Date(c.timestamp),
            personId: c.from.id as string,
            username: str(c.from.username) || null,
            text: str(c.text),
            hidden: c.hidden === true,
            answered: list(c.replies?.data).some((r) => r?.from?.id === o.accountId),
          })),
        after: json?.paging?.next ? str(json.paging.cursors?.after) : "",
        percent,
      };
    },
    /** An undefined "follows" means Meta didn't say, which is not the same as "not following". */
    async person(personId: string): Promise<{ follows?: boolean; username?: string; percent: number }> {
      const { json, percent } = await call(`/${encodeURIComponent(personId)}`, { fields: "username,is_user_follow_business" });
      return {
        follows: typeof json?.is_user_follow_business === "boolean" ? json.is_user_follow_business : undefined,
        username: str(json?.username) || undefined,
        percent,
      };
    },
  };
}
