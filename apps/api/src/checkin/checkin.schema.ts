import { foreignKey, index, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { accounts } from '../auth/auth.schema.js';
import { createdAt, id, timestamptz } from '../database/columns.js';
import { shows } from '../show/show.schema.js';
import { tickets } from '../ticketing/ticketing.schema.js';

export const checkInMethod = pgEnum('check_in_method', ['QR', 'WALK_IN', 'MANUAL']);
export const manualEntryResult = pgEnum('manual_entry_result', ['CHECKED_IN', 'ALREADY_CHECKED_IN', 'CANCELED']);

export const gates = pgTable(
  'gates',
  {
    id: id(),
    showId: uuid().notNull(),
    name: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: 'gates_show_id_fkey', columns: [t.showId], foreignColumns: [shows.id] }),
    unique('gates_show_id_name_key').on(t.showId, t.name),
    // Target of check_ins and manual_entries (gate_id, show_id).
    unique('gates_id_show_id_key').on(t.id, t.showId),
  ],
);

// The ticket is the primary key, so a ticket has at most one check-in (R32).
// Composite keys keep the ticket and the gate in the same show (R33).
export const checkIns = pgTable(
  'check_ins',
  {
    ticketId: uuid().primaryKey(),
    showId: uuid().notNull(),
    gateId: uuid().notNull(),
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
      name: 'check_ins_gate_id_show_id_fkey',
      columns: [t.gateId, t.showId],
      foreignColumns: [gates.id, gates.showId],
    }),
    foreignKey({
      name: 'check_ins_checked_in_by_account_id_fkey',
      columns: [t.checkedInByAccountId],
      foreignColumns: [accounts.id],
    }),
    index('check_ins_show_id_gate_id_idx').on(t.showId, t.gateId),
  ],
);

export const manualEntries = pgTable(
  'manual_entries',
  {
    id: id(),
    showId: uuid().notNull(),
    gateId: uuid().notNull(),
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
      name: 'manual_entries_gate_id_show_id_fkey',
      columns: [t.gateId, t.showId],
      foreignColumns: [gates.id, gates.showId],
    }),
    foreignKey({
      name: 'manual_entries_recorded_by_account_id_fkey',
      columns: [t.recordedByAccountId],
      foreignColumns: [accounts.id],
    }),
    index('manual_entries_show_id_idx').on(t.showId),
  ],
);
