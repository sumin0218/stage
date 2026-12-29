import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { accounts } from './auth.schema.js';

export interface AccountSummary {
  accountId: string;
  email: string;
  name: string;
}

const summary = { accountId: accounts.id, email: accounts.email, name: accounts.name };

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
  // sign-ups with one email at once make one account (UC-01 예외 흐름).
  async create(email: string, name: string, passwordHash: string): Promise<AccountSummary | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(accounts)
      .values({ email, name, passwordHash })
      .onConflictDoNothing({ target: accounts.email })
      .returning(summary);
    return row;
  }
}
