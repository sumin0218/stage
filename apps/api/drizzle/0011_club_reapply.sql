-- UC-30, #145: filing a rejected club application again (R54) and the president post link. The UNIQUE
-- (id, account_id) goes in before the foreign key that refers to it; drizzle-kit wrote them the other
-- way round, which PostgreSQL refuses.
ALTER TABLE "club_applications" ADD COLUMN "president_post_link" text;--> statement-breakpoint
ALTER TABLE "club_applications" ADD COLUMN "previous_application_id" uuid;--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_id_account_id_key" UNIQUE("id","account_id");--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_previous_application_id_fkey" FOREIGN KEY ("previous_application_id","account_id") REFERENCES "public"."club_applications"("id","account_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_applications" ADD CONSTRAINT "club_applications_president_post_link_check" CHECK ("club_applications"."president_post_link" LIKE 'https://%');
