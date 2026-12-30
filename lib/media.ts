import { desc, max, sql } from "drizzle-orm";
import type { Db } from "./ingest";
import type { Meta } from "./meta";
import { media } from "./schema";

/** Copies the newest Reels and posts from Instagram. Older ones stay, because automations may use them. */
export async function syncMedia(db: Db, meta: Pick<Meta, "media">, now = new Date()) {
  const items = await meta.media();
  if (!items.length) return 0;
  const incoming = (column: string) => sql.raw(`excluded.${column}`);
  await db
    .insert(media)
    .values(items.map((m) => ({ ...m, syncedAt: now })))
    .onConflictDoUpdate({
      target: media.id,
      set: { caption: incoming("caption"), thumbnailUrl: incoming("thumbnail_url"), permalink: incoming("permalink"), comments: incoming("comments"), syncedAt: now },
    });
  return items.length;
}

export const listMedia = (db: Db) => db.select().from(media).orderBy(desc(media.postedAt)).limit(200);

export async function mediaAge(db: Db, now = new Date()) {
  const [row] = await db.select({ at: max(media.syncedAt) }).from(media);
  return row?.at ? now.getTime() - row.at.getTime() : Infinity;
}
