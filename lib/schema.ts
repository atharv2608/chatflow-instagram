import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  json,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Row-level security is on for every table with no policies. The app connects as the table
// owner, so it isn't affected, but Supabase's public Data API roles get nothing.

/** The Instagram account a row belongs to. IDs of people are only meaningful within one account. */
const accountId = () => text("account_id").notNull();
const time = (name: string) => timestamp(name, { withTimezone: true });
const created = () => time("created_at").notNull().defaultNow();
const updated = () => time("updated_at").notNull().defaultNow();

// Better Auth tables. Property names must match its field names.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull(),
  image: text("image"),
  createdAt: created(),
  updatedAt: updated(),
}).enableRLS();

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    expiresAt: time("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index().on(t.userId)],
).enableRLS();

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: time("access_token_expires_at"),
    refreshTokenExpiresAt: time("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index().on(t.userId)],
).enableRLS();

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: time("expires_at").notNull(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index().on(t.identifier)],
).enableRLS();

export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
}).enableRLS();

// ---- Automations ----

export const automations = pgTable("automations", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  name: text("name").notNull(),
  status: text("status", { enum: ["draft", "live", "paused", "archived"] }).notNull().default("draft"),
  mediaId: text("media_id"), // null means any post, "" means not chosen yet
  anyComment: boolean("any_comment").notNull().default(false), // otherwise only the keywords below
  keywords: text("keywords").array().notNull().default([]),
  excluded: text("excluded").array().notNull().default([]),
  dmKeyword: boolean("dm_keyword").notNull().default(false), // the keywords also work when sent as a DM
  versionId: uuid("version_id").references((): AnyPgColumn => automationVersions.id),
  liveSince: time("live_since"), // when it went live, or last changed which comments it answers. Older comments are left alone
  createdAt: created(),
  updatedAt: updated(),
}).enableRLS();

/** The first DM's options. */
const firstExtras = () => ({
  cover: boolean("cover").notNull().default(false), // a card with the Reel's cover. first_text is then its title
  coverText: text("cover_text").notNull().default(""), // the line under the title
  firstLinks: json("first_links").$type<{ url: string; label: string }[]>().notNull().default([]), // link buttons after the main one
});

/** What an automation says. Never edited: a change adds a row, so conversations in progress don't change. */
export const automationVersions = pgTable("automation_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  automationId: uuid("automation_id").notNull().references(() => automations.id, { onDelete: "cascade" }),
  firstText: text("first_text").notNull(),
  buttonLabel: text("button_label").notNull(),
  ...firstExtras(),
  followMode: text("follow_mode", { enum: ["require", "ask", "off"] }).notNull().default("require"),
  followText: text("follow_text").notNull(),
  followLabel: text("follow_label").notNull(),
  contentText: text("content_text").notNull(),
  linkUrl: text("link_url"),
  linkLabel: text("link_label"),
  moreLinks: json("more_links").$type<{ url: string; label: string }[]>().notNull().default([]), // the second and third link buttons
  publicReplies: text("public_replies").array().notNull().default([]),
  createdAt: created(),
}).enableRLS();

/** One row: the texts a new automation starts with. The starting texts are copied, so a change here never touches existing ones. */
export const defaults = pgTable(
  "defaults",
  {
    id: boolean("id").primaryKey().default(true),
    publicReplies: text("public_replies").array().notNull(),
    firstText: text("first_text").notNull(),
    buttonLabel: text("button_label").notNull(),
    ...firstExtras(),
    followMode: text("follow_mode", { enum: ["require", "ask", "off"] }).notNull(),
    followText: text("follow_text").notNull(),
    followLabel: text("follow_label").notNull(),
  },
  (t) => [check("defaults_one_row", sql`${t.id}`)],
).enableRLS();

/** Each account's Reels and posts, for the picker. */
export const media = pgTable("media", {
  id: text("id").primaryKey(),
  accountId: accountId(),
  type: text("type").notNull(),
  caption: text("caption").notNull(),
  permalink: text("permalink").notNull(),
  thumbnailUrl: text("thumbnail_url"), // Instagram's links stop working after a few days
  postedAt: time("posted_at").notNull(),
  comments: integer("comments").notNull(),
  syncedAt: time("synced_at").notNull(),
}).enableRLS();

/** One person going through one automation. The times are the funnel. */
export const runs = pgTable(
  "runs",
  {
    id: text("id").primaryKey(), // random, because it's in button payloads and links
    accountId: accountId(),
    automationId: uuid("automation_id").notNull().references(() => automations.id),
    versionId: uuid("version_id").notNull().references(() => automationVersions.id),
    source: text("source", { enum: ["comment", "dm"] }).notNull(),
    personId: text("person_id").notNull(),
    recipientId: text("recipient_id"), // the ID Meta returned for the first DM
    username: text("username"),
    commentId: text("comment_id").unique(), // so a comment delivered twice starts one run
    missed: boolean("missed").notNull().default(false), // Instagram didn't notify us of the comment: we found it ourselves
    startedAt: time("started_at").notNull(),
    firstDmAt: time("first_dm_at"),
    tappedAt: time("tapped_at"),
    followedAt: time("followed_at"),
    deliveredAt: time("delivered_at"),
    clickedAt: time("clicked_at"),
    failedAt: time("failed_at"),
    failReason: text("fail_reason"),
    notFollowing: integer("not_following").notNull().default(0),
    promptedAt: time("prompted_at"),
    followCheckAt: time("follow_check_at"), // when to ask again whether they still follow. Null when done
    unfollowedAt: time("unfollowed_at"), // when we noticed, not when it happened. Null again if they come back
    followUnknown: boolean("follow_unknown").notNull().default(false), // the last check got no answer about them
  },
  (t) => [
    uniqueIndex("runs_one_open").on(t.automationId, t.personId).where(sql`${t.failedAt} is null`),
    index().on(t.personId),
    index().on(t.recipientId),
    index().on(t.versionId),
    index("runs_follow_check").on(t.accountId, t.followCheckAt).where(sql`${t.followCheckAt} is not null`),
  ],
).enableRLS();

/** One row per call that sends something. A retry is a new row, so every attempt is on record. */
export const messages = pgTable(
  "messages",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    accountId: accountId(),
    runId: text("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(), // the event this answers. Meta can deliver one twice; the unique key below stops the second
    step: text("step", { enum: ["first_dm", "answer", "follow_ask", "public_reply"] }).notNull(),
    attempt: integer("attempt").notNull().default(1),
    tries: integer("tries").notNull().default(0), // earlier attempts that got an error or no answer. Rate limits don't count
    kind: text("kind", { enum: ["card", "button", "text", "prompt", "content", "ask", "public"] }),
    // queued > claimed > sending > sent, failed or unknown. Skipped means no call was needed.
    status: text("status", {
      enum: ["queued", "claimed", "sending", "sent", "failed", "unknown", "skipped"],
    }).notNull().default("queued"),
    eventAt: time("event_at").notNull(),
    dueAt: time("due_at").notNull(),
    startedAt: time("started_at"), // set only if Meta was, or is about to be, called
    finishedAt: time("finished_at"),
    metaId: text("meta_id"),
    bodyHash: text("body_hash"), // matches Meta's copy of the message to this row
    reason: text("reason"),
  },
  (t) => [
    unique().on(t.trigger, t.step, t.attempt),
    index().on(t.runId),
    index("messages_waiting").on(t.accountId, t.step, t.eventAt).where(sql`${t.status} = 'queued'`),
    index("messages_open").on(t.startedAt).where(sql`${t.status} in ('claimed', 'sending', 'unknown')`),
    index("messages_rate").on(t.accountId, t.step, t.startedAt),
  ],
).enableRLS();

/** One row per account. It starts paused, so nothing is sent until the owner turns it on. */
export const settings = pgTable("settings", {
  accountId: text("account_id").primaryKey(),
  username: text("username"),
  pictureUrl: text("picture_url"), // stops working after a few days, so it's renewed daily
  paused: boolean("paused").notNull().default(true),
  pauseReason: text("pause_reason"),
  forceAsk: boolean("force_ask").notNull().default(false), // treat Require as Ask everywhere
  tokenVersion: integer("token_version").notNull().default(1),
  lastEventAt: time("last_event_at"), // when Instagram last sent us anything, to the minute
  workerUntil: time("worker_until"), // a worker is running until this time
  sweepAt: time("sweep_at"), // when missed comments may be looked for again
}).enableRLS();

/** Separate queues, so a limit on one never slows the others. */
export const lanes = pgTable("lanes", {
  accountId: accountId(),
  name: text("name", { enum: ["answers", "first", "public"] }).notNull(),
  blockedUntil: time("blocked_until"),
  reason: text("reason"),
  failures: integer("failures").notNull().default(0), // permanent failures in a row
}, (t) => [primaryKey({ columns: [t.accountId, t.name] })]).enableRLS();
