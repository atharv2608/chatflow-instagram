ALTER TABLE "runs" ADD COLUMN "follow_check_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "unfollowed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "follow_unknown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "runs_follow_check" ON "runs" USING btree ("account_id","follow_check_at") WHERE "runs"."follow_check_at" is not null;--> statement-breakpoint
-- Everyone who was already confirmed as a follower is checked at the next run.
UPDATE "runs" SET "follow_check_at" = now() WHERE "followed_at" IS NOT NULL AND "person_id" NOT LIKE 'gone:%';
