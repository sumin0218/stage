-- UC-40: the planned end of a show (R48, #152). The show phase is computed from the schedule and never
-- stored (R49). Publishing does not need it yet: that comes with the studio's end field (decision 15).
ALTER TABLE "shows" ADD COLUMN "ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shows" ADD CONSTRAINT "shows_ends_at_check" CHECK ("shows"."ends_at" IS NULL OR "shows"."ends_at" > "shows"."starts_at");