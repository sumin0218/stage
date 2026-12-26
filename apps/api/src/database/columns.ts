import { sql } from 'drizzle-orm';
import { check, timestamp, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { uuidv7 } from './uuid.js';

// Shared column and constraint builders. Names follow docs/architecture/erd.md.

export const id = () => uuid().primaryKey().$defaultFn(() => uuidv7());

// Referral rows use UUID v4 so their identifiers carry no creation time (R37).
export const randomId = () => uuid().primaryKey().defaultRandom();

export const timestamptz = () => timestamp({ withTimezone: true });

export const createdAt = () => timestamptz().notNull().defaultNow();

export const updatedAt = () =>
  timestamptz()
    .notNull()
    .defaultNow()
    .$onUpdateFn(() => sql`now()`);

// Club, artist and show slugs: lowercase words joined by hyphens, at most 60 characters.
export const slugCheck = (name: string, column: AnyPgColumn) =>
  check(name, sql`${column} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${column}) <= 60`);

// Emails are stored lowercase so a case variant cannot pass R1 or R28.
export const lowercaseCheck = (name: string, column: AnyPgColumn) =>
  check(name, sql`${column} = lower(${column})`);
