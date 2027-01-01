-- R58 (D41, #167): a published show also needs its planned end, description, guide and notice, not only
-- its start and venue. The rows before this migration are demo and test data only (no deployed database
-- yet, #58). A published show missing one gets a placeholder its operators replace: the end two hours
-- after the start, and sentences that say the text is still being written. Drafts are left as they are.
-- The booking of a show with free tickets is ticketing's table and not checked here (ADR 0015).
UPDATE "shows" SET "ends_at" = "starts_at" + interval '2 hours' WHERE "status" <> 'DRAFT' AND "ends_at" IS NULL;--> statement-breakpoint
UPDATE "shows" SET "description" = '공연 소개를 준비하고 있어요.' WHERE "status" <> 'DRAFT' AND "description" IS NULL;--> statement-breakpoint
UPDATE "shows" SET "venue_guide" = '오시는 길을 준비하고 있어요.' WHERE "status" <> 'DRAFT' AND "venue_guide" IS NULL;--> statement-breakpoint
UPDATE "shows" SET "notice" = '유의사항을 준비하고 있어요.' WHERE "status" <> 'DRAFT' AND "notice" IS NULL;--> statement-breakpoint
ALTER TABLE "shows" DROP CONSTRAINT "shows_status_starts_at_venue_name_check";--> statement-breakpoint
ALTER TABLE "shows" ADD CONSTRAINT "shows_status_publish_requirements_check" CHECK ("shows"."status" = 'DRAFT' OR ("shows"."starts_at" IS NOT NULL AND "shows"."ends_at" IS NOT NULL AND "shows"."venue_name" IS NOT NULL AND "shows"."description" IS NOT NULL AND "shows"."venue_guide" IS NOT NULL AND "shows"."notice" IS NOT NULL));