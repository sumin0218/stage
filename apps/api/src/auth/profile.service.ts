import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { SchoolFacade } from '../school/school.facade.js';
import { AccountRepository, type ProfileChanges, type StoredAffiliation } from './account.repository.js';
import { needsProfileSetup } from './domain/profile.js';
import { PhoneVerificationService } from './phone-verification.service.js';
import { SchoolAffiliationService, type SchoolAffiliation } from './school-affiliation.service.js';

// AccountProfile in openapi.yaml. photoKey is turned into a signed address by the controller.
export interface AccountProfile {
  accountId: string;
  email: string;
  name: string;
  photoKey: string | null;
  phone: string | null;
  birthDate: string | null;
  school: SchoolAffiliation | null;
  needsProfileSetup: boolean;
}

// AccountProfileUpdateRequest: a key left out is kept; school null clears the affiliation.
export interface ProfileUpdate {
  name?: string;
  birthDate?: string;
  phoneVerificationToken?: string;
  school?: StoredAffiliation | null;
}

// The account profile only the account itself reads and changes (UC-01 보완, UC-31, R51, D49).
@Injectable()
export class ProfileService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(PhoneVerificationService) private readonly phones: PhoneVerificationService,
    @Inject(SchoolFacade) private readonly schools: SchoolFacade,
    @Inject(SchoolAffiliationService) private readonly affiliations: SchoolAffiliationService,
  ) {}

  get(accountId: string): Promise<AccountProfile> {
    return this.transactions.run(() => this.read(accountId));
  }

  // The phone changes only with a new phone token of the account's email (R56), and neither the phone
  // nor the birth date can be cleared (D49). The token ends in this transaction.
  update(account: { accountId: string; email: string }, update: ProfileUpdate): Promise<AccountProfile> {
    return this.transactions.run(async () => {
      const changes: ProfileChanges = {};
      if (update.name !== undefined) changes.name = update.name;
      if (update.birthDate !== undefined) changes.birthDate = update.birthDate;
      if (update.phoneVerificationToken !== undefined) {
        changes.phone = await this.phones.useToken(update.phoneVerificationToken, account.email);
      }
      if (update.school !== undefined) {
        if (update.school !== null) await this.schools.affiliationCampus(update.school.campusId, update.school.department);
        changes.school = update.school;
      }
      await this.accounts.updateProfile(account.accountId, changes);
      return this.read(account.accountId);
    });
  }

  private async read(accountId: string): Promise<AccountProfile> {
    const profile = await this.accounts.profile(accountId);
    if (!profile) throw new AppError('UNAUTHENTICATED');
    const [named] = await this.affiliations.named([profile]);
    return { ...named!, needsProfileSetup: needsProfileSetup(profile) };
  }
}
