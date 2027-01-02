import { sql } from 'drizzle-orm';
import { check, foreignKey, index, pgTable, primaryKey, text, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, updatedAt } from '../database/columns.js';

// The school list (D56, ADR 0016). Migration 0020 seeds it from the 2026 public data; STAGE admins
// add and fix rows afterwards (UC-41). Schools and campuses are never deleted, because clubs and
// applications point at campuses.
export const schools = pgTable(
  'schools',
  {
    id: id(),
    name: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // R62: one row per school name.
    unique('schools_name_key').on(t.name),
    check('schools_name_check', sql`${t.name} = btrim(${t.name}) AND char_length(${t.name}) BETWEEN 1 AND 60`),
  ],
);

// A campus without a name is the school's only campus as the public data lists it (D56).
export const campuses = pgTable(
  'campuses',
  {
    id: id(),
    schoolId: uuid().notNull(),
    name: text(),
    // 시·도 (school/domain/school.ts, regions). A campus an admin adds may leave it empty.
    region: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ name: 'campuses_school_id_fkey', columns: [t.schoolId], foreignColumns: [schools.id] }),
    // R62: a campus name once per school, and one unnamed campus per school.
    unique('campuses_school_id_name_key').on(t.schoolId, t.name).nullsNotDistinct(),
    // The target of school_email_domains' composite foreign key.
    unique('campuses_id_school_id_key').on(t.id, t.schoolId),
    check('campuses_name_check', sql`${t.name} = btrim(${t.name}) AND char_length(${t.name}) BETWEEN 1 AND 40`),
  ],
);

// R61: a school email counts for a school when its domain is one of these or under one. campus_id
// narrows the domain to one campus of the same school (R62).
export const schoolEmailDomains = pgTable(
  'school_email_domains',
  {
    schoolId: uuid().notNull(),
    domain: text().notNull(),
    campusId: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'school_email_domains_pkey', columns: [t.schoolId, t.domain] }),
    foreignKey({ name: 'school_email_domains_school_id_fkey', columns: [t.schoolId], foreignColumns: [schools.id] }),
    foreignKey({
      name: 'school_email_domains_campus_id_school_id_fkey',
      columns: [t.campusId, t.schoolId],
      foreignColumns: [campuses.id, campuses.schoolId],
    }),
    check(
      'school_email_domains_domain_check',
      sql`char_length(${t.domain}) <= 253 AND ${t.domain} ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'`,
    ),
    // Verification and the campus lookup read by domain.
    index('school_email_domains_domain_idx').on(t.domain),
  ],
);

// A campus's department list (R63, ADR 0017). Migration 0021 seeds it from the 2025 public data; STAGE
// admins add, rename and remove rows afterwards (UC-41). The name is the key: an account keeps the name
// itself, and its foreign key follows a rename (#155).
export const departments = pgTable(
  'departments',
  {
    campusId: uuid().notNull(),
    name: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ name: 'departments_pkey', columns: [t.campusId, t.name] }),
    foreignKey({ name: 'departments_campus_id_fkey', columns: [t.campusId], foreignColumns: [campuses.id] }),
    check('departments_name_check', sql`${t.name} = btrim(${t.name}) AND char_length(${t.name}) BETWEEN 1 AND 60`),
  ],
);
