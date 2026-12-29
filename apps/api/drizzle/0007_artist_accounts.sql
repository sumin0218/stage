-- UC-03: an artist profile can be linked to a member account of its club (D12, R41).
ALTER TABLE "artists" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_club_id_account_id_key" UNIQUE("club_id","account_id");--> statement-breakpoint
-- Hand-written: Drizzle cannot name the column that ON DELETE SET NULL clears. A plain SET NULL would
-- clear club_id too, which is NOT NULL. Expelling a member deletes its club_members row; this clears only
-- the link and keeps the profile (R41). The key also takes only members of the club.
ALTER TABLE "artists" ADD CONSTRAINT "artists_club_id_account_id_fkey" FOREIGN KEY ("club_id","account_id") REFERENCES "public"."club_members"("club_id","account_id") ON DELETE SET NULL ("account_id") ON UPDATE NO ACTION;
