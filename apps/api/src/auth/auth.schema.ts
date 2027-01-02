import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, integer, pgEnum, pgTable, primaryKey, smallint, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { clubs } from '../club/club.schema.js';
import { createdAt, id, lowercaseCheck, timestamptz, updatedAt } from '../database/columns.js';
import { campuses, departments } from '../school/school.schema.js';
import { shows } from '../show/show.schema.js';

// PRESIDENT 대표, OFFICER 임원진, MEMBER 부원 (D8, ADR 0007).
export const clubRole = pgEnum('club_role', ['PRESIDENT', 'OFFICER', 'MEMBER']);
// LEAD 공연 대표, STAFF 스태프 (D10, ADR 0007). The artist role is never stored: it comes from the lineup
// (decision 18, ADR 0011).
export const showRole = pgEnum('show_role', ['LEAD', 'STAFF']);
// ACCOUNT makes an account (UC-01), SCHOOL proves a school email for a club application (UC-30),
// ATTENDEE books and opens tickets (UC-24–UC-26).
export const verificationPurpose = pgEnum('verification_purpose', ['ACCOUNT', 'SCHOOL', 'ATTENDEE']);

export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    email: text().notNull(),
    name: text().notNull(),
    // The account photo's object key in image storage (UC-31, docs/adr/0009-image-upload.md).
    photoKey: text(),
    passwordHash: text().notNull(),
    // The account profile (D26, #155). A phone is stored only after its text message code is confirmed
    // (R56), digits only, and one account holds it (R64). The phone and the birth date may be empty:
    // an account made while texts could not be sent, or before #155, needs profile setup (ADR 0018).
    phone: text(),
    birthDate: date({ mode: 'string' }),
    // 학교 소속: a campus from the school list, one of its departments by name, and the entry year.
    // All three or none (R51). Renaming a department follows into the account (R63).
    campusId: uuid(),
    department: text(),
    admissionYear: smallint(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('accounts_email_key').on(t.email),
    lowercaseCheck('accounts_email_check', t.email),
    unique('accounts_phone_key').on(t.phone),
    check('accounts_phone_check', sql`${t.phone} ~ '^01[016789][0-9]{7,8}$'`),
    foreignKey({ name: 'accounts_campus_id_fkey', columns: [t.campusId], foreignColumns: [campuses.id] }),
    foreignKey({
      name: 'accounts_department_fkey',
      columns: [t.campusId, t.department],
      foreignColumns: [departments.campusId, departments.name],
    }).onUpdate('cascade'),
    check(
      'accounts_affiliation_check',
      sql`(${t.campusId} IS NULL) = (${t.department} IS NULL) AND (${t.campusId} IS NULL) = (${t.admissionYear} IS NULL)`,
    ),
    check('accounts_admission_year_check', sql`${t.admissionYear} BETWEEN 1900 AND 2999`),
    index('accounts_campus_id_department_idx').on(t.campusId, t.department),
  ],
);

// A STAGE admin is an account with a row here. Only the admin:grant and admin:revoke commands change
// it; no API route does (D14). It gives no right inside a club.
export const stageAdmins = pgTable(
  'stage_admins',
  {
    accountId: uuid().primaryKey(),
    grantedAt: createdAt(),
  },
  (t) => [foreignKey({ name: 'stage_admins_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] })],
);

export const emailVerifications = pgTable(
  'email_verifications',
  {
    id: id(),
    purpose: verificationPurpose().notNull(),
    email: text().notNull(),
    secretHash: text().notNull(),
    attemptCount: integer().notNull().default(0),
    expiresAt: timestamptz().notNull(),
    verifiedAt: timestamptz(),
    createdAt: createdAt(),
  },
  (t) => [
    check('email_verifications_attempt_count_check', sql`${t.attemptCount} >= 0`),
    lowercaseCheck('email_verifications_email_check', t.email),
    index('email_verifications_email_idx').on(t.email),
  ],
);

// One row per text message code (D49, R56, R65). email is the account asking, or the sign-up's verified
// email before the account exists; the phone token is used only for that email's account. Codes last three
// minutes and tokens thirty, as with email verification. Sends are counted from these rows per phone and
// per email; the client address is counted in memory only.
export const phoneVerifications = pgTable(
  'phone_verifications',
  {
    id: id(),
    email: text().notNull(),
    phone: text().notNull(),
    secretHash: text().notNull(),
    attemptCount: integer().notNull().default(0),
    expiresAt: timestamptz().notNull(),
    verifiedAt: timestamptz(),
    createdAt: createdAt(),
  },
  (t) => [
    check('phone_verifications_attempt_count_check', sql`${t.attemptCount} >= 0`),
    lowercaseCheck('phone_verifications_email_check', t.email),
    check('phone_verifications_phone_check', sql`${t.phone} ~ '^01[016789][0-9]{7,8}$'`),
    index('phone_verifications_phone_idx').on(t.phone),
    index('phone_verifications_email_idx').on(t.email),
    index('phone_verifications_created_at_idx').on(t.createdAt),
  ],
);

// One row per login. Only the SHA-256 of the session token is stored, so a leaked table cannot be
// replayed. A session ends 7 days after last_used_at or at expires_at (30 days after login),
// whichever comes first (docs/architecture/api.md, 운영진 로그인).
export const accountSessions = pgTable(
  'account_sessions',
  {
    id: id(),
    accountId: uuid().notNull(),
    tokenHash: text().notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamptz().notNull().defaultNow(),
    expiresAt: timestamptz().notNull(),
  },
  (t) => [
    foreignKey({ name: 'account_sessions_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }),
    unique('account_sessions_token_hash_key').on(t.tokenHash),
    check('account_sessions_expires_at_check', sql`${t.expiresAt} > ${t.createdAt}`),
    index('account_sessions_account_id_idx').on(t.accountId),
  ],
);

export const clubMembers = pgTable(
  'club_members',
  {
    clubId: uuid().notNull(),
    accountId: uuid().notNull(),
    role: clubRole().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'club_members_pkey', columns: [t.clubId, t.accountId] }),
    foreignKey({ name: 'club_members_club_id_fkey', columns: [t.clubId], foreignColumns: [clubs.id] }),
    foreignKey({ name: 'club_members_account_id_fkey', columns: [t.accountId], foreignColumns: [accounts.id] }),
    index('club_members_account_id_idx').on(t.accountId),
    // One president per club (R2). Checked on every row change, so a hand-over demotes the president
    // before it promotes the officer (docs/architecture/erd.md, 잠금과 외래 키).
    uniqueIndex('club_members_club_id_key')
      .on(t.clubId)
      .where(sql`${t.role} = 'PRESIDENT'`),
  ],
);

// A link a signed-in account opens to join the club as a member (UC-29). Anyone holding a live link
// can join, so only the SHA-256 of its token is kept and the token is shown once, when it is made.
// A link is turned off, not deleted, and a club has one live link at a time (R40).
export const clubJoinLinks = pgTable(
  'club_join_links',
  {
    id: id(),
    clubId: uuid().notNull(),
    tokenHash: text().notNull(),
    createdByAccountId: uuid().notNull(),
    createdAt: createdAt(),
    disabledAt: timestamptz(),
  },
  (t) => [
    foreignKey({ name: 'club_join_links_club_id_fkey', columns: [t.clubId], foreignColumns: [clubs.id] }),
    foreignKey({
      name: 'club_join_links_created_by_account_id_fkey',
      columns: [t.createdByAccountId],
      foreignColumns: [accounts.id],
    }),
    unique('club_join_links_token_hash_key').on(t.tokenHash),
    uniqueIndex('club_join_links_club_id_key')
      .on(t.clubId)
      .where(sql`${t.disabledAt} IS NULL`),
  ],
);

// Show participants, one row per role. club_id is the club that runs the show: the two composite keys
// accept only members of that club and block removing a member who still holds a role (R4).
export const showParticipants = pgTable(
  'show_participants',
  {
    showId: uuid().notNull(),
    accountId: uuid().notNull(),
    role: showRole().notNull(),
    clubId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'show_participants_pkey', columns: [t.showId, t.accountId, t.role] }),
    foreignKey({
      name: 'show_participants_club_id_account_id_fkey',
      columns: [t.clubId, t.accountId],
      foreignColumns: [clubMembers.clubId, clubMembers.accountId],
    }),
    foreignKey({
      name: 'show_participants_show_id_club_id_fkey',
      columns: [t.showId, t.clubId],
      foreignColumns: [shows.id, shows.clubId],
    }),
    index('show_participants_account_id_idx').on(t.accountId),
    index('show_participants_club_id_account_id_idx').on(t.clubId, t.accountId),
    // One lead per show (R3).
    uniqueIndex('show_participants_show_id_key')
      .on(t.showId)
      .where(sql`${t.role} = 'LEAD'`),
  ],
);
