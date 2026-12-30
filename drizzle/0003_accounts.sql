-- Everything saved so far belongs to the first account. scripts/migrate.mjs passes its ID from IG_ACCOUNT_ID.
-- Without it, a database that already has automations refuses this and stays as it was. A new one doesn't need it.
DELETE FROM "settings" WHERE nullif(current_setting('chatflow.account_id', true), '') IS NULL;--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_one_row";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "account_id" text PRIMARY KEY DEFAULT nullif(current_setting('chatflow.account_id', true), '');--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "account_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "picture_url" text;--> statement-breakpoint
ALTER TABLE "automations" ADD COLUMN "account_id" text NOT NULL DEFAULT nullif(current_setting('chatflow.account_id', true), '');--> statement-breakpoint
ALTER TABLE "automations" ALTER COLUMN "account_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "account_id" text NOT NULL DEFAULT nullif(current_setting('chatflow.account_id', true), '');--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "account_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "account_id" text NOT NULL DEFAULT nullif(current_setting('chatflow.account_id', true), '');--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "account_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "account_id" text NOT NULL DEFAULT nullif(current_setting('chatflow.account_id', true), '');--> statement-breakpoint
ALTER TABLE "messages" ALTER COLUMN "account_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "lanes" ADD COLUMN "account_id" text NOT NULL DEFAULT nullif(current_setting('chatflow.account_id', true), '');--> statement-breakpoint
ALTER TABLE "lanes" ALTER COLUMN "account_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "lanes" DROP CONSTRAINT "lanes_pkey";--> statement-breakpoint
ALTER TABLE "lanes" ADD CONSTRAINT "lanes_account_id_name_pk" PRIMARY KEY("account_id","name");--> statement-breakpoint
DROP INDEX "messages_waiting";--> statement-breakpoint
DROP INDEX "messages_rate";--> statement-breakpoint
CREATE INDEX "messages_waiting" ON "messages" USING btree ("account_id","step","event_at") WHERE "messages"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "messages_rate" ON "messages" USING btree ("account_id","step","started_at");
