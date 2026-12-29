ALTER TABLE "accounts" ADD COLUMN "photo_key" text;--> statement-breakpoint
ALTER TABLE "shows" ADD COLUMN "poster_color" text;--> statement-breakpoint
ALTER TABLE "shows" ADD CONSTRAINT "shows_poster_color_check" CHECK ("shows"."poster_color" ~ '^#[0-9A-F]{6}$');