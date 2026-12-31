ALTER TABLE "automation_versions" ADD COLUMN "cover" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_versions" ADD COLUMN "cover_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_versions" ADD COLUMN "first_links" json DEFAULT '[]'::json NOT NULL;--> statement-breakpoint
ALTER TABLE "defaults" ADD COLUMN "cover" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "defaults" ADD COLUMN "cover_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "defaults" ADD COLUMN "first_links" json DEFAULT '[]'::json NOT NULL;