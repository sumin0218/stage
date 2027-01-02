import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { NotificationFacade } from '../notification/notification.facade.js';
import { AccountRepository } from './account.repository.js';
import { phoneVerification, retryAfterSeconds } from './domain/limits.js';
import { PhoneSendThrottle } from './domain/phone-send-throttle.js';
import type { VerificationConfirmed, VerificationStarted } from './email-verification.service.js';
import { PhoneVerificationRepository } from './phone-verification.repository.js';
import {
  hashesEqual,
  newVerificationCode,
  newVerificationToken,
  slowHash,
  slowHashMatches,
  tokenHash,
  verificationIdOf,
} from './secrets.js';
import { VerificationRepository } from './verification.repository.js';

// The optional daily cap on texts (SMS_DAILY_LIMIT). Without daily the API does not count.
export const SMS_LIMITS = Symbol('SMS_LIMITS');
export interface SmsLimits {
  daily?: number;
}

type ConfirmOutcome =
  | { kind: 'confirmed'; result: VerificationConfirmed }
  | { kind: 'mismatch'; remainingAttempts: number }
  | { kind: 'missing' }
  | { kind: 'ended' };

const tokenField = { field: 'phoneVerificationToken' };

// Six-digit codes sent by text and the phone tokens they turn into (D49, R56, R64, R65,
// docs/adr/0018-phone-verification.md). Phones arrive normalized (domain/phone.ts).
@Injectable()
export class PhoneVerificationService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(PhoneVerificationRepository) private readonly verifications: PhoneVerificationRepository,
    @Inject(VerificationRepository) private readonly emailVerifications: VerificationRepository,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(NotificationFacade) private readonly notification: NotificationFacade,
    @Inject(PhoneSendThrottle) private readonly throttle: PhoneSendThrottle,
    @Inject(SMS_LIMITS) private readonly limits: SmsLimits,
  ) {}

  // UC-01 profile setup before the account exists: the sign-up's confirmed email token stands in for the
  // session, and the phone token is then good only for that email's account.
  async requestForSignUp(phone: string, emailToken: string, client: string): Promise<VerificationStarted> {
    this.takeClient(client);
    const verificationId = verificationIdOf(emailToken);
    if (!verificationId) throw new AppError('UNAUTHENTICATED');
    const code = newVerificationCode();
    const codeHash = await slowHash(code);
    return this.transactions.run(async () => {
      const confirmed = await this.emailVerifications.findConfirmed(verificationId, 'ACCOUNT');
      if (!confirmed || !hashesEqual(confirmed.tokenHash, tokenHash(emailToken))) throw new AppError('UNAUTHENTICATED');
      return this.start(confirmed.email, phone, code, codeHash);
    });
  }

  // UC-01 보완 and UC-31: a signed-in account asks for a code to a new number.
  async requestForAccount(account: { accountId: string; email: string }, phone: string, client: string): Promise<VerificationStarted> {
    this.takeClient(client);
    const code = newVerificationCode();
    const codeHash = await slowHash(code);
    return this.transactions.run(() => this.start(account.email, phone, code, codeHash, account.accountId));
  }

  // R56: five attempts within three minutes, and one success.
  async confirm(verificationId: string, code: string): Promise<VerificationConfirmed> {
    // The attempt has to stay counted when the code is wrong, so the outcome leaves run() as a value
    // and the error is thrown only after the transaction commits.
    const outcome = await this.transactions.run((): Promise<ConfirmOutcome> => this.check(verificationId, code));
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

  // R56: the phone token is used once, in the transaction that saves the number, and only for the
  // account of the email it was asked for. If that transaction rolls back, the token stays usable until
  // it expires. Returns the confirmed number. Throws VERIFICATION_EXPIRED naming phoneVerificationToken.
  async useToken(phoneToken: string, email: string): Promise<string> {
    if (!this.transactions.active) throw new Error('useToken() must be called inside run()');
    const verificationId = verificationIdOf(phoneToken);
    if (!verificationId) throw new AppError('VERIFICATION_EXPIRED', tokenField);
    const confirmed = await this.verifications.findConfirmed(verificationId);
    if (!confirmed || confirmed.email !== email || !hashesEqual(confirmed.tokenHash, tokenHash(phoneToken))) {
      throw new AppError('VERIFICATION_EXPIRED', tokenField);
    }
    if (!(await this.verifications.endConfirmed(verificationId))) throw new AppError('VERIFICATION_EXPIRED', tokenField);
    return confirmed.phone;
  }

  private takeClient(client: string) {
    const wait = this.throttle.take(client);
    if (wait > 0) throw new AppError('RATE_LIMITED', {}, { retryAfter: wait });
  }

  private async start(email: string, phone: string, code: string, codeHash: string, accountId?: string): Promise<VerificationStarted> {
    await this.verifications.lock('phone', phone);
    await this.verifications.lock('email', email);
    // R64: a number another account holds gets no text. The account's own number has nothing to change.
    const holder = await this.accounts.phoneHolder(phone);
    if (holder !== undefined && holder === accountId) {
      throw new AppError('VALIDATION_FAILED', { errors: [{ field: 'phone', message: '지금 쓰는 번호입니다.' }] });
    }
    if (holder !== undefined) throw new AppError('PHONE_ALREADY_REGISTERED');

    const { now, phoneTimes, emailTimes } = await this.verifications.recentSends(phone, email);
    const wait = Math.max(
      retryAfterSeconds(phoneTimes, now, phoneVerification.phoneWindows),
      retryAfterSeconds(emailTimes, now, phoneVerification.emailWindows),
    );
    if (wait > 0) throw new AppError('RATE_LIMITED', {}, { retryAfter: wait });
    if (this.limits.daily !== undefined && (await this.verifications.sentToday()) >= this.limits.daily) {
      throw new AppError('SMS_UNAVAILABLE');
    }

    // Sent now, inside a savepoint: SMS_UNAVAILABLE undoes the new row and the ended codes, so a text
    // that was not sent is not counted and the code before it still works, whatever the caller does
    // with the error (ADR 0018).
    const created = await this.transactions.savepoint(async () => {
      await this.verifications.expireOpen(phone);
      const row = await this.verifications.create(email, phone, codeHash);
      await this.notification.sendVerificationText(phone, code);
      return row;
    });
    const resendIn = Math.max(
      retryAfterSeconds([now, ...phoneTimes], now, phoneVerification.phoneWindows),
      retryAfterSeconds([now, ...emailTimes], now, phoneVerification.emailWindows),
    );
    return {
      verificationId: created.id,
      expiresAt: created.expiresAt,
      resendAvailableAt: new Date(now.getTime() + resendIn * 1000),
    };
  }

  private async check(verificationId: string, code: string): Promise<ConfirmOutcome> {
    const attempt = await this.verifications.claimAttempt(verificationId);
    if (!attempt) return (await this.verifications.exists(verificationId)) ? { kind: 'ended' } : { kind: 'missing' };
    if (!(await slowHashMatches(attempt.secretHash, code))) {
      return { kind: 'mismatch', remainingAttempts: phoneVerification.maxAttempts - attempt.attemptCount };
    }
    const verificationToken = newVerificationToken(verificationId);
    const expiresAt = await this.verifications.markVerified(verificationId, tokenHash(verificationToken));
    if (!expiresAt) return { kind: 'ended' };
    return { kind: 'confirmed', result: { verificationToken, expiresAt } };
  }
}
