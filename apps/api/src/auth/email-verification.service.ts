import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { NotificationFacade } from '../notification/notification.facade.js';
import { SchoolFacade } from '../school/school.facade.js';
import { AccountRepository } from './account.repository.js';
import { retryAfterSeconds, verification } from './domain/limits.js';
import {
  hashesEqual,
  newVerificationCode,
  newVerificationToken,
  slowHash,
  slowHashMatches,
  tokenHash,
  verificationIdOf,
} from './secrets.js';
import { VerificationRepository, type VerificationPurpose } from './verification.repository.js';

export interface VerificationStarted {
  verificationId: string;
  expiresAt: Date;
  resendAvailableAt: Date;
}

export interface VerificationConfirmed {
  verificationToken: string;
  expiresAt: Date;
}

type ConfirmOutcome =
  | { kind: 'confirmed'; result: VerificationConfirmed }
  | { kind: 'mismatch'; remainingAttempts: number }
  | { kind: 'missing' }
  | { kind: 'ended' };

// Six-digit codes sent by mail and the verification tokens they turn into
// (docs/architecture/api.md, 이메일 인증). Emails arrive already trimmed and lowercased.
@Injectable()
export class EmailVerificationService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(VerificationRepository) private readonly verifications: VerificationRepository,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(NotificationFacade) private readonly notification: NotificationFacade,
    @Inject(SchoolFacade) private readonly schools: SchoolFacade,
  ) {}

  // UC-01 step 1. An email that already has an account is sent to login instead.
  async requestForAccount(email: string): Promise<VerificationStarted> {
    const code = newVerificationCode();
    const codeHash = await slowHash(code);
    return this.transactions.run(async () => {
      if (await this.accounts.exists(email)) throw new AppError('EMAIL_ALREADY_REGISTERED');
      return this.start('ACCOUNT', email, code, codeHash);
    });
  }

  // UC-30 step 2: a signed-in applicant proves a school email. Any account may ask; the email need not
  // be its account email. Only a listed school's mail domain, or one under it, gets a code (R61, D56).
  // The school lookup joins the request's one transaction, like the account check above.
  async requestForSchool(email: string): Promise<VerificationStarted> {
    const code = newVerificationCode();
    const codeHash = await slowHash(code);
    return this.transactions.run(async () => {
      if (!(await this.schools.isListedSchoolEmail(email))) throw new AppError('NOT_SCHOOL_EMAIL');
      return this.start('SCHOOL', email, code, codeHash);
    });
  }

  // UC-30: the school token is used once, in the transaction that files the application (R5). If that
  // transaction rolls back, the token stays usable until it expires. An unknown, ended or malformed
  // token is VERIFICATION_EXPIRED, not 401: the session is still good.
  async useSchoolToken(verificationToken: string): Promise<string> {
    if (!this.transactions.active) throw new Error('useSchoolToken() must be called inside run()');
    const verificationId = verificationIdOf(verificationToken);
    if (!verificationId) throw new AppError('VERIFICATION_EXPIRED');
    const confirmed = await this.verifications.findConfirmed(verificationId, 'SCHOOL');
    if (!confirmed || !hashesEqual(confirmed.tokenHash, tokenHash(verificationToken))) {
      throw new AppError('VERIFICATION_EXPIRED');
    }
    const email = await this.verifications.endConfirmed(verificationId, 'SCHOOL');
    if (!email) throw new AppError('VERIFICATION_EXPIRED');
    return email;
  }

  // R5: five attempts within ten minutes, and one success.
  async confirm(purpose: VerificationPurpose, verificationId: string, code: string): Promise<VerificationConfirmed> {
    // The attempt has to stay counted when the code is wrong, so the outcome leaves run() as a
    // value and the error is thrown only after the transaction commits.
    const outcome = await this.transactions.run((): Promise<ConfirmOutcome> => this.check(purpose, verificationId, code));
    switch (outcome.kind) {
      case 'confirmed':
        return outcome.result;
      case 'mismatch':
        throw new AppError('VERIFICATION_CODE_MISMATCH', { remainingAttempts: outcome.remainingAttempts });
      case 'missing':
        throw new AppError('NOT_FOUND');
      case 'ended':
        throw new AppError('VERIFICATION_EXPIRED');
    }
  }

  private async start(purpose: VerificationPurpose, email: string, code: string, codeHash: string) {
    await this.verifications.lockEmail(purpose, email);
    const { now, times } = await this.verifications.recentRequests(purpose, email);
    const wait = retryAfterSeconds(times, now, verification.windows);
    if (wait > 0) throw new AppError('RATE_LIMITED', {}, { retryAfter: wait });

    await this.verifications.expireOpen(purpose, email);
    const created = await this.verifications.create(purpose, email, codeHash);
    // R35: the mail event commits or rolls back with this row.
    await this.notification.requestEmailVerificationMail({
      to: email,
      verificationCode: code,
      purpose,
      expiresAt: created.expiresAt,
    });
    const resendIn = retryAfterSeconds([now, ...times], now, verification.windows);
    return {
      verificationId: created.id,
      expiresAt: created.expiresAt,
      resendAvailableAt: new Date(now.getTime() + resendIn * 1000),
    };
  }

  private async check(purpose: VerificationPurpose, verificationId: string, code: string): Promise<ConfirmOutcome> {
    const attempt = await this.verifications.claimAttempt(verificationId, purpose);
    if (!attempt) {
      return (await this.verifications.exists(verificationId, purpose)) ? { kind: 'ended' } : { kind: 'missing' };
    }
    if (!(await slowHashMatches(attempt.secretHash, code))) {
      return { kind: 'mismatch', remainingAttempts: verification.maxAttempts - attempt.attemptCount };
    }
    const verificationToken = newVerificationToken(verificationId);
    const expiresAt = await this.verifications.markVerified(verificationId, tokenHash(verificationToken));
    if (!expiresAt) return { kind: 'ended' };
    return { kind: 'confirmed', result: { verificationToken, expiresAt } };
  }
}
