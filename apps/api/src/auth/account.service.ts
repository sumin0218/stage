import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { SchoolFacade } from '../school/school.facade.js';
import { prepareImage } from '../storage/image.js';
import { ImageUploads } from '../storage/image-uploads.js';
import { AccountRepository, type StoredAffiliation } from './account.repository.js';
import { PhoneVerificationService } from './phone-verification.service.js';
import { hashesEqual, slowHash, tokenHash, verificationIdOf } from './secrets.js';
import { SessionService, type OpenedSession } from './session.service.js';
import { VerificationRepository } from './verification.repository.js';

// What sign-up sends after the email is confirmed (AccountCreateRequest). The birth date is checked at the
// edge (domain/profile.ts). Without a phone token the account needs profile setup (ADR 0018).
export interface AccountCreation {
  verificationToken: string;
  name: string;
  password: string;
  birthDate: string;
  phoneVerificationToken?: string;
  school?: StoredAffiliation;
}

// UC-01: an account is made from a confirmed account verification and signs in at once.
@Injectable()
export class AccountService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(VerificationRepository) private readonly verifications: VerificationRepository,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(ImageUploads) private readonly uploads: ImageUploads,
    @Inject(PhoneVerificationService) private readonly phones: PhoneVerificationService,
    @Inject(SchoolFacade) private readonly schools: SchoolFacade,
  ) {}

  async create(input: AccountCreation): Promise<OpenedSession> {
    const { verificationToken, name, password, birthDate, phoneVerificationToken, school } = input;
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
      // R56: the phone token asked for with this sign-up's email, ended in this transaction.
      const phone = phoneVerificationToken === undefined ? undefined : await this.phones.useToken(phoneVerificationToken, confirmed.email);
      if (school) await this.schools.affiliationCampus(school.campusId, school.department);
      // R1: accounts_email_key makes one account per email even when two sign-ups race. R64:
      // accounts_phone_key does the same for the number.
      const account = await this.accounts.create(confirmed.email, passwordHash, { name, birthDate, phone, school });
      if (!account) throw new AppError('EMAIL_ALREADY_REGISTERED');
      return this.sessions.open(account);
    });
  }

  // UC-31: the account's own photo, which members of its clubs see in the studio (D15). Returns the key
  // now in place (R46, docs/architecture/api.md 이미지).
  async setPhoto(accountId: string, upload: Buffer): Promise<string> {
    const image = await prepareImage(upload, 'photo');
    return this.uploads.store(`accounts/${accountId}/photo`, image, async (photoKey) => {
      const current = await this.accounts.lockPhoto(accountId);
      if (!current) throw new AppError('UNAUTHENTICATED');
      await this.accounts.setPhoto(accountId, photoKey);
      return { result: photoKey, replacedKey: current.photoKey };
    });
  }

  // Without a photo there is nothing to remove.
  removePhoto(accountId: string): Promise<void> {
    return this.transactions.run(async () => {
      const current = await this.accounts.lockPhoto(accountId);
      if (!current?.photoKey) return;
      await this.accounts.setPhoto(accountId, null);
      this.uploads.discardAfterCommit(current.photoKey);
    });
  }
}
