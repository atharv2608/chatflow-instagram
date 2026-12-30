CREATE TABLE "media" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"caption" text NOT NULL,
	"permalink" text NOT NULL,
	"thumbnail_url" text,
	"posted_at" timestamp with time zone NOT NULL,
	"comments" integer NOT NULL,
	"synced_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automations" ADD COLUMN "any_comment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "last_event_at" timestamp with time zone;