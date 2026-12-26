CREATE TYPE "public"."club_role" AS ENUM('ADMIN', 'MEMBER');--> statement-breakpoint
CREATE TYPE "public"."show_role" AS ENUM('LEAD', 'STAGE_MANAGER', 'DOOR_STAFF');--> statement-breakpoint
CREATE TYPE "public"."verification_purpose" AS ENUM('ACCOUNT', 'ATTENDEE');--> statement-breakpoint
CREATE TYPE "public"."segment_status" AS ENUM('SCHEDULED', 'LIVE', 'DONE', 'SKIPPED');--> statement-breakpoint
CREATE TYPE "public"."show_status" AS ENUM('DRAFT', 'PUBLISHED', 'ENDED');--> statement-breakpoint
CREATE TYPE "public"."show_theme" AS ENUM('UNDERGROUND');--> statement-breakpoint
CREATE TYPE "public"."ticketing_mode" AS ENUM('FREE_GENERAL_ADMISSION', 'NONE');--> statement-breakpoint
CREATE TYPE "public"."live_log_kind" AS ENUM('START', 'END', 'SKIP', 'REORDER', 'CORRECTION');--> statement-breakpoint
CREATE TYPE "public"."invite_link_status" AS ENUM('ACTIVE', 'USED', 'REVOKED');--> statement-breakpoint
CREATE TYPE "public"."ticket_status" AS ENUM('ISSUED', 'CANCELED', 'CHECKED_IN');--> statement-breakpoint
CREATE TYPE "public"."ticket_type" AS ENUM('GENERAL', 'PERFORMER_INVITE', 'GUEST_INVITE', 'WALK_IN');--> statement-breakpoint
CREATE TYPE "public"."check_in_method" AS ENUM('QR', 'WALK_IN', 'MANUAL');--> statement-breakpoint
CREATE TYPE "public"."manual_entry_result" AS ENUM('CHECKED_IN', 'ALREADY_CHECKED_IN', 'CANCELED');--> statement-breakpoint
CREATE TYPE "public"."outbox_event_kind" AS ENUM('TICKET_ISSUED', 'EMAIL_VERIFICATION');--> statement-breakpoint
CREATE TYPE "public"."outbox_status" AS ENUM('PENDING', 'SENT', 'FAILED');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_email_key" UNIQUE("email"),
	CONSTRAINT "accounts_email_check" CHECK ("accounts"."email" = lower("accounts"."email"))
);
--> statement-breakpoint
CREATE TABLE "club_members" (
	"club_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"role" "club_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_members_pkey" PRIMARY KEY("club_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "email_verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purpose" "verification_purpose" NOT NULL,
	"email" text NOT NULL,
	"secret_hash" text NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_verifications_attempt_count_check" CHECK ("email_verifications"."attempt_count" >= 0),
	CONSTRAINT "email_verifications_email_check" CHECK ("email_verifications"."email" = lower("email_verifications"."email"))
);
--> statement-breakpoint
CREATE TABLE "show_staff" (
	"show_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"role" "show_role" NOT NULL,
	"club_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "show_staff_pkey" PRIMARY KEY("show_id","account_id","role")
);
--> statement-breakpoint
CREATE TABLE "artists" (
	"id" uuid PRIMARY KEY NOT NULL,
	"club_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"photo_key" text,
	"photo_public_consent" boolean DEFAULT false NOT NULL,
	"bio" text,
	"bio_public_consent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artists_club_id_slug_key" UNIQUE("club_id","slug"),
	CONSTRAINT "artists_slug_check" CHECK ("artists"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("artists"."slug") <= 60)
);
--> statement-breakpoint
CREATE TABLE "clubs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clubs_slug_key" UNIQUE("slug"),
	CONSTRAINT "clubs_slug_check" CHECK ("clubs"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("clubs"."slug") <= 60)
);
--> statement-breakpoint
CREATE TABLE "appearances" (
	"segment_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	CONSTRAINT "appearances_pkey" PRIMARY KEY("segment_id","artist_id")
);
--> statement-breakpoint
CREATE TABLE "cue_sheets" (
	"show_id" uuid PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cue_sheets_version_check" CHECK ("cue_sheets"."version" >= 0)
);
--> statement-breakpoint
CREATE TABLE "segments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"expected_duration" integer NOT NULL,
	"changeover_duration" integer DEFAULT 0 NOT NULL,
	"status" "segment_status" DEFAULT 'SCHEDULED' NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"mic_count" integer,
	"sound_file_name" text,
	"lighting_request" text,
	"changeover_note" text,
	"staff_note" text,
	"rehearsal_position" integer,
	"performer_ready" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "segments_position_check" CHECK ("segments"."position" > 0),
	CONSTRAINT "segments_status_started_at_ended_at_check" CHECK (("segments"."status" IN ('SCHEDULED', 'SKIPPED') AND "segments"."started_at" IS NULL AND "segments"."ended_at" IS NULL)
        OR ("segments"."status" = 'LIVE' AND "segments"."started_at" IS NOT NULL AND "segments"."ended_at" IS NULL)
        OR ("segments"."status" = 'DONE' AND "segments"."started_at" IS NOT NULL AND "segments"."ended_at" IS NOT NULL AND "segments"."ended_at" >= "segments"."started_at")),
	CONSTRAINT "segments_expected_duration_check" CHECK ("segments"."expected_duration" > 0),
	CONSTRAINT "segments_changeover_duration_check" CHECK ("segments"."changeover_duration" >= 0),
	CONSTRAINT "segments_mic_count_check" CHECK ("segments"."mic_count" >= 0),
	CONSTRAINT "segments_rehearsal_position_check" CHECK ("segments"."rehearsal_position" > 0)
);
--> statement-breakpoint
CREATE TABLE "shows" (
	"id" uuid PRIMARY KEY NOT NULL,
	"club_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"status" "show_status" DEFAULT 'DRAFT' NOT NULL,
	"ticketing_mode" "ticketing_mode" NOT NULL,
	"starts_at" timestamp with time zone,
	"venue_name" text,
	"venue_guide" text,
	"poster_key" text,
	"theme" "show_theme" DEFAULT 'UNDERGROUND' NOT NULL,
	"accent_color" text,
	"description" text,
	"notice" text,
	"published_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shows_club_id_slug_key" UNIQUE("club_id","slug"),
	CONSTRAINT "shows_id_club_id_key" UNIQUE("id","club_id"),
	CONSTRAINT "shows_slug_check" CHECK ("shows"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("shows"."slug") <= 60),
	CONSTRAINT "shows_status_starts_at_venue_name_check" CHECK ("shows"."status" = 'DRAFT' OR ("shows"."starts_at" IS NOT NULL AND "shows"."venue_name" IS NOT NULL)),
	CONSTRAINT "shows_status_published_at_check" CHECK (("shows"."status" = 'DRAFT') = ("shows"."published_at" IS NULL)),
	CONSTRAINT "shows_status_ended_at_check" CHECK (("shows"."status" = 'ENDED') = ("shows"."ended_at" IS NOT NULL)),
	CONSTRAINT "shows_accent_color_check" CHECK ("shows"."accent_color" ~ '^#[0-9A-F]{6}$')
);
--> statement-breakpoint
CREATE TABLE "live_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"kind" "live_log_kind" NOT NULL,
	"segment_id" uuid,
	"completed_segment_id" uuid,
	"effective_at" timestamp with time zone,
	"corrects_log_id" uuid,
	"cue_sheet_version" integer,
	"detail" jsonb,
	"actor_account_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_logs_show_id_sequence_key" UNIQUE("show_id","sequence"),
	CONSTRAINT "live_logs_sequence_check" CHECK ("live_logs"."sequence" > 0),
	CONSTRAINT "live_logs_kind_check" CHECK (("live_logs"."kind" IN ('START', 'END') AND "live_logs"."segment_id" IS NOT NULL AND "live_logs"."effective_at" IS NOT NULL)
        OR ("live_logs"."kind" = 'SKIP' AND "live_logs"."segment_id" IS NOT NULL)
        OR ("live_logs"."kind" = 'REORDER' AND "live_logs"."cue_sheet_version" IS NOT NULL AND "live_logs"."detail" IS NOT NULL)
        OR ("live_logs"."kind" = 'CORRECTION' AND "live_logs"."corrects_log_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "booking_referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"show_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"show_id" uuid NOT NULL,
	"key" text NOT NULL,
	"ticket_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY("show_id","key")
);
--> statement-breakpoint
CREATE TABLE "inventories" (
	"show_id" uuid PRIMARY KEY NOT NULL,
	"capacity" integer NOT NULL,
	"booking_opens_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventories_capacity_check" CHECK ("inventories"."capacity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "invite_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"ticket_type" "ticket_type" NOT NULL,
	"artist_id" uuid,
	"token" text NOT NULL,
	"status" "invite_link_status" DEFAULT 'ACTIVE' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by_account_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invite_links_token_key" UNIQUE("token"),
	CONSTRAINT "invite_links_id_show_id_ticket_type_key" UNIQUE("id","show_id","ticket_type"),
	CONSTRAINT "invite_links_ticket_type_check" CHECK ("invite_links"."ticket_type" IN ('PERFORMER_INVITE', 'GUEST_INVITE')),
	CONSTRAINT "invite_links_ticket_type_artist_id_check" CHECK (("invite_links"."ticket_type" = 'PERFORMER_INVITE') = ("invite_links"."artist_id" IS NOT NULL)),
	CONSTRAINT "invite_links_status_used_at_check" CHECK (("invite_links"."status" = 'USED') = ("invite_links"."used_at" IS NOT NULL)),
	CONSTRAINT "invite_links_status_revoked_at_check" CHECK (("invite_links"."status" = 'REVOKED') = ("invite_links"."revoked_at" IS NOT NULL)),
	CONSTRAINT "invite_links_expires_at_created_at_check" CHECK ("invite_links"."expires_at" > "invite_links"."created_at")
);
--> statement-breakpoint
CREATE TABLE "invite_quotas" (
	"show_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	"quota" integer NOT NULL,
	CONSTRAINT "invite_quotas_pkey" PRIMARY KEY("show_id","artist_id"),
	CONSTRAINT "invite_quotas_quota_check" CHECK ("invite_quotas"."quota" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ticket_allocations" (
	"show_id" uuid NOT NULL,
	"ticket_type" "ticket_type" NOT NULL,
	"allocation" integer DEFAULT 0 NOT NULL,
	"valid_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ticket_allocations_pkey" PRIMARY KEY("show_id","ticket_type"),
	CONSTRAINT "ticket_allocations_allocation_check" CHECK ("ticket_allocations"."allocation" >= 0),
	CONSTRAINT "ticket_allocations_valid_count_check" CHECK ("ticket_allocations"."valid_count" >= 0),
	CONSTRAINT "ticket_allocations_valid_count_allocation_check" CHECK ("ticket_allocations"."valid_count" <= "ticket_allocations"."allocation")
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"ticket_type" "ticket_type" NOT NULL,
	"status" "ticket_status" DEFAULT 'ISSUED' NOT NULL,
	"verified_email" text,
	"qr_token" text,
	"invite_link_id" uuid,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"canceled_at" timestamp with time zone,
	CONSTRAINT "tickets_qr_token_key" UNIQUE("qr_token"),
	CONSTRAINT "tickets_invite_link_id_key" UNIQUE("invite_link_id"),
	CONSTRAINT "tickets_id_show_id_key" UNIQUE("id","show_id"),
	CONSTRAINT "tickets_verified_email_check" CHECK ("tickets"."verified_email" = lower("tickets"."verified_email")),
	CONSTRAINT "tickets_ticket_type_verified_email_check" CHECK (("tickets"."ticket_type" = 'WALK_IN') = ("tickets"."verified_email" IS NULL)),
	CONSTRAINT "tickets_ticket_type_qr_token_check" CHECK (("tickets"."ticket_type" = 'WALK_IN') = ("tickets"."qr_token" IS NULL)),
	CONSTRAINT "tickets_ticket_type_status_check" CHECK ("tickets"."ticket_type" <> 'WALK_IN' OR "tickets"."status" = 'CHECKED_IN'),
	CONSTRAINT "tickets_ticket_type_invite_link_id_check" CHECK (("tickets"."ticket_type" IN ('PERFORMER_INVITE', 'GUEST_INVITE')) = ("tickets"."invite_link_id" IS NOT NULL)),
	CONSTRAINT "tickets_status_canceled_at_check" CHECK (("tickets"."status" = 'CANCELED') = ("tickets"."canceled_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "check_ins" (
	"ticket_id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"gate_id" uuid NOT NULL,
	"method" "check_in_method" NOT NULL,
	"checked_in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_in_by_account_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gates_show_id_name_key" UNIQUE("show_id","name"),
	CONSTRAINT "gates_id_show_id_key" UNIQUE("id","show_id")
);
--> statement-breakpoint
CREATE TABLE "manual_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"gate_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"entered_at" timestamp with time zone NOT NULL,
	"result" "manual_entry_result" NOT NULL,
	"recorded_by_account_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "outbox_event_kind" NOT NULL,
	"payload" jsonb,
	"status" "outbox_status" DEFAULT 'PENDING' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "outbox_events_status_payload_check" CHECK (("outbox_events"."status" = 'PENDING') = ("outbox_events"."payload" IS NOT NULL)),
	CONSTRAINT "outbox_events_status_processed_at_check" CHECK (("outbox_events"."status" = 'PENDING') = ("outbox_events"."processed_at" IS NULL)),
	CONSTRAINT "outbox_events_attempt_count_check" CHECK ("outbox_events"."attempt_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "visit_referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"show_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "club_members" ADD CONSTRAINT "club_members_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_members" ADD CONSTRAINT "club_members_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_staff" ADD CONSTRAINT "show_staff_club_id_account_id_fkey" FOREIGN KEY ("club_id","account_id") REFERENCES "public"."club_members"("club_id","account_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_staff" ADD CONSTRAINT "show_staff_show_id_club_id_fkey" FOREIGN KEY ("show_id","club_id") REFERENCES "public"."shows"("id","club_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appearances" ADD CONSTRAINT "appearances_segment_id_fkey" FOREIGN KEY ("segment_id") REFERENCES "public"."segments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appearances" ADD CONSTRAINT "appearances_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cue_sheets" ADD CONSTRAINT "cue_sheets_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "segments" ADD CONSTRAINT "segments_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."cue_sheets"("show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shows" ADD CONSTRAINT "shows_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_logs" ADD CONSTRAINT "live_logs_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_logs" ADD CONSTRAINT "live_logs_corrects_log_id_fkey" FOREIGN KEY ("corrects_log_id") REFERENCES "public"."live_logs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_logs" ADD CONSTRAINT "live_logs_actor_account_id_fkey" FOREIGN KEY ("actor_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_referrals" ADD CONSTRAINT "booking_referrals_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."inventories"("show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_referrals" ADD CONSTRAINT "booking_referrals_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."inventories"("show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_ticket_id_show_id_fkey" FOREIGN KEY ("ticket_id","show_id") REFERENCES "public"."tickets"("id","show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventories" ADD CONSTRAINT "inventories_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_links" ADD CONSTRAINT "invite_links_show_id_ticket_type_fkey" FOREIGN KEY ("show_id","ticket_type") REFERENCES "public"."ticket_allocations"("show_id","ticket_type") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_links" ADD CONSTRAINT "invite_links_show_id_artist_id_fkey" FOREIGN KEY ("show_id","artist_id") REFERENCES "public"."invite_quotas"("show_id","artist_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_links" ADD CONSTRAINT "invite_links_created_by_account_id_fkey" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_quotas" ADD CONSTRAINT "invite_quotas_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."inventories"("show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_quotas" ADD CONSTRAINT "invite_quotas_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_allocations" ADD CONSTRAINT "ticket_allocations_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."inventories"("show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_show_id_ticket_type_fkey" FOREIGN KEY ("show_id","ticket_type") REFERENCES "public"."ticket_allocations"("show_id","ticket_type") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_invite_link_id_show_id_ticket_type_fkey" FOREIGN KEY ("invite_link_id","show_id","ticket_type") REFERENCES "public"."invite_links"("id","show_id","ticket_type") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_ticket_id_show_id_fkey" FOREIGN KEY ("ticket_id","show_id") REFERENCES "public"."tickets"("id","show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_gate_id_show_id_fkey" FOREIGN KEY ("gate_id","show_id") REFERENCES "public"."gates"("id","show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_checked_in_by_account_id_fkey" FOREIGN KEY ("checked_in_by_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gates" ADD CONSTRAINT "gates_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_entries" ADD CONSTRAINT "manual_entries_ticket_id_show_id_fkey" FOREIGN KEY ("ticket_id","show_id") REFERENCES "public"."tickets"("id","show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_entries" ADD CONSTRAINT "manual_entries_gate_id_show_id_fkey" FOREIGN KEY ("gate_id","show_id") REFERENCES "public"."gates"("id","show_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_entries" ADD CONSTRAINT "manual_entries_recorded_by_account_id_fkey" FOREIGN KEY ("recorded_by_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_referrals" ADD CONSTRAINT "visit_referrals_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_referrals" ADD CONSTRAINT "visit_referrals_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_members_account_id_idx" ON "club_members" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "email_verifications_email_idx" ON "email_verifications" USING btree ("email");--> statement-breakpoint
CREATE INDEX "show_staff_account_id_idx" ON "show_staff" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "show_staff_club_id_account_id_idx" ON "show_staff" USING btree ("club_id","account_id");--> statement-breakpoint
CREATE INDEX "appearances_artist_id_idx" ON "appearances" USING btree ("artist_id");--> statement-breakpoint
CREATE UNIQUE INDEX "segments_show_id_key" ON "segments" USING btree ("show_id") WHERE "segments"."status" = 'LIVE';--> statement-breakpoint
CREATE UNIQUE INDEX "live_logs_corrects_log_id_key" ON "live_logs" USING btree ("corrects_log_id") WHERE "live_logs"."kind" = 'CORRECTION' AND "live_logs"."effective_at" IS NULL;--> statement-breakpoint
CREATE INDEX "booking_referrals_show_id_artist_id_idx" ON "booking_referrals" USING btree ("show_id","artist_id");--> statement-breakpoint
CREATE INDEX "invite_links_show_id_ticket_type_status_idx" ON "invite_links" USING btree ("show_id","ticket_type","status");--> statement-breakpoint
CREATE INDEX "invite_links_show_id_artist_id_idx" ON "invite_links" USING btree ("show_id","artist_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_show_id_verified_email_key" ON "tickets" USING btree ("show_id","verified_email") WHERE "tickets"."status" <> 'CANCELED';--> statement-breakpoint
CREATE INDEX "tickets_show_id_ticket_type_status_idx" ON "tickets" USING btree ("show_id","ticket_type","status");--> statement-breakpoint
CREATE INDEX "check_ins_show_id_gate_id_idx" ON "check_ins" USING btree ("show_id","gate_id");--> statement-breakpoint
CREATE INDEX "manual_entries_show_id_idx" ON "manual_entries" USING btree ("show_id");--> statement-breakpoint
CREATE INDEX "outbox_events_next_attempt_at_idx" ON "outbox_events" USING btree ("next_attempt_at") WHERE "outbox_events"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "visit_referrals_show_id_artist_id_idx" ON "visit_referrals" USING btree ("show_id","artist_id");