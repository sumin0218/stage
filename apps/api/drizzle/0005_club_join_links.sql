-- Club join links (UC-29, R40). Only the SHA-256 of a link token is stored, and a club has one live
-- link at a time: the partial UNIQUE on club_id covers the rows not yet turned off.
CREATE TABLE "club_join_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"club_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by_account_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"disabled_at" timestamp with time zone,
	CONSTRAINT "club_join_links_token_hash_key" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "club_join_links" ADD CONSTRAINT "club_join_links_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_join_links" ADD CONSTRAINT "club_join_links_created_by_account_id_fkey" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "club_join_links_club_id_key" ON "club_join_links" USING btree ("club_id") WHERE "club_join_links"."disabled_at" IS NULL;