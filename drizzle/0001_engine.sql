CREATE TABLE "automation_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"automation_id" uuid NOT NULL,
	"first_text" text NOT NULL,
	"button_label" text NOT NULL,
	"follow_mode" text DEFAULT 'require' NOT NULL,
	"follow_text" text NOT NULL,
	"follow_label" text NOT NULL,
	"content_text" text NOT NULL,
	"link_url" text,
	"link_label" text,
	"public_replies" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "automation_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "automations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"media_id" text,
	"keywords" text[] DEFAULT '{}' NOT NULL,
	"excluded" text[] DEFAULT '{}' NOT NULL,
	"dm_keyword" boolean DEFAULT false NOT NULL,
	"version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "automations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "lanes" (
	"name" text PRIMARY KEY NOT NULL,
	"blocked_until" timestamp with time zone,
	"reason" text,
	"failures" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lanes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messages" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"run_id" text NOT NULL,
	"trigger" text NOT NULL,
	"step" text NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"kind" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"event_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"meta_id" text,
	"body_hash" text,
	"reason" text,
	CONSTRAINT "messages_trigger_step_attempt_unique" UNIQUE("trigger","step","attempt")
);
--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "runs" (
	"id" text PRIMARY KEY NOT NULL,
	"automation_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"source" text NOT NULL,
	"person_id" text NOT NULL,
	"recipient_id" text,
	"username" text,
	"comment_id" text,
	"started_at" timestamp with time zone NOT NULL,
	"first_dm_at" timestamp with time zone,
	"tapped_at" timestamp with time zone,
	"followed_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"clicked_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"fail_reason" text,
	"not_following" integer DEFAULT 0 NOT NULL,
	"prompted_at" timestamp with time zone,
	CONSTRAINT "runs_comment_id_unique" UNIQUE("comment_id")
);
--> statement-breakpoint
ALTER TABLE "runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"paused" boolean DEFAULT true NOT NULL,
	"pause_reason" text,
	"force_ask" boolean DEFAULT false NOT NULL,
	"token_version" integer DEFAULT 1 NOT NULL,
	"worker_until" timestamp with time zone,
	CONSTRAINT "settings_one_row" CHECK ("settings"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automation_versions" ADD CONSTRAINT "automation_versions_automation_id_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."automations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automations" ADD CONSTRAINT "automations_version_id_automation_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."automation_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_automation_id_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."automations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_version_id_automation_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."automation_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_run_id_index" ON "messages" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "messages_waiting" ON "messages" USING btree ("step","event_at") WHERE "messages"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "messages_open" ON "messages" USING btree ("started_at") WHERE "messages"."status" in ('claimed', 'sending', 'unknown');--> statement-breakpoint
CREATE INDEX "messages_rate" ON "messages" USING btree ("step","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "runs_one_open" ON "runs" USING btree ("automation_id","person_id") WHERE "runs"."failed_at" is null;--> statement-breakpoint
CREATE INDEX "runs_person_id_index" ON "runs" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "runs_recipient_id_index" ON "runs" USING btree ("recipient_id");--> statement-breakpoint
CREATE INDEX "runs_version_id_index" ON "runs" USING btree ("version_id");--> statement-breakpoint
INSERT INTO "settings" DEFAULT VALUES;
