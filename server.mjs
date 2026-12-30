// Feasibility spike (PRD §17): comment -> private reply -> user taps the button or replies -> follower check -> resource.txt.
// Run:  node --env-file=.env server.mjs
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const E = process.env;
for (const k of ["IG_ACCESS_TOKEN", "META_APP_SECRET", "WEBHOOK_VERIFY_TOKEN"])
  if (!E[k]) throw new Error(`${k} is missing from .env`);

const GRAPH = E.GRAPH_URL || "https://graph.facebook.com/v27.0";
const KEYWORD = (E.TEST_KEYWORD || "CFTEST").toUpperCase();
const RESOURCE = readFileSync(E.RESOURCE_FILE || "resource.txt", "utf8").trim();
const bytes = Buffer.byteLength(RESOURCE);
if (!bytes || bytes > 1000) throw new Error(`resource.txt is ${bytes} bytes; Meta allows 1-1000 per message`);
const MEDIA = E.TEST_MEDIA_ID; // unset = log only, never send

const db = new DatabaseSync(E.DB_PATH || "spike.db");
db.exec(`CREATE TABLE IF NOT EXISTS deliveries (id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, body TEXT);
         CREATE TABLE IF NOT EXISTS seen (key TEXT PRIMARY KEY);
         CREATE TABLE IF NOT EXISTS waiting (igsid TEXT PRIMARY KEY)`);
const firstTime = (key) => db.prepare("INSERT OR IGNORE INTO seen VALUES (?)").run(key).changes === 1;

// Comments and DMs are written by strangers, so line breaks and terminal control codes are removed.
const clean = (v) => (typeof v === "string" ? v.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ") : v);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a.map(clean));

async function graph(path, body) {
  const res = await fetch(GRAPH + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${E.IG_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json.error ?? {};
    throw Object.assign(new Error(`HTTP ${res.status} code=${e.code} subcode=${e.error_subcode}: ${e.message}`), { rejected: true });
  }
  return json;
}

const [me] = (await graph("/me/assigned_instagram_accounts?fields=id,username")).data ?? [];
if (!me) throw new Error("This token has no Instagram account assigned");
const send = (recipient, message) => graph(`/${me.id}/messages`, { recipient, message });
const withButton = (text, title) => ({ attachment: { type: "template", payload: {
  template_type: "button", text, buttons: [{ type: "postback", title, payload: "GET_LINK" }] } } });

async function onComment(c) {
  const id = c.comment_id ?? c.id;
  log(`COMMENT from @${c.from?.username} on ${c.media?.media_product_type} ${c.media?.id}: ${c.text}`);
  const words = (c.text ?? "").toUpperCase().split(/[^\p{L}\p{N}]+/u);
  if (!id || !MEDIA || c.media?.id !== MEDIA || c.from?.id === me.id || !words.includes(KEYWORD)) return;
  if (!firstTime(`comment:${id}`)) return;
  const sent = await send({ comment_id: id }, withButton("Hey! Tap below and I'll send you the list.", "Send me the list"))
    .catch((e) => { // Meta's docs don't say buttons work in private replies, so fall back to text if refused
      if (!e.rejected) throw e; // timeout: it may have been sent, so don't risk a second one
      log("BUTTON REPLY refused, trying text:", e.message);
      return send({ comment_id: id }, { text: "Hey! Reply YES and I'll send you the list." });
    });
  db.prepare("INSERT OR IGNORE INTO waiting VALUES (?)").run(sent.recipient_id);
  log("PRIVATE REPLY ok");
}

async function onMessage(m) {
  const igsid = m.sender?.id;
  const tapped = m.postback?.payload === "GET_LINK";
  if (!igsid || !(tapped || (m.message?.text && !m.message.is_echo))) return;
  log(`${tapped ? "BUTTON TAP" : "DM"} from ${igsid}`);
  // Only people who got our private reply; every other DM is left alone.
  if (!db.prepare("SELECT 1 FROM waiting WHERE igsid = ?").get(igsid)) return;
  if (!firstTime(`message:${(m.postback ?? m.message).mid}`)) return;

  let follows; // stays undefined when the check fails: unavailable is NOT "not following"
  try {
    follows = (await graph(`/${igsid}?fields=is_user_follow_business`)).is_user_follow_business;
  } catch (e) {
    log("FOLLOWER CHECK failed:", e.message);
  }
  log("FOLLOWER CHECK:", follows ?? "unavailable");

  if (follows === true) {
    await send({ id: igsid }, { text: RESOURCE });
    db.prepare("DELETE FROM waiting WHERE igsid = ?").run(igsid);
    log("RESOURCE DELIVERED");
  } else {
    await send({ id: igsid }, follows === false
      ? withButton(`Follow @${me.username}, then tap below and I'll send it.`, "I'm following now")
      // Meta doesn't say a tap counts as consent for the follower check; a typed reply does, so ask for one.
      : { text: "I couldn't check that just now. Please reply YES and I'll try again." });
  }
}

// ponytail: one in-process queue, at-most-once (a failed send is logged, not retried). Real job queue comes with the MVP.
let queue = Promise.resolve();
const enqueue = (fn, arg) => (queue = queue.then(() => fn(arg)).catch((e) => log("FAILED", fn.name, e.message)));

function validSignature(raw, header = "") {
  const want = Buffer.from("sha256=" + createHmac("sha256", E.META_APP_SECRET).update(raw).digest("hex"));
  const got = Buffer.from(header);
  return got.length === want.length && timingSafeEqual(got, want);
}

export const server = createServer(async (req, res) => {
  const end = (code, text = "") => res.writeHead(code, { "Content-Type": "text/plain" }).end(text);
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname !== "/webhooks/instagram") return end(404);
    if (req.method === "GET") {
      const q = url.searchParams;
      const ok = q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === E.WEBHOOK_VERIFY_TOKEN;
      log("WEBHOOK VERIFY", ok ? "ok" : "rejected");
      return ok ? end(200, q.get("hub.challenge") ?? "") : end(403);
    }
    if (req.method !== "POST") return end(405);

    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      if ((size += chunk.length) > 5_000_000) return end(413);
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    if (!validSignature(raw, req.headers["x-hub-signature-256"])) {
      log("REJECTED: bad signature");
      return end(401);
    }
    const body = JSON.parse(raw);
    db.prepare("INSERT INTO deliveries (body) VALUES (?)").run(raw.toString());
    end(200);

    for (const entry of body.entry ?? []) {
      // Unified Login nests under changes[]; the older login puts field/value on the entry itself.
      for (const c of entry.changes ?? [entry]) {
        if (c.field) log("EVENT", c.field);
        if (c.field === "comments" && c.value) enqueue(onComment, c.value);
      }
      for (const m of entry.messaging ?? []) enqueue(onMessage, m);
    }
  } catch (e) {
    log("REQUEST ERROR", e.message);
    if (!res.headersSent) end(400);
  }
});

server.listen(E.PORT || 3000, "127.0.0.1", () => {
  log(`Connected as @${me.username}, listening on port ${server.address().port}`);
  log(MEDIA ? `Will reply to "${KEYWORD}" on media ${MEDIA}` : "LOG ONLY: set TEST_MEDIA_ID in .env to allow replies");
});
