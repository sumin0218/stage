import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { foreignKeyViolation, uniqueViolation, violation } from '../database/constraint.js';
import { TransactionService } from '../database/transaction.service.js';
import { accounts } from './auth.schema.js';

export interface AccountSummary {
  accountId: string;
  email: string;
  name: string;
}

const summary = { accountId: accounts.id, email: accounts.email, name: accounts.name };

// 학교 소속 as stored: a campus, one of its department names and the entry year (R51, R63).
export interface StoredAffiliation {
  campusId: string;
  department: string;
  admissionYear: number;
}

// The account profile only the account itself reads (R51).
export interface StoredProfile extends AccountSummary {
  photoKey: string | null;
  phone: string | null;
  birthDate: string | null;
  school: StoredAffiliation | null;
}

// What sign-up and profile changes write. A key left out is kept; school null clears the affiliation.
export interface ProfileChanges {
  name?: string;
  phone?: string;
  birthDate?: string;
  school?: StoredAffiliation | null;
}

const profileColumns = {
  ...summary,
  photoKey: accounts.photoKey,
  phone: accounts.phone,
  birthDate: accounts.birthDate,
  campusId: accounts.campusId,
  department: accounts.department,
  admissionYear: accounts.admissionYear,
};

@Injectable()
export class AccountRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async exists(email: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.email, email));
    return rows.length > 0;
  }

  async findByEmail(email: string): Promise<AccountSummary | undefined> {
    const [row] = await this.transactions.executor().select(summary).from(accounts).where(eq(accounts.email, email));
    return row;
  }

  async summaries(accountIds: readonly string[]): Promise<AccountSummary[]> {
    if (accountIds.length === 0) return [];
    return this.transactions.executor().select(summary).from(accounts).where(inArray(accounts.id, [...accountIds]));
  }

  // A linked artist's account as club members read it: the real name and 학교 소속 (R51).
  async linked(accountIds: readonly string[]): Promise<{ accountId: string; name: string; school: StoredAffiliation | null }[]> {
    if (accountIds.length === 0) return [];
    const rows = await this.transactions
      .executor()
      .select({
        accountId: accounts.id,
        name: accounts.name,
        campusId: accounts.campusId,
        department: accounts.department,
        admissionYear: accounts.admissionYear,
      })
      .from(accounts)
      .where(inArray(accounts.id, [...accountIds]));
    return rows.map(affiliationOf);
  }

  async findForLogin(email: string): Promise<(AccountSummary & { passwordHash: string; photoKey: string | null }) | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ ...summary, passwordHash: accounts.passwordHash, photoKey: accounts.photoKey })
      .from(accounts)
      .where(eq(accounts.email, email));
    return row;
  }

  // The account's photo key, with the row locked until the transaction ends, so photo changes go one
  // at a time (R46). FOR NO KEY UPDATE leaves the sessions' foreign key checks free.
  async lockPhoto(accountId: string): Promise<{ photoKey: string | null } | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ photoKey: accounts.photoKey })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .for('no key update');
    return row;
  }

  // Call after lockPhoto.
  async setPhoto(accountId: string, photoKey: string | null): Promise<void> {
    await this.transactions.executor().update(accounts).set({ photoKey }).where(eq(accounts.id, accountId));
  }

  // Returns nothing if the email already has an account. accounts_email_key decides, so two
  // sign-ups with one email at once make one account (UC-01 예외 흐름). The profile's constraints
  // decide the rest: see saved().
  async create(
    email: string,
    passwordHash: string,
    profile: { name: string; birthDate: string; phone?: string; school?: StoredAffiliation },
  ): Promise<AccountSummary | undefined> {
    const { name, birthDate, phone, school } = profile;
    const [row] = await this.saved(() =>
      this.transactions
        .executor()
        .insert(accounts)
        .values({ email, passwordHash, name, birthDate, phone, ...school })
        .onConflictDoNothing({ target: accounts.email })
        .returning(summary),
    );
    return row;
  }

  async profile(accountId: string): Promise<StoredProfile | undefined> {
    const [row] = await this.transactions.executor().select(profileColumns).from(accounts).where(eq(accounts.id, accountId));
    return row && profileOf(row);
  }

  // Whether the account still has to finish its profile: no phone or no birth date (ADR 0018).
  async setupState(accountId: string): Promise<{ phone: string | null; birthDate: string | null } | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ phone: accounts.phone, birthDate: accounts.birthDate })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    return row;
  }

  // The account that holds the number, if any (R64).
  async phoneHolder(phone: string): Promise<string | undefined> {
    const [row] = await this.transactions.executor().select({ id: accounts.id }).from(accounts).where(eq(accounts.phone, phone));
    return row?.id;
  }

  async updateProfile(accountId: string, changes: ProfileChanges): Promise<void> {
    const { school, ...rest } = changes;
    const affiliation =
      school === undefined ? {} : school === null ? { campusId: null, department: null, admissionYear: null } : school;
    await this.saved(() => this.transactions.executor().update(accounts).set({ ...rest, ...affiliation }).where(eq(accounts.id, accountId)));
  }

  // R64: accounts_phone_key keeps one account per number even when two accounts save it at once; the
  // later one gets PHONE_ALREADY_REGISTERED. The school foreign keys refuse a campus or department that
  // was removed after the caller checked it. The write runs in a savepoint, so the transaction stays
  // usable after a refusal.
  private async saved<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await this.transactions.savepoint(write);
    } catch (error) {
      const broken = violation(error);
      if (broken?.code === uniqueViolation && broken.constraint === 'accounts_phone_key') throw new AppError('PHONE_ALREADY_REGISTERED');
      if (broken?.code === foreignKeyViolation && broken.constraint === 'accounts_campus_id_fkey') {
        throw new AppError('REFERENCE_NOT_FOUND', { field: 'school.campusId' });
      }
      if (broken?.code === foreignKeyViolation && broken.constraint === 'accounts_department_fkey') {
        throw new AppError('REFERENCE_NOT_FOUND', { field: 'school.department' });
      }
      throw error;
    }
  }
}

// The affiliation columns as one value. accounts_affiliation_check keeps the three set together.
export function affiliationOf<T extends { campusId: string | null; department: string | null; admissionYear: number | null }>(
  row: T,
): Omit<T, 'campusId' | 'department' | 'admissionYear'> & { school: StoredAffiliation | null } {
  const { campusId, department, admissionYear, ...rest } = row;
  const school = campusId !== null && department !== null && admissionYear !== null ? { campusId, department, admissionYear } : null;
  return { ...rest, school };
}

function profileOf(row: {
  accountId: string;
  email: string;
  name: string;
  photoKey: string | null;
  phone: string | null;
  birthDate: string | null;
  campusId: string | null;
  department: string | null;
  admissionYear: number | null;
}): StoredProfile {
  return affiliationOf(row);
}

