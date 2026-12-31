import { foreignKey, index, pgEnum, pgTable, uuid } from 'drizzle-orm/pg-core';
import { accounts } from '../auth/auth.schema.js';
import { id, timestamptz } from '../database/columns.js';
import { tickets } from '../ticketing/ticketing.schema.js';

export const checkInMethod = pgEnum('check_in_method', ['QR', 'WALK_IN', 'MANUAL']);
export const manualEntryResult = pgEnum('manual_entry_result', ['CHECKED_IN', 'ALREADY_CHECKED_IN', 'CANCELED']);

// Check-in has no gates (D47, ADR 0012): migration 0014 dropped them.
// The ticket is the primary key, so a ticket has at most one check-in (R32).
// The composite key keeps the ticket in the show of the check-in (R33).
export const checkIns = pgTable(
  'check_ins',
  {
    ticketId: uuid().primaryKey(),
    showId: uuid().notNull(),
    method: checkInMethod().notNull(),
    checkedInAt: timestamptz().notNull().defaultNow(),
    checkedInByAccountId: uuid().notNull(),
  },
  (t) => [
    foreignKey({
      name: 'check_ins_ticket_id_show_id_fkey',
      columns: [t.ticketId, t.showId],
      foreignColumns: [tickets.id, tickets.showId],
    }),
    foreignKey({
      name: 'check_ins_checked_in_by_account_id_fkey',
      columns: [t.checkedInByAccountId],
      foreignColumns: [accounts.id],
    }),
    index('check_ins_show_id_idx').on(t.showId),
  ],
);

export const manualEntries = pgTable(
  'manual_entries',
  {
    id: id(),
    showId: uuid().notNull(),
    ticketId: uuid().notNull(),
    enteredAt: timestamptz().notNull(),
    result: manualEntryResult().notNull(),
    recordedByAccountId: uuid().notNull(),
    recordedAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'manual_entries_ticket_id_show_id_fkey',
      columns: [t.ticketId, t.showId],
      foreignColumns: [tickets.id, tickets.showId],
    }),
    foreignKey({
      name: 'manual_entries_recorded_by_account_id_fkey',
      columns: [t.recordedByAccountId],
      foreignColumns: [accounts.id],
    }),
    index('manual_entries_show_id_idx').on(t.showId),
  ],
);
