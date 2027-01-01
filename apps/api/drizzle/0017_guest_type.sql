-- R59 (#180): where an artist without an account comes from. The unlinked profiles before this migration are
-- demo and test data only (no deployed database yet, #58) and become EXTERNAL, as the studio showed them.
-- A profile whose member is expelled later keeps no type: the foreign key's SET NULL cannot fill it in.
CREATE TYPE "public"."guest_type" AS ENUM('OTHER_SCHOOL', 'EXTERNAL');--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "guest_type" "guest_type";--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "school_name" text;--> statement-breakpoint
UPDATE "artists" SET "guest_type" = 'EXTERNAL' WHERE "account_id" IS NULL;--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_guest_type_check" CHECK ("artists"."account_id" IS NULL OR ("artists"."guest_type" IS NULL AND "artists"."school_name" IS NULL));--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_school_name_check" CHECK (coalesce("artists"."guest_type" = 'OTHER_SCHOOL', false) = ("artists"."school_name" IS NOT NULL));