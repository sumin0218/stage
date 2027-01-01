import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { artists, clubs } from '../club/club.schema.js';
import { createdAt, id, slugCheck, timestamptz, updatedAt } from '../database/columns.js';

export const showStatus = pgEnum('show_status', ['DRAFT', 'PUBLISHED', 'ENDED']);
export const ticketingMode = pgEnum('ticketing_mode', ['FREE_GENERAL_ADMISSION', 'NONE']);
export const showTheme = pgEnum('show_theme', ['UNDERGROUND']);
export const segmentStatus = pgEnum('segment_status', ['SCHEDULED', 'LIVE', 'DONE', 'SKIPPED']);

export const shows = pgTable(
  'shows',
  {
    id: id(),
    clubId: uuid().notNull(),
    slug: text().notNull(),
    name: text().notNull(),
    status: showStatus().notNull().default('DRAFT'),
    ticketingMode: ticketingMode().notNull(),
    startsAt: timestamptz(),
    // Planned end of the show (R48). The show phase is computed from the two, never stored (R49).
    endsAt: timestamptz(),
    venueName: text(),
    // The address or the building and floor, shown as 위치 on the show pamphlet (D29). Not needed to publish.
    venueLocation: text(),
    venueGuide: text(),
    posterKey: text(),
    // The color taken from the poster (R47). Cleared with the poster.
    posterColor: text(),
    theme: showTheme().notNull().default('UNDERGROUND'),
    accentColor: text(),
    description: text(),
    notice: text(),
    publishedAt: timestamptz(),
    endedAt: timestamptz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: 'shows_club_id_fkey', columns: [t.clubId], foreignColumns: [clubs.id] }),
    unique('shows_club_id_slug_key').on(t.clubId, t.slug),
    // Target of show_participants (show_id, club_id), which keeps a show role inside the show's club (R4).
    unique('shows_id_club_id_key').on(t.id, t.clubId),
    slugCheck('shows_slug_check', t.slug),
    // R58: a published show has the values publishing needs. The booking of a show with free tickets is
    // another context's table, kept by the publish lock and service code (ADR 0015).
    check(
      'shows_status_publish_requirements_check',
      sql`${t.status} = 'DRAFT' OR (${t.startsAt} IS NOT NULL AND ${t.endsAt} IS NOT NULL AND ${t.venueName} IS NOT NULL AND ${t.description} IS NOT NULL AND ${t.venueGuide} IS NOT NULL AND ${t.notice} IS NOT NULL)`,
    ),
    // R48: the end comes after the start. The same instant is refused.
    check('shows_ends_at_check', sql`${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`),
    check('shows_status_published_at_check', sql`(${t.status} = 'DRAFT') = (${t.publishedAt} IS NULL)`),
    check('shows_status_ended_at_check', sql`(${t.status} = 'ENDED') = (${t.endedAt} IS NOT NULL)`),
    check('shows_accent_color_check', sql`${t.accentColor} ~ '^#[0-9A-F]{6}$'`),
    check('shows_poster_color_check', sql`${t.posterColor} ~ '^#[0-9A-F]{6}$'`),
  ],
);

// The artist profiles assigned to a show (D27, R50). Any profile of the club that runs the show, an
// external guest included. The two composite foreign keys keep the artist in that club: club_id is the
// show's club, and the artist must have the same one. The artist key blocks deleting a profile that is
// in a lineup (R7). The lineup keeps no order: it is read by artist name (decision 28, D33).
export const showArtists = pgTable(
  'show_artists',
  {
    showId: uuid().notNull(),
    clubId: uuid().notNull(),
    artistId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'show_artists_pkey', columns: [t.showId, t.artistId] }),
    foreignKey({
      name: 'show_artists_show_id_club_id_fkey',
      columns: [t.showId, t.clubId],
      foreignColumns: [shows.id, shows.clubId],
    }),
    foreignKey({
      name: 'show_artists_artist_id_club_id_fkey',
      columns: [t.artistId, t.clubId],
      foreignColumns: [artists.id, artists.clubId],
    }),
    index('show_artists_artist_id_idx').on(t.artistId),
  ],
);

// The show photos of the pamphlet (D35, R60): at most eight a show, shown by position, the order they
// were added in. The cap is kept under the show row lock; a photo taken away leaves the others' positions
// as they are, and the next one goes after the largest. The unique position catches a writer that skipped
// the lock.
export const showPhotos = pgTable(
  'show_photos',
  {
    id: id(),
    showId: uuid().notNull(),
    objectKey: text().notNull(),
    position: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: 'show_photos_show_id_fkey', columns: [t.showId], foreignColumns: [shows.id] }),
    unique('show_photos_show_id_position_key').on(t.showId, t.position),
    check('show_photos_position_check', sql`${t.position} > 0`),
  ],
);

// Cue sheet root: one row per show, locked by cue sheet saves, live commands and show end.
export const cueSheets = pgTable(
  'cue_sheets',
  {
    showId: uuid().primaryKey(),
    version: integer().notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: 'cue_sheets_show_id_fkey', columns: [t.showId], foreignColumns: [shows.id] }),
    check('cue_sheets_version_check', sql`${t.version} >= 0`),
  ],
);

// UNIQUE (show_id, position) DEFERRABLE INITIALLY DEFERRED lives in the hand-written
// migration 0001 because Drizzle cannot declare deferrable constraints (R11).
export const segments = pgTable(
  'segments',
  {
    id: id(),
    showId: uuid().notNull(),
    position: integer().notNull(),
    title: text().notNull(),
    expectedDuration: integer().notNull(),
    changeoverDuration: integer().notNull().default(0),
    status: segmentStatus().notNull().default('SCHEDULED'),
    startedAt: timestamptz(),
    endedAt: timestamptz(),
    micCount: integer(),
    soundFileName: text(),
    lightingRequest: text(),
    changeoverNote: text(),
    staffNote: text(),
    rehearsalPosition: integer(),
    performerReady: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: 'segments_show_id_fkey', columns: [t.showId], foreignColumns: [cueSheets.showId] }),
    uniqueIndex('segments_show_id_key')
      .on(t.showId)
      .where(sql`${t.status} = 'LIVE'`),
    check('segments_position_check', sql`${t.position} > 0`),
    check(
      'segments_status_started_at_ended_at_check',
      sql`(${t.status} IN ('SCHEDULED', 'SKIPPED') AND ${t.startedAt} IS NULL AND ${t.endedAt} IS NULL)
        OR (${t.status} = 'LIVE' AND ${t.startedAt} IS NOT NULL AND ${t.endedAt} IS NULL)
        OR (${t.status} = 'DONE' AND ${t.startedAt} IS NOT NULL AND ${t.endedAt} IS NOT NULL AND ${t.endedAt} >= ${t.startedAt})`,
    ),
    check('segments_expected_duration_check', sql`${t.expectedDuration} > 0`),
    check('segments_changeover_duration_check', sql`${t.changeoverDuration} >= 0`),
    check('segments_mic_count_check', sql`${t.micCount} >= 0`),
    check('segments_rehearsal_position_check', sql`${t.rehearsalPosition} > 0`),
  ],
);

export const appearances = pgTable(
  'appearances',
  {
    segmentId: uuid().notNull(),
    artistId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ name: 'appearances_pkey', columns: [t.segmentId, t.artistId] }),
    foreignKey({ name: 'appearances_segment_id_fkey', columns: [t.segmentId], foreignColumns: [segments.id] }).onDelete(
      'cascade',
    ),
    foreignKey({ name: 'appearances_artist_id_fkey', columns: [t.artistId], foreignColumns: [artists.id] }),
    index('appearances_artist_id_idx').on(t.artistId),
  ],
);
