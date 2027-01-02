import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, gte, isNotNull, isNull, lt, sql, type AnyColumn } from 'drizzle-orm';
import { databaseNow } from '../database/clock.js';
import { TransactionService } from '../database/transaction.service.js';
import { phoneVerifications } from './auth.schema.js';
import { phoneVerification, type Window } from './domain/limits.js';

const now = sql`statement_timestamp()`;
const after = (ms: number) => sql`statement_timestamp() + make_interval(secs => ${ms / 1000})`;

export interface ClaimedPhoneAttempt {
  secretHash: string;
  attemptCount: number;
}

export interface ConfirmedPhone {
  email: string;
  phone: string;
  tokenHash: string;
}

// Text message codes (D49, R56, R65). Same shape as VerificationRepository for email codes.
@Injectable()
export class PhoneVerificationRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  // Requests for one number, and for one email, wait for each other until the transaction ends, so
  // two at once cannot both pass a send limit. Callers take the phone lock before the email lock
  // (docs/domain/aggregates.md, 잠금 순서).
  async lock(kind: 'phone' | 'email', value: string) {
    await this.transactions
      .executor()
      .execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`phone_verifications:${kind}:${value}`}, 0))`);
  }

  // The database time and when this number and this email last asked for texts, newest first.
  async recentSends(phone: string, email: string): Promise<{ now: Date; phoneTimes: Date[]; emailTimes: Date[] }> {
    const executor = this.transactions.executor();
    const [phoneTimes, emailTimes] = [
      await this.sendTimes(phoneVerifications.phone, phone, phoneVerification.phoneWindows),
      await this.sendTimes(phoneVerifications.email, email, phoneVerification.emailWindows),
    ];
    return { now: await databaseNow(executor), phoneTimes, emailTimes };
  }

  // Texts asked for since 09:00 in Korea (00:00 UTC), when SOLAPI's daily limit refills. Rows of
  // requests that rolled back are not here, so a text that was not sent is not counted. Two requests
  // at once for different numbers may both pass the last place; SOLAPI then refuses one and it is
  // answered as SMS_UNAVAILABLE like any other refusal (docs/adr/0018-phone-verification.md).
  async sentToday(): Promise<number> {
    const [row] = await this.transactions
      .executor()
      .select({ count: sql<number>`count(*)::int` })
      .from(phoneVerifications)
      .where(gte(phoneVerifications.createdAt, sql`date_trunc('day', statement_timestamp(), 'UTC')`));
    return row.count;
  }

  // A new code ends every code to this number that was not confirmed yet.
  async expireOpen(phone: string) {
    await this.transactions
      .executor()
      .update(phoneVerifications)
      .set({ expiresAt: now })
      .where(and(
        eq(phoneVerifications.phone, phone),
        isNull(phoneVerifications.verifiedAt),
        gt(phoneVerifications.expiresAt, now),
      ));
  }

  async create(email: string, phone: string, codeHash: string) {
    const [row] = await this.transactions
      .executor()
      .insert(phoneVerifications)
      .values({ email, phone, secretHash: codeHash, expiresAt: after(phoneVerification.codeLifetimeMs) })
      .returning({ id: phoneVerifications.id, expiresAt: phoneVerifications.expiresAt });
    return row;
  }

  // Takes one attempt before the code is compared (R56). The UPDATE holds the row until the transaction
  // ends, so guesses sent at once are counted one after another and never pass five. Returns nothing if
  // the code was confirmed, has expired or has no attempts left.
  async claimAttempt(id: string): Promise<ClaimedPhoneAttempt | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(phoneVerifications)
      .set({ attemptCount: sql`${phoneVerifications.attemptCount} + 1` })
      .where(and(
        eq(phoneVerifications.id, id),
        isNull(phoneVerifications.verifiedAt),
        gt(phoneVerifications.expiresAt, now),
        lt(phoneVerifications.attemptCount, phoneVerification.maxAttempts),
      ))
      .returning({ secretHash: phoneVerifications.secretHash, attemptCount: phoneVerifications.attemptCount });
    return row;
  }

  async exists(id: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .select({ id: phoneVerifications.id })
      .from(phoneVerifications)
      .where(eq(phoneVerifications.id, id));
    return rows.length > 0;
  }

  // The code hash becomes the token hash and the row lives 30 more minutes (R56: one success only).
  async markVerified(id: string, tokenHash: string): Promise<Date | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(phoneVerifications)
      .set({ verifiedAt: now, secretHash: tokenHash, expiresAt: after(phoneVerification.tokenLifetimeMs) })
      .where(and(
        eq(phoneVerifications.id, id),
        isNull(phoneVerifications.verifiedAt),
        gt(phoneVerifications.expiresAt, now),
      ))
      .returning({ expiresAt: phoneVerifications.expiresAt });
    return row?.expiresAt;
  }

  // A confirmed verification whose token is still valid.
  async findConfirmed(id: string): Promise<ConfirmedPhone | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ email: phoneVerifications.email, phone: phoneVerifications.phone, tokenHash: phoneVerifications.secretHash })
      .from(phoneVerifications)
      .where(and(
        eq(phoneVerifications.id, id),
        isNotNull(phoneVerifications.verifiedAt),
        gt(phoneVerifications.expiresAt, now),
      ));
    return row;
  }

  // Ends a confirmed token so it is used once (R56). The UPDATE holds the row until the transaction
  // ends, so a second use of the same token waits and then finds it ended. Returns false if the token
  // had already ended.
  async endConfirmed(id: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .update(phoneVerifications)
      .set({ expiresAt: now })
      .where(and(
        eq(phoneVerifications.id, id),
        isNotNull(phoneVerifications.verifiedAt),
        gt(phoneVerifications.expiresAt, now),
      ))
      .returning({ id: phoneVerifications.id });
    return rows.length > 0;
  }

  private async sendTimes(column: AnyColumn, value: string, windows: readonly Window[]): Promise<Date[]> {
    const limit = Math.max(...windows.map((window) => window.limit));
    const longest = Math.max(...windows.map((window) => window.windowMs));
    const rows = await this.transactions
      .executor()
      .select({ createdAt: phoneVerifications.createdAt })
      .from(phoneVerifications)
      .where(and(eq(column, value), gt(phoneVerifications.createdAt, sql`statement_timestamp() - make_interval(secs => ${longest / 1000})`)))
      .orderBy(desc(phoneVerifications.createdAt))
      .limit(limit);
    return rows.map((row) => row.createdAt);
  }
}
