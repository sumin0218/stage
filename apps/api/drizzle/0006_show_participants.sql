-- Show roles become LEAD, STAFF and ARTIST, and show_staff becomes show_participants (D10, D11,
-- docs/adr/0007-club-roles.md). Hand-written: drizzle-kit cannot tell a rename from a new table here.
ALTER TABLE "show_staff" RENAME TO "show_participants";--> statement-breakpoint
ALTER TABLE "show_participants" RENAME CONSTRAINT "show_staff_pkey" TO "show_participants_pkey";--> statement-breakpoint
ALTER TABLE "show_participants" RENAME CONSTRAINT "show_staff_club_id_account_id_fkey" TO "show_participants_club_id_account_id_fkey";--> statement-breakpoint
ALTER TABLE "show_participants" RENAME CONSTRAINT "show_staff_show_id_club_id_fkey" TO "show_participants_show_id_club_id_fkey";--> statement-breakpoint
ALTER INDEX "show_staff_account_id_idx" RENAME TO "show_participants_account_id_idx";--> statement-breakpoint
ALTER INDEX "show_staff_club_id_account_id_idx" RENAME TO "show_participants_club_id_account_id_idx";--> statement-breakpoint
-- An enum value cannot be renamed or removed, so the column goes through text and a new type.
ALTER TABLE "show_participants" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
-- Stage managers, door staff and every lead but the first of each show become staff, one row per
-- account and show. The first lead is the one who got the role first; ties go to the smaller account id.
INSERT INTO "show_participants" ("show_id", "account_id", "role", "club_id", "created_at")
SELECT p."show_id", p."account_id", 'STAFF', p."club_id", min(p."created_at")
FROM "show_participants" AS p
WHERE p."role" IN ('STAGE_MANAGER', 'DOOR_STAFF')
  OR (p."role" = 'LEAD' AND p."account_id" <> (
    SELECT l."account_id" FROM "show_participants" AS l
    WHERE l."show_id" = p."show_id" AND l."role" = 'LEAD'
    ORDER BY l."created_at", l."account_id"
    LIMIT 1
  ))
GROUP BY p."show_id", p."account_id", p."club_id";--> statement-breakpoint
DELETE FROM "show_participants" AS p
WHERE p."role" IN ('STAGE_MANAGER', 'DOOR_STAFF')
  OR (p."role" = 'LEAD' AND p."account_id" <> (
    SELECT l."account_id" FROM "show_participants" AS l
    WHERE l."show_id" = p."show_id" AND l."role" = 'LEAD'
    ORDER BY l."created_at", l."account_id"
    LIMIT 1
  ));--> statement-breakpoint
DROP TYPE "public"."show_role";--> statement-breakpoint
CREATE TYPE "public"."show_role" AS ENUM('LEAD', 'STAFF', 'ARTIST');--> statement-breakpoint
ALTER TABLE "show_participants" ALTER COLUMN "role" SET DATA TYPE "public"."show_role" USING "role"::"public"."show_role";--> statement-breakpoint
-- One lead per show (R3).
CREATE UNIQUE INDEX "show_participants_show_id_key" ON "show_participants" USING btree ("show_id") WHERE "show_participants"."role" = 'LEAD';--> statement-breakpoint
-- No reorder during the show (D11): REORDER and its columns go. Live progress is not built yet, so no
-- REORDER log exists; if one did, the cast below would fail instead of dropping it. The index and the
-- check that name the old type are dropped first and made again on the new one. Changing a column
-- type rewrites the table without firing the append-only row triggers (R18).
DROP INDEX "live_logs_corrects_log_id_key";--> statement-breakpoint
ALTER TABLE "live_logs" DROP CONSTRAINT "live_logs_kind_check";--> statement-breakpoint
ALTER TABLE "live_logs" ALTER COLUMN "kind" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."live_log_kind";--> statement-breakpoint
CREATE TYPE "public"."live_log_kind" AS ENUM('START', 'END', 'SKIP', 'CORRECTION');--> statement-breakpoint
ALTER TABLE "live_logs" ALTER COLUMN "kind" SET DATA TYPE "public"."live_log_kind" USING "kind"::"public"."live_log_kind";--> statement-breakpoint
ALTER TABLE "live_logs" DROP COLUMN "cue_sheet_version";--> statement-breakpoint
ALTER TABLE "live_logs" DROP COLUMN "detail";--> statement-breakpoint
ALTER TABLE "live_logs" ADD CONSTRAINT "live_logs_kind_check" CHECK (("live_logs"."kind" IN ('START', 'END') AND "live_logs"."segment_id" IS NOT NULL AND "live_logs"."effective_at" IS NOT NULL)
        OR ("live_logs"."kind" = 'SKIP' AND "live_logs"."segment_id" IS NOT NULL)
        OR ("live_logs"."kind" = 'CORRECTION' AND "live_logs"."corrects_log_id" IS NOT NULL));--> statement-breakpoint
CREATE UNIQUE INDEX "live_logs_corrects_log_id_key" ON "live_logs" USING btree ("corrects_log_id") WHERE "live_logs"."kind" = 'CORRECTION' AND "live_logs"."effective_at" IS NULL;
