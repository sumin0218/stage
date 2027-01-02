import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, pgEnum, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { accounts } from '../auth/auth.schema.js';
import { createdAt, id, slugCheck, timestamptz, updatedAt } from '../database/columns.js';
import { campuses } from '../school/school.schema.js';
import { guestTypes } from './domain/artist.js';
import { clubGenres } from './domain/club-application.js';

export const clubApplicationStatus = pgEnum('club_application_status', ['PENDING', 'APPROVED', 'REJECTED']);
// D34: the kind of shows a club puts on. Chosen on the application and kept once approved (정할 것 26).
export const clubGenre = pgEnum('club_genre', clubGenres);
// D44, D52: where an artist without an account comes from (R59).
export const guestType = pgEnum('guest_type', guestTypes);

export const clubs = pgTable(
  'clubs',
  {
    id: id(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text(),
    // Copied from the approved application (D34). Migration 0015 gave the clubs before it HIP_HOP.
    genre: clubGenre().notNull(),
    // Copied from the approved application (D51). Clubs approved before migration 0014 may lack one.
    homepageUrl: text(),
    instagramUrl: text(),
    // D56: the campus the club belongs to, copied from the approved application. Clubs made before
    // migration 0020 have none until a STAGE admin links them (UC-41).
    campusId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('clubs_slug_key').on(t.slug),
    foreignKey({ name: 'clubs_campus_id_fkey', columns: [t.campusId], foreignColumns: [campuses.id] }),
    index('clubs_campus_id_idx').on(t.campusId),
    slugCheck('clubs_slug_check', t.slug),
    check('clubs_homepage_url_check', sql`${t.homepageUrl} LIKE 'https://%'`),
    check('clubs_instagram_url_check', sql`${t.instagramUrl} LIKE 'https://%'`),
  ],
);

// A request to register a club, decided once by a STAGE admin (UC-30, R42–R44). Approving makes the
// club and its president in the same transaction. school_email and note are for the applicant and
// STAGE admins only (docs/architecture/erd.md, 개인정보).
export const clubApplications = pgTable(
  'club_applications',
  {
    id: id(),
    accountId: uuid().notNull(),
    slug: text().notNull(),
    name: text().notNull(),
    description: text(),
    // D56: the campus chosen from the school list; school_name keeps its name as it was when filed.
    // Applications filed before migration 0020 have no campus and the school name the applicant typed.
    campusId: uuid(),
    schoolName: text().notNull(),
    // R61: under a mail domain of the campus's school, checked by the service when filed.
    schoolEmail: text().notNull(),
    // D34. Migration 0015 gave the applications before it HIP_HOP.
    genre: clubGenre().notNull(),
    // Both required for a new application (D51). An application filed before migration 0014 had one
    // official link, moved to the column its host fits, so it may lack the other.
    homepageUrl: text(),
    instagramUrl: text(),
    presidentPostLink: text(),
    note: text().notNull(),
    previousApplicationId: uuid(),
    status: clubApplicationStatus().notNull().default('PENDING'),
    rejectReason: text(),
    decidedByAccountId: uuid(),
    decidedAt: timestamptz(),
    clubId: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: 'club_applications_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }),
    foreignKey({
      name: 'club_applications_decided_by_account_id_fkey',
      columns: [t.decidedByAccountId],
      foreignColumns: [accounts.id],
    }),
    foreignKey({ name: 'club_applications_club_id_fkey', columns: [t.clubId], foreignColumns: [clubs.id] }),
    foreignKey({ name: 'club_applications_campus_id_fkey', columns: [t.campusId], foreignColumns: [campuses.id] }),
    // R54: an application filed again points at an earlier application of the same account.
    unique('club_applications_id_account_id_key').on(t.id, t.accountId),
    foreignKey({
      name: 'club_applications_previous_application_id_fkey',
      columns: [t.previousApplicationId, t.accountId],
      foreignColumns: [t.id, t.accountId],
    }),
    // R42: one pending application per account. R43: a slug is held by one pending application.
    uniqueIndex('club_applications_account_id_key').on(t.accountId).where(sql`${t.status} = 'PENDING'`),
    uniqueIndex('club_applications_slug_key').on(t.slug).where(sql`${t.status} = 'PENDING'`),
    unique('club_applications_club_id_key').on(t.clubId),
    slugCheck('club_applications_slug_check', t.slug),
    // R44: the decision columns match the status.
    check(
      'club_applications_status_check',
      sql`(${t.status} = 'PENDING' AND ${t.decidedByAccountId} IS NULL AND ${t.decidedAt} IS NULL AND ${t.clubId} IS NULL)
        OR (${t.status} = 'APPROVED' AND ${t.decidedByAccountId} IS NOT NULL AND ${t.decidedAt} IS NOT NULL AND ${t.clubId} IS NOT NULL)
        OR (${t.status} = 'REJECTED' AND ${t.decidedByAccountId} IS NOT NULL AND ${t.decidedAt} IS NOT NULL AND ${t.clubId} IS NULL)`,
    ),
    check('club_applications_reject_reason_check', sql`(${t.status} = 'REJECTED') = (${t.rejectReason} IS NOT NULL)`),
    check(
      'club_applications_school_email_check',
      sql`${t.schoolEmail} = lower(${t.schoolEmail}) AND ${t.schoolEmail} LIKE '%_@%_.%_'`,
    ),
    check('club_applications_homepage_url_check', sql`${t.homepageUrl} LIKE 'https://%'`),
    check('club_applications_instagram_url_check', sql`${t.instagramUrl} LIKE 'https://%'`),
    check('club_applications_president_post_link_check', sql`${t.presidentPostLink} LIKE 'https://%'`),
    index('club_applications_status_created_at_idx').on(t.status, t.createdAt),
    index('club_applications_account_id_idx').on(t.accountId),
    index('club_applications_campus_id_idx').on(t.campusId),
  ],
);

// account_id is the member account linked to the profile; a guest profile has none (D12). The foreign
// key (club_id, account_id) → club_members ON DELETE SET NULL (account_id) lives in the hand-written part
// of migration 0007, because Drizzle cannot name the column that SET NULL clears. It takes only members
// of the club, and expelling one clears the link but keeps the profile (R41).
export const artists = pgTable(
  'artists',
  {
    id: id(),
    clubId: uuid().notNull(),
    accountId: uuid(),
    // R59: only a profile without an account has these. A profile whose member was expelled keeps
    // NULL until officers set it, because the foreign key's SET NULL cannot fill in another column.
    guestType: guestType(),
    schoolName: text(),
    slug: text().notNull(),
    name: text().notNull(),
    photoKey: text(),
    bio: text(),
    // 사진·소개 공개: one consent for the photo and the bio (decision 12, R45).
    profilePublicConsent: boolean().notNull().default(false),
    // @ left off, lowercase (decision 20). Audiences see it only with 인스타그램 공개.
    instagramHandle: text(),
    instagramPublicConsent: boolean().notNull().default(false),
    // The short line beside the name in a lineup and on the performer page, such as 보컬 or 재즈 밴드
    // (decision 19). Officers set it like the name, and audiences see it without consent.
    tagline: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: 'artists_club_id_fkey', columns: [t.clubId], foreignColumns: [clubs.id] }),
    unique('artists_club_id_slug_key').on(t.clubId, t.slug),
    // show_artists points at (id, club_id) so that a lineup holds only the show's club's artists (R50).
    unique('artists_id_club_id_key').on(t.id, t.clubId),
    // One profile per member and club. Unlinked profiles have NULL here, which never collides (R41).
    unique('artists_club_id_account_id_key').on(t.clubId, t.accountId),
    slugCheck('artists_slug_check', t.slug),
    check('artists_guest_type_check', sql`${t.accountId} IS NULL OR (${t.guestType} IS NULL AND ${t.schoolName} IS NULL)`),
    check(
      'artists_school_name_check',
      sql`coalesce(${t.guestType} = 'OTHER_SCHOOL', false) = (${t.schoolName} IS NOT NULL)`,
    ),
    check('artists_instagram_handle_check', sql`${t.instagramHandle} ~ '^[a-z0-9._]{1,30}$'`),
  ],
);
