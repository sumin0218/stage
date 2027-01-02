CREATE TABLE "phone_verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"secret_hash" text NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "phone_verifications_attempt_count_check" CHECK ("phone_verifications"."attempt_count" >= 0),
	CONSTRAINT "phone_verifications_email_check" CHECK ("phone_verifications"."email" = lower("phone_verifications"."email")),
	CONSTRAINT "phone_verifications_phone_check" CHECK ("phone_verifications"."phone" ~ '^01[016789][0-9]{7,8}$')
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "birth_date" date;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "campus_id" uuid;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "department" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "admission_year" smallint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "phone_verifications_phone_idx" ON "phone_verifications" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "phone_verifications_email_idx" ON "phone_verifications" USING btree ("email");--> statement-breakpoint
CREATE INDEX "phone_verifications_created_at_idx" ON "phone_verifications" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_campus_id_fkey" FOREIGN KEY ("campus_id") REFERENCES "public"."campuses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_department_fkey" FOREIGN KEY ("campus_id","department") REFERENCES "public"."departments"("campus_id","name") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "accounts_campus_id_department_idx" ON "accounts" USING btree ("campus_id","department");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_phone_key" UNIQUE("phone");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_phone_check" CHECK ("accounts"."phone" ~ '^01[016789][0-9]{7,8}$');--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_affiliation_check" CHECK (("accounts"."campus_id" IS NULL) = ("accounts"."department" IS NULL) AND ("accounts"."campus_id" IS NULL) = ("accounts"."admission_year" IS NULL));--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_admission_year_check" CHECK ("accounts"."admission_year" BETWEEN 1900 AND 2999);