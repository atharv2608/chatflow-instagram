import { desc, eq, max, sql } from "drizzle-orm";
import type { Db } from "./ingest";
import type { Meta } from "./meta";
import { media } from "./schema";

/** Copies the newest Reels and posts from Instagram. Older ones stay, because automations may use them. */
export async function syncMedia(db: Db, accountId: string, meta: Pick<Meta, "media">, now = new Date()) {
  const items = await meta.media();
  if (!items.length) return 0;
  const incoming = (column: string) => sql.raw(`excluded.${column}`);
  await db
    .insert(media)
    .values(items.map((m) => ({ ...m, accountId, syncedAt: now })))
    .onConflictDoUpdate({
      target: media.id,
      set: { caption: incoming("caption"), thumbnailUrl: incoming("thumbnail_url"), permalink: incoming("permalink"), comments: incoming("comments"), syncedAt: now },
    });
  return items.length;
}

export const listMedia = (db: Db, accountId: string) => db.select().from(media).where(eq(media.accountId, accountId)).orderBy(desc(media.postedAt)).limit(200);

export async function mediaAge(db: Db, accountId: string, now = new Date()) {
  const [row] = await db.select({ at: max(media.syncedAt) }).from(media).where(eq(media.accountId, accountId));
  return row?.at ? now.getTime() - row.at.getTime() : Infinity;
}
