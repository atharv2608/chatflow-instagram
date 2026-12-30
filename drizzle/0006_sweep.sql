ALTER TABLE "automations" ADD COLUMN "live_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "missed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "sweep_at" timestamp with time zone;--> statement-breakpoint
-- The last change is the earliest moment that's certain not to reach back to comments from before it went live.
UPDATE "automations" SET "live_since" = "updated_at" WHERE "status" = 'live';
