-- Decision 28 (#181): a show's lineup keeps no order. Audiences and the studio read it by artist name
-- in 가나다 order, so the stored position and its CHECK go. Lineup rows themselves stay.
ALTER TABLE "show_artists" DROP CONSTRAINT "show_artists_position_check";--> statement-breakpoint
ALTER TABLE "show_artists" DROP COLUMN "position";
