// Runs the real server against a fake Graph API. Run: node test.mjs   (never contacts Meta)
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

const RESOURCE = readFileSync("resource.txt", "utf8").trim();
const sent = [];
let follows = false, failReply = false, noButtons = false;
const textOf = (m) => m.message.text ?? m.message.attachment.payload.text;
const fake = createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  const reply = (code, o) => res.writeHead(code).end(JSON.stringify(o));
  if (req.url.startsWith("/me/")) return reply(200, { data: [{ id: "ME", username: "me" }] });
  if (req.method === "POST") {
    const m = JSON.parse(b); sent.push(m);
    if (failReply || (noButtons && m.message.attachment)) return reply(400, { error: { code: 100, error_subcode: 2534001, message: "no thread" } });
    return reply(200, { recipient_id: "USER", message_id: "x" });
  }
  return follows === null ? reply(400, { error: { code: 230, message: "consent" } }) : reply(200, { is_user_follow_business: follows });
}).listen(0, "127.0.0.1");
await once(fake, "listening");

Object.assign(process.env, { GRAPH_URL: `http://127.0.0.1:${fake.address().port}`, DB_PATH: ":memory:", PORT: "0",
  IG_ACCESS_TOKEN: "t", META_APP_SECRET: "s", WEBHOOK_VERIFY_TOKEN: "v", TEST_MEDIA_ID: "REEL", TEST_KEYWORD: "TOOLS" });
const { server } = await import("./server.mjs");
if (!server.listening) await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}/webhooks/instagram`;

const post = async (entry, sig) => {
  const body = JSON.stringify({ object: "instagram", entry: [entry] });
  sig ??= "sha256=" + createHmac("sha256", "s").update(body).digest("hex");
  const r = await fetch(url, { method: "POST", body, headers: { "x-hub-signature-256": sig } });
  await sleep(80);
  return r.status;
};
const comment = (id, text, media = "REEL", from = "C") => ({ id: "ME", changes: [{ field: "comments",
  value: { comment_id: id, text, from: { id: from, username: "u" }, media: { id: media, media_product_type: "REELS" } } }] });
const dm = (mid, sender = "USER", extra = {}) => ({ id: "ME", messaging: [{ sender: { id: sender }, message: { mid, text: "YES", ...extra } }] });

const tap = (mid, payload = "GET_LINK") => ({ id: "ME", messaging: [{ sender: { id: "USER" }, postback: { mid, title: "t", payload } }] });

// handshake and signatures
const hs = (t) => fetch(`${url}?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${t}`);
assert.equal(await (await hs("v")).text(), "42");
assert.equal((await hs("wrong")).status, 403);
assert.equal(await post(comment("0", "TOOLS"), "sha256=bad"), 401);

// things that must never send
await post(comment("1", "toolset please"));
await post(comment("2", "TOOLS", "OTHER"));
await post(comment("3", "TOOLS", "REEL", "ME"));
await post(dm("m0", "STRANGER"));
await post(dm("m1"));
await post(tap("t0"));
assert.equal(sent.length, 0);

// happy path, with a duplicate delivery at each step
await post(comment("4", "tools, please!")); await post(comment("4", "tools, please!"));
assert.equal(sent.length, 1);
assert.deepEqual(sent[0].recipient, { comment_id: "4" });
assert.equal(sent[0].message.attachment.payload.buttons[0].payload, "GET_LINK");
await post(tap("tx", "SOMETHING_ELSE"));
await post(dm("echo", "USER", { is_echo: true }));
assert.equal(sent.length, 1);
await post(tap("m2")); await post(tap("m2"));
assert.equal(sent.length, 2); assert.match(textOf(sent[1]), /Follow @me/);
follows = null; await post(dm("m3"));
assert.match(sent[2].message.text, /couldn't check/);
follows = true; await post(tap("m4")); await post(dm("m5"));
assert.equal(sent.length, 4); assert.equal(sent[3].message.text, RESOURCE);

// a Meta error must not stop later events
failReply = true; await post(comment("5", "TOOLS"));
failReply = false; await post(comment("6", "TOOLS"));
assert.deepEqual(sent.at(-1).recipient, { comment_id: "6" });

// if Meta refuses the button, the same comment gets a text reply, and a typed YES still works
noButtons = true; await post(comment("7", "TOOLS"));
assert.deepEqual(sent.at(-1).recipient, { comment_id: "7" }); assert.match(sent.at(-1).message.text, /Reply YES/);
await post(dm("m6")); assert.equal(sent.at(-1).message.text, RESOURCE);

console.log("\nALL PASSED");
process.exit(0);
