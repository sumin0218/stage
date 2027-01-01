-- D34: every club and every application has a genre. The rows before this migration are demo and test
-- data only (no deployed database yet, #58), and get HIP_HOP (2027-01-01, #177). The default is there
-- only to fill them; new rows must name their genre.
CREATE TYPE "public"."club_genre" AS ENUM('HIP_HOP', 'BAND', 'DANCE', 'CLASSICAL', 'THEATER', 'MUSICAL', 'VOCAL_CHOIR', 'TRADITIONAL');--> statement-breakpoint
ALTER TABLE "club_applications" ADD COLUMN "genre" "club_genre" DEFAULT 'HIP_HOP' NOT NULL;--> statement-breakpoint
ALTER TABLE "club_applications" ALTER COLUMN "genre" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "genre" "club_genre" DEFAULT 'HIP_HOP' NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ALTER COLUMN "genre" DROP DEFAULT;
