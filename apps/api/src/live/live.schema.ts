import { sql } from 'drizzle-orm';
import { check, foreignKey, integer, jsonb, pgEnum, pgTable, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { accounts } from '../auth/auth.schema.js';
import { id, timestamptz } from '../database/columns.js';
import { shows } from '../show/show.schema.js';

export const liveLogKind = pgEnum('live_log_kind', ['START', 'END', 'SKIP', 'REORDER', 'CORRECTION']);

// Append-only (R18). Triggers from migration 0001 reject UPDATE, DELETE and TRUNCATE.
// segment_id and completed_segment_id have no foreign key so the log outlives a deleted segment.
export const liveLogs = pgTable(
  'live_logs',
  {
    id: id(),
    showId: uuid().notNull(),
    sequence: integer().notNull(),
    kind: liveLogKind().notNull(),
    segmentId: uuid(),
    completedSegmentId: uuid(),
    effectiveAt: timestamptz(),
    correctsLogId: uuid(),
    cueSheetVersion: integer(),
    detail: jsonb(),
    actorAccountId: uuid().notNull(),
    recordedAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: 'live_logs_show_id_fkey', columns: [t.showId], foreignColumns: [shows.id] }),
    foreignKey({ name: 'live_logs_corrects_log_id_fkey', columns: [t.correctsLogId], foreignColumns: [t.id] }),
    foreignKey({
      name: 'live_logs_actor_account_id_fkey',
      columns: [t.actorAccountId],
      foreignColumns: [accounts.id],
    }),
    unique('live_logs_show_id_sequence_key').on(t.showId, t.sequence),
    check('live_logs_sequence_check', sql`${t.sequence} > 0`),
    check(
      'live_logs_kind_check',
      sql`(${t.kind} IN ('START', 'END') AND ${t.segmentId} IS NOT NULL AND ${t.effectiveAt} IS NOT NULL)
        OR (${t.kind} = 'SKIP' AND ${t.segmentId} IS NOT NULL)
        OR (${t.kind} = 'REORDER' AND ${t.cueSheetVersion} IS NOT NULL AND ${t.detail} IS NOT NULL)
        OR (${t.kind} = 'CORRECTION' AND ${t.correctsLogId} IS NOT NULL)`,
    ),
    // A state-reverting correction (no effective_at) happens at most once per log (R20).
    uniqueIndex('live_logs_corrects_log_id_key')
      .on(t.correctsLogId)
      .where(sql`${t.kind} = 'CORRECTION' AND ${t.effectiveAt} IS NULL`),
  ],
);
