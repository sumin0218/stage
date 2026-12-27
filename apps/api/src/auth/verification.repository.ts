import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { databaseNow } from '../database/clock.js';
import { TransactionService } from '../database/transaction.service.js';
import { emailVerifications, verificationPurpose } from './auth.schema.js';
import { verification } from './domain/limits.js';

export type VerificationPurpose = (typeof verificationPurpose.enumValues)[number];

const now = sql`statement_timestamp()`;
const after = (ms: number) => sql`statement_timestamp() + make_interval(secs => ${ms / 1000})`;

export interface ClaimedAttempt {
  email: string;
  secretHash: string;
  attemptCount: number;
}

@Injectable()
export class VerificationRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  // Requests for one purpose and email wait for each other until the transaction ends, so two at
  // once cannot both pass the request limit.
  async lockEmail(purpose: VerificationPurpose, email: string) {
    await this.transactions
      .executor()
      .execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`email_verifications:${purpose}:${email}`}, 0))`);
  }

  // The database time and when this purpose and email last asked for codes, newest first.
  async recentRequests(purpose: VerificationPurpose, email: string): Promise<{ now: Date; times: Date[] }> {
    const limit = Math.max(...verification.windows.map((window) => window.limit));
    const longest = Math.max(...verification.windows.map((window) => window.windowMs));
    const executor = this.transactions.executor();
    const rows = await executor
      .select({ createdAt: emailVerifications.createdAt })
      .from(emailVerifications)
      .where(and(
        eq(emailVerifications.purpose, purpose),
        eq(emailVerifications.email, email),
        gt(emailVerifications.createdAt, sql`statement_timestamp() - make_interval(secs => ${longest / 1000})`),
      ))
      .orderBy(desc(emailVerifications.createdAt))
      .limit(limit);
    return { now: await databaseNow(executor), times: rows.map((row) => row.createdAt) };
  }

  // A new code ends every code of this purpose and email that was not confirmed yet.
  async expireOpen(purpose: VerificationPurpose, email: string) {
    await this.transactions
      .executor()
      .update(emailVerifications)
      .set({ expiresAt: now })
      .where(and(
        eq(emailVerifications.purpose, purpose),
        eq(emailVerifications.email, email),
        isNull(emailVerifications.verifiedAt),
        gt(emailVerifications.expiresAt, now),
      ));
  }

  async create(purpose: VerificationPurpose, email: string, codeHash: string) {
    const [row] = await this.transactions
      .executor()
      .insert(emailVerifications)
      .values({ purpose, email, secretHash: codeHash, expiresAt: after(verification.codeLifetimeMs) })
      .returning({
        id: emailVerifications.id,
        createdAt: emailVerifications.createdAt,
        expiresAt: emailVerifications.expiresAt,
      });
    return row;
  }

  // Takes one attempt before the code is compared (R5). The UPDATE holds the row until the
  // transaction ends, so guesses sent at once are counted one after another and never pass five.
  // Returns nothing if the code was confirmed, has expired or has no attempts left.
  async claimAttempt(id: string, purpose: VerificationPurpose): Promise<ClaimedAttempt | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(emailVerifications)
      .set({ attemptCount: sql`${emailVerifications.attemptCount} + 1` })
      .where(and(
        eq(emailVerifications.id, id),
        eq(emailVerifications.purpose, purpose),
        isNull(emailVerifications.verifiedAt),
        gt(emailVerifications.expiresAt, now),
        lt(emailVerifications.attemptCount, verification.maxAttempts),
      ))
      .returning({
        email: emailVerifications.email,
        secretHash: emailVerifications.secretHash,
        attemptCount: emailVerifications.attemptCount,
      });
    return row;
  }

  async exists(id: string, purpose: VerificationPurpose): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .select({ id: emailVerifications.id })
      .from(emailVerifications)
      .where(and(eq(emailVerifications.id, id), eq(emailVerifications.purpose, purpose)));
    return rows.length > 0;
  }

  // The code hash becomes the token hash and the row lives 30 more minutes (R5: one success only).
  async markVerified(id: string, tokenHash: string): Promise<Date | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(emailVerifications)
      .set({ verifiedAt: now, secretHash: tokenHash, expiresAt: after(verification.tokenLifetimeMs) })
      .where(and(
        eq(emailVerifications.id, id),
        isNull(emailVerifications.verifiedAt),
        gt(emailVerifications.expiresAt, now),
      ))
      .returning({ expiresAt: emailVerifications.expiresAt });
    return row?.expiresAt;
  }

  // Ends a confirmed token so it is used once (R5, UC-30). The UPDATE holds the row until the
  // transaction ends, so a second use of the same token waits and then finds it ended. Returns the
  // verified email, or nothing if the token had already ended.
  async endConfirmed(id: string, purpose: VerificationPurpose): Promise<string | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(emailVerifications)
      .set({ expiresAt: now })
      .where(and(
        eq(emailVerifications.id, id),
        eq(emailVerifications.purpose, purpose),
        isNotNull(emailVerifications.verifiedAt),
        gt(emailVerifications.expiresAt, now),
      ))
      .returning({ email: emailVerifications.email });
    return row?.email;
  }

  // A confirmed verification whose token is still valid.
  async findConfirmed(id: string, purpose: VerificationPurpose) {
    const [row] = await this.transactions
      .executor()
      .select({ email: emailVerifications.email, tokenHash: emailVerifications.secretHash })
      .from(emailVerifications)
      .where(and(
        eq(emailVerifications.id, id),
        eq(emailVerifications.purpose, purpose),
        isNotNull(emailVerifications.verifiedAt),
        gt(emailVerifications.expiresAt, now),
      ));
    return row;
  }
}
