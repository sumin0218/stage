import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, type AccountSummary } from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { NotificationFacade } from '../notification/notification.facade.js';
import {
  ClubApplicationRepository,
  type ClubApplicationInput,
  type ClubApplicationRow,
} from './club-application.repository.js';
import { ClubRepository } from './club.repository.js';
import { decisionRefusal, type ClubApplicationStatus } from './domain/club-application.js';

export type ClubApplicationRequest = Omit<ClubApplicationInput, 'accountId' | 'schoolEmail'> & {
  schoolVerificationToken: string;
};

export interface AdminClubApplication extends ClubApplicationRow {
  applicant: AccountSummary;
  decidedBy: { accountId: string; name: string } | null;
}

// UC-30: an account applies, a STAGE admin approves or rejects. club owns the application because
// approving it makes the club (docs/architecture/contexts.md, 경계를 정한 곳 6). The school email
// check and the first president go through the auth facade; the result mail is an outbox event in
// the same transaction (R35, R44). The admin routes check the STAGE admin role before they get here.
@Injectable()
export class ClubApplicationService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ClubApplicationRepository) private readonly applications: ClubApplicationRepository,
    @Inject(ClubRepository) private readonly clubs: ClubRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(NotificationFacade) private readonly notification: NotificationFacade,
  ) {}

  // Steps 1–2. The school token ends with the insert, so a failed insert leaves it usable (R5).
  // The row goes in before the club slug is read: an insert that met a pending row being approved
  // has waited for that approval, so the read below sees the club it made (R43).
  apply(accountId: string, request: ClubApplicationRequest): Promise<ClubApplicationRow> {
    const { schoolVerificationToken, ...values } = request;
    return this.transactions.run(async () => {
      const schoolEmail = await this.auth.useSchoolVerification(schoolVerificationToken);
      const application = await this.applications.insert({ ...values, accountId, schoolEmail });
      if (!application) {
        if (await this.applications.hasPending(accountId)) throw new AppError('APPLICATION_PENDING');
        throw new AppError('ALREADY_EXISTS', { field: 'slug' });
      }
      if (await this.clubs.slugTaken(values.slug)) throw new AppError('ALREADY_EXISTS', { field: 'slug' });
      return application;
    });
  }

  mine(accountId: string): Promise<ClubApplicationRow[]> {
    return this.transactions.run(() => this.applications.ofAccount(accountId));
  }

  list(status: ClubApplicationStatus): Promise<AdminClubApplication[]> {
    return this.transactions.run(async () => this.forAdmin(await this.applications.withStatus(status)));
  }

  get(applicationId: string): Promise<AdminClubApplication> {
    return this.transactions.run(async () => {
      const application = await this.applications.find(applicationId);
      if (!application) throw new AppError('NOT_FOUND');
      const [view] = await this.forAdmin([application]);
      return view!;
    });
  }

  // Step 4 and R44: the club, its president, the decision and the mail commit together. If the slug
  // was taken meanwhile, nothing changes and the application stays pending for the admin to reject.
  approve(adminId: string, applicationId: string): Promise<AdminClubApplication> {
    return this.decide(applicationId, async (application) => {
      const { slug, name, description } = application;
      const club = await this.clubs.create({ slug, name, description });
      if (!club) throw new AppError('ALREADY_EXISTS', { field: 'slug' });
      await this.auth.addFirstPresident(club.clubId, application.accountId);
      return this.applications.approve(applicationId, adminId, club.clubId);
    });
  }

  // Step 5. The applicant files a new application to try again.
  reject(adminId: string, applicationId: string, reason: string): Promise<AdminClubApplication> {
    return this.decide(applicationId, () => this.applications.reject(applicationId, adminId, reason));
  }

  private decide(
    applicationId: string,
    write: (application: ClubApplicationRow) => Promise<ClubApplicationRow | undefined>,
  ): Promise<AdminClubApplication> {
    return this.transactions.run(async () => {
      const locked = await this.applications.lockForDecision(applicationId);
      if (!locked) throw new AppError('NOT_FOUND');
      const refusal = decisionRefusal(locked.status);
      if (refusal) throw new AppError(refusal);
      const decided = await write(locked);
      // The row lock keeps the status as read above, so this only guards against a broken lock.
      if (!decided) throw new AppError('APPLICATION_DECIDED');
      const [view] = await this.forAdmin([decided]);
      await this.notification.requestClubApplicationDecidedMail(
        decided.status === 'APPROVED'
          ? { to: view!.applicant.email, clubName: decided.name, status: 'APPROVED' }
          : { to: view!.applicant.email, clubName: decided.name, status: 'REJECTED', rejectReason: decided.rejectReason! },
      );
      return view!;
    });
  }

  private async forAdmin(applications: ClubApplicationRow[]): Promise<AdminClubApplication[]> {
    const ids = new Set(applications.flatMap((row) => [row.accountId, ...(row.decidedByAccountId ? [row.decidedByAccountId] : [])]));
    const accounts = new Map((await this.auth.accountsOf([...ids])).map((account) => [account.accountId, account]));
    return applications.map((row) => {
      const applicant = accounts.get(row.accountId);
      if (!applicant) throw new Error('an application points at a missing account');
      const decider = row.decidedByAccountId ? accounts.get(row.decidedByAccountId) : undefined;
      return { ...row, applicant, decidedBy: decider ? { accountId: decider.accountId, name: decider.name } : null };
    });
  }
}
