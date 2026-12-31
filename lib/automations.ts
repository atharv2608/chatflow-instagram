import { and, count, desc, eq, isNotNull, max, ne, sql } from "drizzle-orm";
import * as z from "zod";
import type { Db } from "./ingest";
import { automations, automationVersions, defaults, media, runs, settings } from "./schema";
import { bytes, LIMITS as L, normalize } from "./text";
import { linksOf } from "./worker";

export const SIGN_IN_AGAIN = "For security, this needs a sign-in from the last 24 hours. Sign out, sign in again, then retry.";

const text = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer`);
const words = z
  .array(text(L.keyword))
  .max(L.keywords, `Use ${L.keywords} or fewer`)
  .transform((all) => [...new Map(all.filter(normalize).map((k) => [normalize(k), k])).values()]); // no blanks, no repeats

const address = z
  .string()
  .trim()
  .max(L.url)
  .refine((s) => {
    if (!s) return true;
    const url = URL.parse(s);
    return url?.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password;
  }, "Enter a full address that starts with https://");

// Rows without an address are allowed, and left out when saving.
const linkRows = (max: number) => z.array(z.object({ url: address, label: text(L.label) })).max(max);
const filled = <T extends { url: string }>(links: T[]) => links.filter((l) => l.url);

/** Everything the editor sends. Drafts may be incomplete, but never over a limit. */
const draftSchema = z.object({
  name: text(L.name).min(1, "Give it a name"),
  mediaId: z.string().regex(/^\d*$/).max(40).nullable(),
  anyComment: z.boolean(),
  keywords: words,
  excluded: words,
  dmKeyword: z.boolean(),
  publicReplies: z.array(text(L.reply)).max(L.replies).transform((all) => all.filter(Boolean)),
  firstText: text(L.buttonText).refine((s) => bytes(s) <= L.firstBytes, "This is too long for Instagram"),
  buttonLabel: text(L.label),
  cover: z.boolean(),
  coverText: text(L.card),
  firstLinks: linkRows(L.firstLinks),
  followMode: z.enum(["require", "ask", "off"]),
  followText: text(L.buttonText).refine((s) => bytes(s) <= L.textBytes, "This is too long for Instagram"),
  followLabel: text(L.label),
  contentText: z.string().trim().refine((s) => bytes(s) <= L.textBytes, "This is over Instagram's 1,000-byte limit"),
  links: linkRows(L.links),
});

/** What's also needed before it can go live. */
const liveSchema = draftSchema.superRefine((a, ctx) => {
  const need = (ok: unknown, field: Field, message: string) => ok || ctx.addIssue({ code: "custom", path: field.split("."), message });
  need(a.mediaId !== "", "mediaId", "Choose a Reel or post, or “Any Reel or post”");
  need(a.anyComment || a.keywords.length, "keywords", "Add at least one keyword, or choose “Any comment”");
  need(!a.dmKeyword || (!a.anyComment && a.keywords.length), "dmKeyword", "This needs at least one keyword");
  need(a.firstText, "firstText", "Write the first message");
  need(a.buttonLabel, "buttonLabel", "Name the button");
  need(!a.cover || a.firstText.length <= L.card, "firstText", `With the cover, use ${L.card} characters or fewer. The rest can go in the line below`);
  need(a.followMode === "off" || a.followText, "followText", "Write the message about following");
  need(a.followMode !== "require" || a.followLabel, "followLabel", "Name the button");
  need(a.contentText, "contentText", "Write the message people get");
  for (const key of ["firstLinks", "links"] as const) a[key].forEach((l, i) => need(!l.url || l.label, `${key}.${i}.label`, "Name the link button"));
  need(!a.links.some((l) => l.url) || a.contentText.length <= L.buttonText, "contentText", `With a link button, use ${L.buttonText} characters or fewer`);
});

export type Draft = z.input<typeof draftSchema>;
type Field = keyof Draft | `${"links" | "firstLinks"}.${number}.${"url" | "label"}`;
export type Errors = Partial<Record<Field | "form", string>>;
export type Saved = { id: string; errors?: undefined } | { errors: Errors };

function parse(input: unknown, live: boolean): { data: z.output<typeof draftSchema> } | { errors: Errors } {
  const result = (live ? liveSchema : draftSchema).safeParse(input);
  if (result.success) return { data: result.data };
  return { errors: errorsOf(result.error) };
}

function errorsOf(error: z.ZodError): Errors {
  const errors: Errors = {};
  for (const issue of error.issues) errors[((issue.path.length > 2 ? issue.path.join(".") : issue.path[0]) as Field) ?? "form"] ??= issue.message;
  return errors;
}

/** Two live automations of one account must never compete for the same comment or DM. */
async function conflict(tx: Db, accountId: string, id: string | null, a: { mediaId: string | null; anyComment: boolean; keywords: string[]; dmKeyword: boolean }): Promise<Errors | null> {
  const others = await tx
    .select()
    .from(automations)
    .where(and(eq(automations.accountId, accountId), eq(automations.status, "live"), id ? ne(automations.id, id) : undefined));
  const mine = new Set(a.keywords.map(normalize));
  for (const o of others) {
    const shared = o.keywords.find((k) => mine.has(normalize(k)));
    if (o.mediaId === a.mediaId) {
      if (a.anyComment && o.anyComment) return { keywords: `“${o.name}” already answers any comment there` };
      if (!a.anyComment && !o.anyComment && shared) return { keywords: `“${o.name}” already uses “${shared}” there` };
    }
    if (a.dmKeyword && o.dmKeyword && shared) return { dmKeyword: `“${o.name}” already answers “${shared}” sent as a DM` };
  }
  return null;
}

const contentOf = ({ links, ...a }: z.output<typeof draftSchema>) => {
  const [first, ...moreLinks] = filled(links);
  return {
    firstText: a.firstText,
    buttonLabel: a.buttonLabel,
    cover: a.cover,
    coverText: a.coverText,
    firstLinks: filled(a.firstLinks),
    followMode: a.followMode,
    followText: a.followText,
    followLabel: a.followLabel,
    contentText: a.contentText,
    linkUrl: first?.url ?? null,
    linkLabel: first?.label || null,
    moreLinks,
    publicReplies: a.publicReplies,
  };
};

/** Waits for any other change to this account's automations to finish, so two can't both go live with the same keyword. */
async function lock(tx: Db, accountId: string) {
  await tx.insert(settings).values({ accountId }).onConflictDoNothing();
  await tx.select({ id: settings.accountId }).from(settings).where(eq(settings.accountId, accountId)).for("update");
}

/** Creates an automation in an account, or changes one. A live one has to stay complete. Without mayBeLive, only drafts can be saved. */
export async function saveAutomation(db: Db, target: { accountId: string } | { id: string }, input: unknown, goLive: boolean, { mayBeLive = true, now = new Date() } = {}): Promise<Saved> {
  return db.transaction(async (tx) => {
    const id = "id" in target ? target.id : null;
    const [owner] = "id" in target ? await tx.select({ accountId: automations.accountId }).from(automations).where(eq(automations.id, target.id)) : [target];
    if (!owner) return { errors: { form: "This automation no longer exists" } };
    const { accountId } = owner;
    await lock(tx, accountId);
    const [current] = id
      ? await tx.select().from(automations).leftJoin(automationVersions, eq(automationVersions.id, automations.versionId)).where(eq(automations.id, id))
      : [];
    if (id && !current) return { errors: { form: "This automation no longer exists" } };
    const status = goLive ? "live" : (current?.automations.status ?? "draft");
    const live = status === "live";
    // Including one that was live before: someone could pause it, change it and wait for the owner to resume it.
    if ((live || (current && status !== "draft")) && !mayBeLive) return { errors: { form: SIGN_IN_AGAIN } };

    const parsed = parse(input, live);
    if ("errors" in parsed) return parsed;
    const a = parsed.data;
    if (live) {
      if (a.mediaId) {
        const [post] = await tx.select({ id: media.id }).from(media).where(and(eq(media.id, a.mediaId), eq(media.accountId, accountId)));
        if (!post) return { errors: { mediaId: "That post wasn't found. Refresh the list and choose again" } };
      }
      const errors = await conflict(tx, accountId, id, a);
      if (errors) return { errors };
    }

    const rules = { name: a.name, mediaId: a.mediaId, anyComment: a.anyComment, keywords: a.keywords, excluded: a.excluded, dmKeyword: a.dmKeyword, status, updatedAt: now } as const;
    // Changing which comments it answers starts afresh, so a new keyword never reaches back to old comments.
    const before = current?.automations;
    const unchanged = before?.status === "live" && (["mediaId", "anyComment", "keywords", "excluded"] as const).every((k) => JSON.stringify(before[k]) === JSON.stringify(rules[k]));
    const liveSince = live && !unchanged ? now : before?.liveSince;
    const [row] = current
      ? await tx.update(automations).set({ ...rules, liveSince }).where(eq(automations.id, current.automations.id)).returning({ id: automations.id })
      : await tx.insert(automations).values({ ...rules, liveSince, accountId }).returning({ id: automations.id });

    // People in progress keep the version they started with, so a change adds a new one.
    const content = contentOf(a);
    const old = current?.automation_versions;
    const same = old && Object.entries(content).every(([k, v]) => JSON.stringify(old[k as keyof typeof content]) === JSON.stringify(v));
    if (!same) {
      const [version] = await tx.insert(automationVersions).values({ ...content, automationId: row!.id }).returning({ id: automationVersions.id });
      await tx.update(automations).set({ versionId: version!.id }).where(eq(automations.id, row!.id));
    }
    return { id: row!.id };
  });
}

export async function getAutomation(db: Db, id: string) {
  const [row] = await db
    .select()
    .from(automations)
    .innerJoin(automationVersions, eq(automationVersions.id, automations.versionId))
    .leftJoin(media, eq(media.id, automations.mediaId))
    .where(eq(automations.id, id));
  if (!row) return null;
  const { automations: a, automation_versions: v, media: post } = row;
  const draft: Draft = {
    name: a.name, mediaId: a.mediaId, anyComment: a.anyComment, keywords: a.keywords, excluded: a.excluded, dmKeyword: a.dmKeyword,
    publicReplies: v.publicReplies, firstText: v.firstText, buttonLabel: v.buttonLabel, cover: v.cover, coverText: v.coverText, firstLinks: v.firstLinks, followMode: v.followMode,
    followText: v.followText, followLabel: v.followLabel, contentText: v.contentText, links: linksOf(v),
  };
  return { id: a.id, accountId: a.accountId, status: a.status, post, draft };
}

/** What a new automation starts with, until the owner saves their own texts. */
const STARTER: Draft = {
  name: "New automation",
  mediaId: "",
  anyComment: false,
  keywords: [],
  excluded: [],
  dmKeyword: false,
  publicReplies: ["Sent! Check your DMs 📩"],
  firstText: "Hey! Tap below and I’ll send it to you.",
  buttonLabel: "Send it to me",
  cover: false,
  coverText: "",
  firstLinks: [],
  followMode: "require",
  followText: "Follow me first, then tap below and I’ll send it.",
  followLabel: "I’m following now",
  contentText: "",
  links: [],
};

const defaultsSchema = draftSchema.pick({ publicReplies: true, firstText: true, buttonLabel: true, cover: true, coverText: true, firstLinks: true, followMode: true, followText: true, followLabel: true });

/** A new automation, with the owner's saved texts filled in. */
export async function newDraft(db: Db): Promise<Draft> {
  const [row] = await db.select().from(defaults);
  return row ? { ...STARTER, ...defaultsSchema.parse(row) } : STARTER;
}

/** Saves the texts for new automations. Blanks are allowed: they're filled in per automation, which can't go live without them. */
export async function saveDefaults(db: Db, input: unknown): Promise<Errors | null> {
  const parsed = defaultsSchema.safeParse(input); // keeps only the fields above
  if (!parsed.success) return errorsOf(parsed.error);
  const row = { ...parsed.data, firstLinks: filled(parsed.data.firstLinks) };
  await db.insert(defaults).values(row).onConflictDoUpdate({ target: defaults.id, set: row });
  return null;
}

/** Going live from the list runs the same checks as the editor. */
export async function setStatus(db: Db, id: string, status: "live" | "paused" | "archived", now = new Date()): Promise<Saved> {
  if (status === "live") {
    const found = await getAutomation(db, id);
    return found ? saveAutomation(db, { id }, found.draft, true, { now }) : { errors: { form: "This automation no longer exists" } };
  }
  await db.update(automations).set({ status, updatedAt: now }).where(eq(automations.id, id));
  return { id };
}

export async function duplicateAutomation(db: Db, id: string): Promise<Saved> {
  const found = await getAutomation(db, id);
  if (!found) return { errors: { form: "This automation no longer exists" } };
  return saveAutomation(db, { accountId: found.accountId }, { ...found.draft, name: `${found.draft.name.slice(0, L.name - 7)} (copy)` }, false);
}

export type Status = (typeof automations.$inferSelect)["status"];

export async function listAutomations(db: Db, accountId: string) {
  const stats = db
    .select({
      automationId: runs.automationId,
      started: count().as("started"),
      delivered: count(runs.deliveredAt).as("delivered"),
      clicked: count(runs.clickedAt).as("clicked"),
      lastRun: max(runs.startedAt).as("last_run"),
    })
    .from(runs)
    .groupBy(runs.automationId)
    .as("stats");
  return db
    .select({
      id: automations.id,
      name: automations.name,
      status: automations.status,
      mediaId: automations.mediaId,
      anyComment: automations.anyComment,
      keywords: automations.keywords,
      updatedAt: automations.updatedAt,
      thumbnailUrl: media.thumbnailUrl,
      caption: media.caption,
      hasLink: isNotNull(automationVersions.linkUrl).mapWith(Boolean),
      started: sql<number>`coalesce(${stats.started}, 0)`.mapWith(Number),
      delivered: sql<number>`coalesce(${stats.delivered}, 0)`.mapWith(Number),
      clicked: sql<number>`coalesce(${stats.clicked}, 0)`.mapWith(Number),
      lastRun: stats.lastRun,
    })
    .from(automations)
    .leftJoin(automationVersions, eq(automationVersions.id, automations.versionId))
    .leftJoin(media, eq(media.id, automations.mediaId))
    .leftJoin(stats, eq(stats.automationId, automations.id))
    .where(eq(automations.accountId, accountId))
    .orderBy(desc(automations.updatedAt));
}
