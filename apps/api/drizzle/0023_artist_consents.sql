-- Decision 12: one consent for an artist's photo and bio, and a separate one for its Instagram handle.
-- The two old consents become one that is on only where both were on, so nothing an artist had not
-- agreed to show becomes public (R45).
ALTER TABLE "artists" ADD COLUMN "profile_public_consent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "artists" SET "profile_public_consent" = "photo_public_consent" AND "bio_public_consent";--> statement-breakpoint
ALTER TABLE "artists" DROP COLUMN "photo_public_consent";--> statement-breakpoint
ALTER TABLE "artists" DROP COLUMN "bio_public_consent";--> statement-breakpoint
-- Decision 20: the handle lives on the artist profile, without the @ and in lowercase.
ALTER TABLE "artists" ADD COLUMN "instagram_handle" text;--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "instagram_public_consent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_instagram_handle_check" CHECK ("artists"."instagram_handle" ~ '^[a-z0-9._]{1,30}$');
