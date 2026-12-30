import { generateKeyPairSync, sign } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAuth, handleAuth } from "../lib/auth";
import * as schema from "../lib/schema";

const APP = "https://chatflow.test";
const OWNER = { sub: "owner-id", email: "owner@example.com", email_verified: true, name: "Owner" };
const COOKIE = "__Host-cf.session_token";

// A stand-in for Google that signs real ID tokens, so the library's own checks still run.
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
function idToken(claims: object) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "RS256", kid: "k1" })}.${b64({ iss: "https://accounts.google.com", aud: "client", iat: now, exp: now + 3600, ...claims })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}

let db: ReturnType<typeof drizzle<typeof schema>>;
let auth: ReturnType<typeof createAuth>;

beforeEach(async () => {
  db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  auth = createAuth(db, {
    BETTER_AUTH_URL: APP,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    OWNER_EMAIL: OWNER.email,
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "secret",
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const call = (method: string, path: string, { body, ...headers }: Record<string, string> = {}) =>
  handleAuth(
    auth,
    new Request(`${APP}/api/auth${path}`, {
      method,
      body,
      headers: { origin: APP, "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
    }),
  );
const start = (headers = {}) =>
  call("POST", "/sign-in/social", { body: JSON.stringify({ provider: "google", callbackURL: "/" }), ...headers });
const cookies = (response: Response) => response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

async function signIn(profile: object) {
  const started = await start();
  expect(started.status).toBe(200);
  const google = new URL((await started.json()).url);
  expect(google.origin).toBe("https://accounts.google.com");
  const nonce = google.searchParams.get("nonce");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://oauth2.googleapis.com/token"))
      return Response.json({
        access_token: "google-access",
        refresh_token: "google-refresh",
        token_type: "Bearer",
        expires_in: 3600,
        id_token: idToken({ ...profile, ...(nonce && { nonce }) }),
      });
    if (url.startsWith("https://www.googleapis.com/oauth2/v3/certs"))
      return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
    throw new Error(`Unexpected request to ${url}`);
  });
  const state = google.searchParams.get("state");
  return call("GET", `/callback/google?code=abc&state=${state}`, { cookie: cookies(started) });
}

async function expectRefused(response: Response, reason: string) {
  const location = new URL(response.headers.get("location")!, APP);
  expect(location.pathname).toBe("/login");
  expect(location.searchParams.get("error")).toBe(reason);
  expect(response.headers.getSetCookie().join()).not.toContain(`${COOKIE}=`);
}
const getSession = (cookie: string) => auth.api.getSession({ headers: new Headers({ cookie }) });

test("the owner can sign in, with a locked-down cookie and no Google tokens kept", async () => {
  const response = await signIn(OWNER);
  expect(new URL(response.headers.get("location")!, APP).pathname).toBe("/");

  const cookie = response.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`))!;
  expect(cookie).toMatch(/; Secure/i);
  expect(cookie).toMatch(/; HttpOnly/i);
  expect(cookie).toMatch(/; SameSite=Lax/i);
  expect(cookie).toMatch(/; Path=\/(;|$)/i);
  expect(cookie).not.toMatch(/; Domain=/i);

  expect((await getSession(cookies(response)))?.user.email).toBe(OWNER.email);
  expect(await db.select().from(schema.account)).toMatchObject([
    { accountId: OWNER.sub, accessToken: null, refreshToken: null, idToken: null },
  ]);
  expect((await signIn(OWNER)).headers.getSetCookie().join()).toContain(`${COOKIE}=`);
});

test("nobody else can create an account", async () => {
  await expectRefused(await signIn({ ...OWNER, sub: "x", email: "stranger@example.com" }), "not_owner");
  await expectRefused(await signIn({ ...OWNER, email_verified: false }), "not_owner");
  expect(await db.select().from(schema.user)).toEqual([]);
  expect(await db.select().from(schema.session)).toEqual([]);
});

test("after the first sign-in, the owner is tied to one Google account", async () => {
  await signIn(OWNER);
  await expectRefused(await signIn({ ...OWNER, sub: "another-account" }), "account_not_linked");
  await expectRefused(await signIn({ ...OWNER, email: "changed@example.com" }), "not_owner");
  expect(await db.select().from(schema.session)).toHaveLength(1);
});

test("missing, forged and signed-out sessions are refused", async () => {
  const cookie = cookies(await signIn(OWNER));
  expect(await getSession("")).toBeNull();
  expect(await getSession(`${COOKIE}=forged.signature`)).toBeNull();
  expect((await call("POST", "/sign-out", { cookie, body: "{}" })).status).toBe(200);
  expect(await getSession(cookie)).toBeNull();
});

test("a session ends 7 days after sign-in even when it's used", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  const cookie = cookies(await signIn(OWNER));
  const DAY = 86_400_000;
  vi.setSystemTime(Date.now() + 6 * DAY);
  expect(await getSession(cookie)).not.toBeNull();
  vi.setSystemTime(Date.now() + DAY + 1000);
  expect(await getSession(cookie)).toBeNull();
});

test("only three sign-in routes exist", async () => {
  for (const [method, path] of [
    ["POST", "/sign-up/email"],
    ["POST", "/sign-in/email"],
    ["POST", "/link-social"],
    ["POST", "/update-user"],
    ["GET", "/get-session"],
    ["GET", "/list-sessions"],
    ["GET", "/sign-in/social"],
    ["POST", "/callback/google"],
    ["GET", "/error"],
    ["POST", "/sign-in//social"],
  ] as const)
    expect((await call(method, path, method === "POST" ? { body: "{}" } : {})).status, path).toBe(404);
});

test("other websites can't use the sign-in routes, and an ID token can't skip Google", async () => {
  const cookie = cookies(await signIn(OWNER));
  expect((await call("POST", "/sign-out", { cookie, body: "{}", origin: "https://evil.test" })).status).toBe(403);
  expect(await getSession(cookie)).not.toBeNull();
  const evil = JSON.stringify({ provider: "google", callbackURL: "https://evil.test" });
  expect((await call("POST", "/sign-in/social", { body: evil })).status).toBe(403);
  const direct = JSON.stringify({ provider: "google", idToken: { token: idToken(OWNER) } });
  const response = await call("POST", "/sign-in/social", { body: direct });
  expect(response.ok).toBe(false);
  expect(response.headers.getSetCookie().join()).not.toContain(`${COOKIE}=`);
});

test("repeated sign-in attempts are limited, and the count is kept in the database", async () => {
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await start()).status);
  expect(statuses).toContain(429);
  expect((await db.select().from(schema.rateLimit)).length).toBeGreaterThan(0);
});

test("every table has row-level security and no policies", async () => {
  const { rows } = await db.execute(sql`
    select c.relname, c.relrowsecurity as rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(row).toMatchObject({ rls: true, policies: 0 });
});
