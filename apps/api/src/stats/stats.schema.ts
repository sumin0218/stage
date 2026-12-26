import { foreignKey, index, pgTable, uuid } from 'drizzle-orm/pg-core';
import { artists } from '../club/club.schema.js';
import { randomId } from '../database/columns.js';
import { shows } from '../show/show.schema.js';

// No email, IP, device or time columns (R37).
export const visitReferrals = pgTable(
  'visit_referrals',
  {
    id: randomId(),
    showId: uuid().notNull(),
    artistId: uuid().notNull(),
  },
  (t) => [
    foreignKey({ name: 'visit_referrals_show_id_fkey', columns: [t.showId], foreignColumns: [shows.id] }),
    foreignKey({ name: 'visit_referrals_artist_id_fkey', columns: [t.artistId], foreignColumns: [artists.id] }),
    index('visit_referrals_show_id_artist_id_idx').on(t.showId, t.artistId),
  ],
);
