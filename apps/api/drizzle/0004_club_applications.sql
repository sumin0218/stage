-- Club registration applications and STAGE admins (UC-30, D13, D14, docs/adr/0008-club-registration.md).
-- Existing clubs have no application row and count as approved. The new enum values are not used here,
-- so adding them inside the migration transaction is safe.
CREATE TYPE "public"."club_application_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
ALTER TYPE "public"."verification_purpose" ADD VALUE 'SCHOOL' BEFORE 'ATTENDEE';--> statement-breakpoint
ALTER TYPE "public"."outbox_event_kind" ADD VALUE 'CLUB_APPLICATION_DECIDED';--> statement-breakpoint
CREATE TABLE "stage_admins" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_applications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"school_name" text NOT NULL,
	"school_email" text NOT NULL,
	"official_link" text NOT NULL,
	"note" text NOT NULL,
	"status" "club_application_status" DEFAULT 'PENDING' NOT NULL,
	"reject_reason" text,
	"decided_by_account_id" uuid,
	"decided_at" timestamp with time zone,
	"club_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_applications_club_id_key" UNIQUE("club_id"),
	CONSTRAINT "club_applications_slug_check" CHECK ("club_applications"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("club_applications"."slug") <= 60),
	CONSTRAINT "club_applications_status_check" CHECK (("club_applications"."status" = 'PENDING' AND "club_applications"."decided_by_account_id" IS NULL AND "club_applications"."decided_at" IS NULL AND "club_applications"."club_id" IS NULL)
        OR ("club_applications"."status" = 'APPROVED' AND "club_applications"."decided_by_account_id" IS NOT NULL AND "club_applications"."decided_at" IS NOT NULL AND "club_applications"."club_id" IS NOT NULL)
        OR ("club_applications"."status" = 'REJECTED' AND "club_applications"."decided_by_account_id" IS NOT NULL AND "club_applications"."decided_at" IS NOT NULL AND "club_applications"."club_id" IS NULL)),
	CONSTRAINT "club_applications_reject_reason_check" CHECK (("club_applications"."status" = 'REJECTED') = ("club_applications"."reject_reason" IS NOT NULL)),
	CONSTRAINT "club_applications_school_email_check" CHECK ("club_applications"."school_email" = lower("club_applications"."school_email") AND "club_applications"."school_email" LIKE '%_@%_.ac.kr'),
	CONSTRAINT "club_applications_official_link_check" CHECK ("club_applications"."official_link" LIKE 'https://%')
);
--> statement-breakpoint
ALTER TABLE "stage_admins" ADD CONSTRAINT "stage_admins_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_decided_by_account_id_fkey" FOREIGN KEY ("decided_by_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "club_applications_account_id_key" ON "club_applications" USING btree ("account_id") WHERE "club_applications"."status" = 'PENDING';--> statement-breakpoint
CREATE UNIQUE INDEX "club_applications_slug_key" ON "club_applications" USING btree ("slug") WHERE "club_applications"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "club_applications_status_created_at_idx" ON "club_applications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "club_applications_account_id_idx" ON "club_applications" USING btree ("account_id");
