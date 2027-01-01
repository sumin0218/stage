CREATE TABLE "show_photos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"show_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "show_photos_show_id_position_key" UNIQUE("show_id","position"),
	CONSTRAINT "show_photos_position_check" CHECK ("show_photos"."position" > 0)
);
--> statement-breakpoint
ALTER TABLE "show_photos" ADD CONSTRAINT "show_photos_show_id_fkey" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE no action ON UPDATE no action;