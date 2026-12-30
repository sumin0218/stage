-- D27, R50, #154: the show's lineup as its own rows. A show artist is an artist profile of the club
-- that runs the show, an external guest included; the composite foreign keys keep it in that club.
-- artists_id_club_id_key comes before the foreign key that needs it. artists.tagline is the short line
-- beside the name in a lineup (decision 19).
CREATE TABLE "show_artists" (
	"show_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "show_artists_pkey" PRIMARY KEY("show_id","artist_id"),
	CONSTRAINT "show_artists_position_check" CHECK ("show_artists"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "tagline" text;--> statement-breakpoint
ALTER TABLE "artists" ADD CONSTRAINT "artists_id_club_id_key" UNIQUE("id","club_id");--> statement-breakpoint
ALTER TABLE "show_artists" ADD CONSTRAINT "show_artists_show_id_club_id_fkey" FOREIGN KEY ("show_id","club_id") REFERENCES "public"."shows"("id","club_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_artists" ADD CONSTRAINT "show_artists_artist_id_club_id_fkey" FOREIGN KEY ("artist_id","club_id") REFERENCES "public"."artists"("id","club_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "show_artists_artist_id_idx" ON "show_artists" USING btree ("artist_id");--> statement-breakpoint
-- The lineup the show page showed until now: every artist appearing on a segment of the show, in the
-- order of the first segment it appears on, the artists of one segment by name (setlistAndPerformers).
-- Names compare by the Korean ICU collation, as Intl.Collator('ko') did: Hangul before Latin. The
-- database collation (en_US.utf8) would put Latin first.
-- R17 kept appearances in the show's club; the join on club_id keeps a row that broke it out.
INSERT INTO "show_artists" ("show_id", "club_id", "artist_id", "position")
SELECT "show_id", "club_id", "artist_id",
       (row_number() OVER (PARTITION BY "show_id" ORDER BY "first_position", "name" COLLATE "ko-x-icu", "artist_id") - 1)::integer
FROM (
  SELECT "segments"."show_id", "shows"."club_id", "appearances"."artist_id",
         min("segments"."position") AS "first_position", min("artists"."name") AS "name"
  FROM "appearances"
  JOIN "segments" ON "segments"."id" = "appearances"."segment_id"
  JOIN "shows" ON "shows"."id" = "segments"."show_id"
  JOIN "artists" ON "artists"."id" = "appearances"."artist_id" AND "artists"."club_id" = "shows"."club_id"
  GROUP BY "segments"."show_id", "shows"."club_id", "appearances"."artist_id"
) AS "lineup";
