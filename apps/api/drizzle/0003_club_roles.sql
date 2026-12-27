-- Club roles become PRESIDENT, OFFICER and MEMBER (D8, docs/adr/0007-club-roles.md).
-- An enum value cannot be renamed or removed, so the column goes through text and a new type.
ALTER TABLE "club_members" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
-- In each club the admin who joined first becomes the president and the other admins become officers.
-- Ties go to the smaller account id. MEMBER stays MEMBER.
UPDATE "club_members" AS m
SET "role" = CASE WHEN m."account_id" = first."account_id" THEN 'PRESIDENT' ELSE 'OFFICER' END
FROM (
  SELECT DISTINCT ON ("club_id") "club_id", "account_id"
  FROM "club_members"
  WHERE "role" = 'ADMIN'
  ORDER BY "club_id", "created_at", "account_id"
) AS first
WHERE m."club_id" = first."club_id" AND m."role" = 'ADMIN';--> statement-breakpoint
DROP TYPE "public"."club_role";--> statement-breakpoint
CREATE TYPE "public"."club_role" AS ENUM('PRESIDENT', 'OFFICER', 'MEMBER');--> statement-breakpoint
ALTER TABLE "club_members" ALTER COLUMN "role" SET DATA TYPE "public"."club_role" USING "role"::"public"."club_role";--> statement-breakpoint
-- One president per club (R2).
CREATE UNIQUE INDEX "club_members_club_id_key" ON "club_members" USING btree ("club_id") WHERE "club_members"."role" = 'PRESIDENT';
