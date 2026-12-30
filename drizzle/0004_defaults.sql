CREATE TABLE "defaults" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"public_replies" text[] NOT NULL,
	"first_text" text NOT NULL,
	"button_label" text NOT NULL,
	"follow_mode" text NOT NULL,
	"follow_text" text NOT NULL,
	"follow_label" text NOT NULL,
	CONSTRAINT "defaults_one_row" CHECK ("defaults"."id")
);
--> statement-breakpoint
ALTER TABLE "defaults" ENABLE ROW LEVEL SECURITY;