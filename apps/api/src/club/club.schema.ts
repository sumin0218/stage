import { boolean, foreignKey, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, slugCheck, updatedAt } from '../database/columns.js';

export const clubs = pgTable(
  'clubs',
  {
    id: id(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('clubs_slug_key').on(t.slug), slugCheck('clubs_slug_check', t.slug)],
);

export const artists = pgTable(
  'artists',
  {
    id: id(),
    clubId: uuid().notNull(),
    slug: text().notNull(),
    name: text().notNull(),
    photoKey: text(),
    photoPublicConsent: boolean().notNull().default(false),
    bio: text(),
    bioPublicConsent: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: 'artists_club_id_fkey', columns: [t.clubId], foreignColumns: [clubs.id] }),
    unique('artists_club_id_slug_key').on(t.clubId, t.slug),
    slugCheck('artists_slug_check', t.slug),
  ],
);
