import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgEnum, pgTable, text } from 'drizzle-orm/pg-core';
import { createdAt, id, timestamptz } from '../database/columns.js';

export const outboxEventKind = pgEnum('outbox_event_kind', ['TICKET_ISSUED', 'EMAIL_VERIFICATION', 'CLUB_APPLICATION_DECIDED']);
export const outboxStatus = pgEnum('outbox_status', ['PENDING', 'SENT', 'FAILED']);

// References no other table: the payload carries everything the mail needs and is cleared
// once the event is processed, so no address or code stays behind (R36).
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: id(),
    kind: outboxEventKind().notNull(),
    payload: jsonb(),
    status: outboxStatus().notNull().default('PENDING'),
    attemptCount: integer().notNull().default(0),
    nextAttemptAt: timestamptz().notNull().defaultNow(),
    lastErrorCode: text(),
    createdAt: createdAt(),
    processedAt: timestamptz(),
  },
  (t) => [
    check('outbox_events_status_payload_check', sql`(${t.status} = 'PENDING') = (${t.payload} IS NOT NULL)`),
    check('outbox_events_status_processed_at_check', sql`(${t.status} = 'PENDING') = (${t.processedAt} IS NULL)`),
    check('outbox_events_attempt_count_check', sql`${t.attemptCount} >= 0`),
    index('outbox_events_next_attempt_at_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'PENDING'`),
  ],
);
