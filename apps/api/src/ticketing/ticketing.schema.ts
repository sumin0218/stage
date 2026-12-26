import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts } from '../auth/auth.schema.js';
import { artists } from '../club/club.schema.js';
import { createdAt, id, lowercaseCheck, randomId, timestamptz, updatedAt } from '../database/columns.js';
import { shows } from '../show/show.schema.js';

export const ticketType = pgEnum('ticket_type', ['GENERAL', 'PERFORMER_INVITE', 'GUEST_INVITE', 'WALK_IN']);
export const ticketStatus = pgEnum('ticket_status', ['ISSUED', 'CANCELED', 'CHECKED_IN']);
export const inviteLinkStatus = pgEnum('invite_link_status', ['ACTIVE', 'USED', 'REVOKED']);

// Inventory root: one row per show with free general admission, locked while allocations change (R22).
export const inventories = pgTable(
  'inventories',
  {
    showId: uuid().primaryKey(),
    capacity: integer().notNull(),
    bookingOpensAt: timestamptz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: 'inventories_show_id_fkey', columns: [t.showId], foreignColumns: [shows.id] }),
    check('inventories_capacity_check', sql`${t.capacity} >= 0`),
  ],
);

export const ticketAllocations = pgTable(
  'ticket_allocations',
  {
    showId: uuid().notNull(),
    ticketType: ticketType().notNull(),
    allocation: integer().notNull().default(0),
    validCount: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'ticket_allocations_pkey', columns: [t.showId, t.ticketType] }),
    foreignKey({
      name: 'ticket_allocations_show_id_fkey',
      columns: [t.showId],
      foreignColumns: [inventories.showId],
    }),
    check('ticket_allocations_allocation_check', sql`${t.allocation} >= 0`),
    check('ticket_allocations_valid_count_check', sql`${t.validCount} >= 0`),
    // The last guard against overbooking (R23).
    check('ticket_allocations_valid_count_allocation_check', sql`${t.validCount} <= ${t.allocation}`),
  ],
);

export const inviteQuotas = pgTable(
  'invite_quotas',
  {
    showId: uuid().notNull(),
    artistId: uuid().notNull(),
    quota: integer().notNull(),
  },
  (t) => [
    primaryKey({ name: 'invite_quotas_pkey', columns: [t.showId, t.artistId] }),
    foreignKey({ name: 'invite_quotas_show_id_fkey', columns: [t.showId], foreignColumns: [inventories.showId] }),
    foreignKey({ name: 'invite_quotas_artist_id_fkey', columns: [t.artistId], foreignColumns: [artists.id] }),
    check('invite_quotas_quota_check', sql`${t.quota} >= 0`),
  ],
);

export const inviteLinks = pgTable(
  'invite_links',
  {
    id: id(),
    showId: uuid().notNull(),
    ticketType: ticketType().notNull(),
    artistId: uuid(),
    token: text().notNull(),
    status: inviteLinkStatus().notNull().default('ACTIVE'),
    expiresAt: timestamptz().notNull(),
    usedAt: timestamptz(),
    revokedAt: timestamptz(),
    createdByAccountId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('invite_links_token_key').on(t.token),
    // Target of tickets (invite_link_id, show_id, ticket_type).
    unique('invite_links_id_show_id_ticket_type_key').on(t.id, t.showId, t.ticketType),
    foreignKey({
      name: 'invite_links_show_id_ticket_type_fkey',
      columns: [t.showId, t.ticketType],
      foreignColumns: [ticketAllocations.showId, ticketAllocations.ticketType],
    }),
    foreignKey({
      name: 'invite_links_show_id_artist_id_fkey',
      columns: [t.showId, t.artistId],
      foreignColumns: [inviteQuotas.showId, inviteQuotas.artistId],
    }),
    foreignKey({
      name: 'invite_links_created_by_account_id_fkey',
      columns: [t.createdByAccountId],
      foreignColumns: [accounts.id],
    }),
    check('invite_links_ticket_type_check', sql`${t.ticketType} IN ('PERFORMER_INVITE', 'GUEST_INVITE')`),
    check(
      'invite_links_ticket_type_artist_id_check',
      sql`(${t.ticketType} = 'PERFORMER_INVITE') = (${t.artistId} IS NOT NULL)`,
    ),
    check('invite_links_status_used_at_check', sql`(${t.status} = 'USED') = (${t.usedAt} IS NOT NULL)`),
    check('invite_links_status_revoked_at_check', sql`(${t.status} = 'REVOKED') = (${t.revokedAt} IS NOT NULL)`),
    check('invite_links_expires_at_created_at_check', sql`${t.expiresAt} > ${t.createdAt}`),
    index('invite_links_show_id_ticket_type_status_idx').on(t.showId, t.ticketType, t.status),
    index('invite_links_show_id_artist_id_idx').on(t.showId, t.artistId),
  ],
);

export const tickets = pgTable(
  'tickets',
  {
    id: id(),
    showId: uuid().notNull(),
    ticketType: ticketType().notNull(),
    status: ticketStatus().notNull().default('ISSUED'),
    verifiedEmail: text(),
    qrToken: text(),
    inviteLinkId: uuid(),
    issuedAt: timestamptz().notNull().defaultNow(),
    canceledAt: timestamptz(),
  },
  (t) => [
    // One valid ticket per verified email per show (R28). Reopening a ticket uses this index too.
    uniqueIndex('tickets_show_id_verified_email_key')
      .on(t.showId, t.verifiedEmail)
      .where(sql`${t.status} <> 'CANCELED'`),
    unique('tickets_qr_token_key').on(t.qrToken),
    unique('tickets_invite_link_id_key').on(t.inviteLinkId),
    // Target of check_ins, manual_entries and idempotency_keys (ticket_id, show_id).
    unique('tickets_id_show_id_key').on(t.id, t.showId),
    foreignKey({
      name: 'tickets_show_id_ticket_type_fkey',
      columns: [t.showId, t.ticketType],
      foreignColumns: [ticketAllocations.showId, ticketAllocations.ticketType],
    }),
    foreignKey({
      name: 'tickets_invite_link_id_show_id_ticket_type_fkey',
      columns: [t.inviteLinkId, t.showId, t.ticketType],
      foreignColumns: [inviteLinks.id, inviteLinks.showId, inviteLinks.ticketType],
    }),
    lowercaseCheck('tickets_verified_email_check', t.verifiedEmail),
    check('tickets_ticket_type_verified_email_check', sql`(${t.ticketType} = 'WALK_IN') = (${t.verifiedEmail} IS NULL)`),
    check('tickets_ticket_type_qr_token_check', sql`(${t.ticketType} = 'WALK_IN') = (${t.qrToken} IS NULL)`),
    check('tickets_ticket_type_status_check', sql`${t.ticketType} <> 'WALK_IN' OR ${t.status} = 'CHECKED_IN'`),
    check(
      'tickets_ticket_type_invite_link_id_check',
      sql`(${t.ticketType} IN ('PERFORMER_INVITE', 'GUEST_INVITE')) = (${t.inviteLinkId} IS NOT NULL)`,
    ),
    check('tickets_status_canceled_at_check', sql`(${t.status} = 'CANCELED') = (${t.canceledAt} IS NOT NULL)`),
    index('tickets_show_id_ticket_type_status_idx').on(t.showId, t.ticketType, t.status),
  ],
);

// ticket_id is empty only inside the transaction that inserted the key (R31).
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    showId: uuid().notNull(),
    key: text().notNull(),
    ticketId: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'idempotency_keys_pkey', columns: [t.showId, t.key] }),
    foreignKey({
      name: 'idempotency_keys_show_id_fkey',
      columns: [t.showId],
      foreignColumns: [inventories.showId],
    }),
    foreignKey({
      name: 'idempotency_keys_ticket_id_show_id_fkey',
      columns: [t.ticketId, t.showId],
      foreignColumns: [tickets.id, tickets.showId],
    }),
  ],
);

// No ticket, email or time columns: a row cannot be traced back to a booking (R37).
export const bookingReferrals = pgTable(
  'booking_referrals',
  {
    id: randomId(),
    showId: uuid().notNull(),
    artistId: uuid().notNull(),
  },
  (t) => [
    foreignKey({
      name: 'booking_referrals_show_id_fkey',
      columns: [t.showId],
      foreignColumns: [inventories.showId],
    }),
    foreignKey({ name: 'booking_referrals_artist_id_fkey', columns: [t.artistId], foreignColumns: [artists.id] }),
    index('booking_referrals_show_id_artist_id_idx').on(t.showId, t.artistId),
  ],
);
