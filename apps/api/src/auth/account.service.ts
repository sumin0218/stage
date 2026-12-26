import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { AccountRepository } from './account.repository.js';
import { hashesEqual, slowHash, tokenHash, verificationIdOf } from './secrets.js';
import { SessionService, type OpenedSession } from './session.service.js';
import { VerificationRepository } from './verification.repository.js';

// UC-01: an account is made from a confirmed account verification and signs in at once.
@Injectable()
export class AccountService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(VerificationRepository) private readonly verifications: VerificationRepository,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async create(verificationToken: string, name: string, password: string): Promise<OpenedSession> {
    const verificationId = verificationIdOf(verificationToken);
    if (!verificationId) throw new AppError('UNAUTHENTICATED');
    // Hashed before the transaction opens, so no connection waits on argon2.
    const passwordHash = await slowHash(password);
    return this.transactions.run(async () => {
      // An ATTENDEE token cannot make an account (docs/architecture/api.md, 이메일 인증).
      const confirmed = await this.verifications.findConfirmed(verificationId, 'ACCOUNT');
      if (!confirmed || !hashesEqual(confirmed.tokenHash, tokenHash(verificationToken))) {
        throw new AppError('UNAUTHENTICATED');
      }
      // R1: accounts_email_key makes one account per email even when two sign-ups race.
      const account = await this.accounts.create(confirmed.email, name, passwordHash);
      if (!account) throw new AppError('EMAIL_ALREADY_REGISTERED');
      return this.sessions.open(account);
    });
  }
}
