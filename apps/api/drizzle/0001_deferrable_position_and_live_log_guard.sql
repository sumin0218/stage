-- Hand-written: Drizzle cannot declare deferrable constraints or triggers (docs/architecture/erd.md).
-- R11: positions overlap while a cue sheet is reordered, so uniqueness is checked at commit.
ALTER TABLE "segments" ADD CONSTRAINT "segments_show_id_position_key" UNIQUE ("show_id", "position") DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
-- R18: live logs are append-only. A correction is a new row, never an edit.
CREATE FUNCTION "live_logs_reject_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'live_logs is append-only: % rejected', TG_OP;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "live_logs_reject_update_delete" BEFORE UPDATE OR DELETE ON "live_logs" FOR EACH ROW EXECUTE FUNCTION "live_logs_reject_change"();--> statement-breakpoint
CREATE TRIGGER "live_logs_reject_truncate" BEFORE TRUNCATE ON "live_logs" FOR EACH STATEMENT EXECUTE FUNCTION "live_logs_reject_change"();
