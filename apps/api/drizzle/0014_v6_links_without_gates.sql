-- D47, ADR 0012: check-in has no gates. The keys that point at gates go first, then the table.--> statement-breakpoint
ALTER TABLE "check_ins" DROP CONSTRAINT "check_ins_gate_id_show_id_fkey";--> statement-breakpoint
ALTER TABLE "manual_entries" DROP CONSTRAINT "manual_entries_gate_id_show_id_fkey";--> statement-breakpoint
DROP INDEX "check_ins_show_id_gate_id_idx";--> statement-breakpoint
CREATE INDEX "check_ins_show_id_idx" ON "check_ins" USING btree ("show_id");--> statement-breakpoint
ALTER TABLE "check_ins" DROP COLUMN "gate_id";--> statement-breakpoint
ALTER TABLE "manual_entries" DROP COLUMN "gate_id";--> statement-breakpoint
DROP TABLE "gates";--> statement-breakpoint
-- D51: a club application gives a homepage and an Instagram address instead of one official link.
-- An earlier official link moves to the column its host fits; the other stays empty.
ALTER TABLE "club_applications" ADD COLUMN "homepage_url" text;--> statement-breakpoint
ALTER TABLE "club_applications" ADD COLUMN "instagram_url" text;--> statement-breakpoint
UPDATE "club_applications" SET "instagram_url" = "official_link" WHERE "official_link" ~* '^https://(www\.)?instagram\.com(/|$)';--> statement-breakpoint
UPDATE "club_applications" SET "homepage_url" = "official_link" WHERE "instagram_url" IS NULL;--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_homepage_url_check" CHECK ("club_applications"."homepage_url" LIKE 'https://%');--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_instagram_url_check" CHECK ("club_applications"."instagram_url" LIKE 'https://%');--> statement-breakpoint
ALTER TABLE "club_applications" DROP CONSTRAINT "club_applications_official_link_check";--> statement-breakpoint
ALTER TABLE "club_applications" DROP COLUMN "official_link";--> statement-breakpoint
-- Approving copies the two addresses to the club. A club approved earlier takes them from its application.
ALTER TABLE "clubs" ADD COLUMN "homepage_url" text;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "instagram_url" text;--> statement-breakpoint
UPDATE "clubs" SET "homepage_url" = "club_applications"."homepage_url", "instagram_url" = "club_applications"."instagram_url"
  FROM "club_applications" WHERE "club_applications"."club_id" = "clubs"."id" AND "club_applications"."status" = 'APPROVED';--> statement-breakpoint
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_homepage_url_check" CHECK ("clubs"."homepage_url" LIKE 'https://%');--> statement-breakpoint
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_instagram_url_check" CHECK ("clubs"."instagram_url" LIKE 'https://%');