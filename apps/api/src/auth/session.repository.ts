import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, lte, or, sql } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import type { AccountSummary } from './account.repository.js';
import { accounts, accountSessions } from './auth.schema.js';
import { session } from './domain/limits.js';

const now = sql`statement_timestamp()`;
const ago = (ms: number) => sql`statement_timestamp() - make_interval(secs => ${ms / 1000})`;
const atDbTime = sql<Date>`statement_timestamp()`.mapWith(accountSessions.lastUsedAt);

export interface StoredSession {
  sessionId: string;
  lastUsedAt: Date;
  expiresAt: Date;
}

export interface ActiveSession extends StoredSession {
  account: AccountSummary & { photoKey: string | null };
  now: Date;
}

const stored = {
  sessionId: accountSessions.id,
  lastUsedAt: accountSessions.lastUsedAt,
  expiresAt: accountSessions.expiresAt,
};

@Injectable()
export class SessionRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async create(accountId: string, tokenHash: string): Promise<StoredSession> {
    const [row] = await this.transactions
      .executor()
      .insert(accountSessions)
      .values({
        accountId,
        tokenHash,
        lastUsedAt: now,
        expiresAt: sql`statement_timestamp() + make_interval(secs => ${session.absoluteMs / 1000})`,
      })
      .returning(stored);
    return row;
  }

  // Ended sessions of one account are deleted when it signs in again, so the table holds at most
  // the sessions that ended since each account's last login.
  async removeEnded(accountId: string) {
    await this.transactions
      .executor()
      .delete(accountSessions)
      .where(and(
        eq(accountSessions.accountId, accountId),
        or(lte(accountSessions.expiresAt, now), lte(accountSessions.lastUsedAt, ago(session.idleMs))),
      ));
  }

  // The session this token opened, if it has not ended, with its account and the database time.
  async findActive(tokenHash: string): Promise<ActiveSession | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({
        ...stored,
        accountId: accounts.id,
        email: accounts.email,
        name: accounts.name,
        photoKey: accounts.photoKey,
        now: atDbTime,
      })
      .from(accountSessions)
      .innerJoin(accounts, eq(accounts.id, accountSessions.accountId))
      .where(and(
        eq(accountSessions.tokenHash, tokenHash),
        gt(accountSessions.expiresAt, now),
        gt(accountSessions.lastUsedAt, ago(session.idleMs)),
      ));
    if (!row) return undefined;
    const { accountId, email, name, photoKey, ...rest } = row;
    return { ...rest, account: { accountId, email, name, photoKey } };
  }

  async touch(sessionId: string): Promise<Date | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(accountSessions)
      .set({ lastUsedAt: now })
      .where(eq(accountSessions.id, sessionId))
      .returning({ lastUsedAt: accountSessions.lastUsedAt });
    return row?.lastUsedAt;
  }

  async remove(sessionId: string) {
    await this.transactions.executor().delete(accountSessions).where(eq(accountSessions.id, sessionId));
  }
}
