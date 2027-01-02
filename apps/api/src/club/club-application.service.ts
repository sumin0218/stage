import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, type AccountSummary } from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { NotificationFacade } from '../notification/notification.facade.js';
import { SchoolFacade, type Campus } from '../school/school.facade.js';
import {
  ClubApplicationRepository,
  type ClubApplicationInput,
  type ClubApplicationRow,
} from './club-application.repository.js';
import { ClubRepository } from './club.repository.js';
import { decisionRefusal, reapplyRefusal, type ClubApplicationStatus } from './domain/club-application.js';

type ApplicationValues = Omit<ClubApplicationInput, 'accountId' | 'schoolName' | 'schoolEmail' | 'previousApplicationId'>;

export type ClubApplicationRequest = ApplicationValues & { schoolVerificationToken: string };

// What the applicant changes when filing a rejected application again. A missing value keeps the
// rejected application's; without a token the verified school email stays (정할 것 10).
export type ClubReapplyRequest = Partial<ApplicationValues> & { schoolVerificationToken?: string };

// An application with the campus it chose, if any (D56).
export interface ClubApplicationView extends ClubApplicationRow {
  campus: Campus | null;
}

export interface AdminClubApplication extends ClubApplicationView {
  applicant: AccountSummary;
  decidedBy: { accountId: string; name: string } | null;
}

// UC-30: an account applies, a STAGE admin approves or rejects. club owns the application because
// approving it makes the club (docs/architecture/contexts.md, 경계를 정한 곳 6). The school email
// check and the first president go through the auth facade; the result mail is an outbox event in
// the same transaction (R35, R44). The admin routes check the STAGE admin role before they get here.
// The chosen campus and the school email's fit with it go through the school facade (R61).
@Injectable()
export class ClubApplicationService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ClubApplicationRepository) private readonly applications: ClubApplicationRepository,
    @Inject(ClubRepository) private readonly clubs: ClubRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(NotificationFacade) private readonly notification: NotificationFacade,
    @Inject(SchoolFacade) private readonly schools: SchoolFacade,
  ) {}

  // Steps 1–2. The school token ends with the insert, so a failed insert leaves it usable (R5).
  // The row goes in before the club slug is read: an insert that met a pending row being approved
  // has waited for that approval, so the read below sees the club it made (R43).
  // R61: the verified email has to fit the chosen campus; the campus's name is kept as the school name.
  apply(accountId: string, request: ClubApplicationRequest): Promise<ClubApplicationView> {
    const { schoolVerificationToken, ...values } = request;
    return this.transactions.run(async () => {
      const schoolEmail = await this.auth.useSchoolVerification(schoolVerificationToken);
      const campus = await this.schools.campusForEmail(values.campusId, schoolEmail);
      const application = await this.file({ ...values, accountId, schoolName: campus.name, schoolEmail, previousApplicationId: null });
      return { ...application, campus };
    });
  }

  // The applicant fixes a rejected application and files it again (R54). The rejected one stays as
  // it was, with its reason. A rejected application no longer changes, so it needs no lock; a second
  // filing at once meets the pending one through R42.
  reapply(accountId: string, previousApplicationId: string, request: ClubReapplyRequest): Promise<ClubApplicationView> {
    const { schoolVerificationToken, ...changes } = request;
    return this.transactions.run(async () => {
      const previous = await this.applications.findOwn(previousApplicationId, accountId);
      if (!previous) throw new AppError('NOT_FOUND');
      const refusal = reapplyRefusal(previous.status);
      if (refusal) throw new AppError(refusal);
      const schoolEmail =
        schoolVerificationToken === undefined
          ? previous.schoolEmail
          : await this.auth.useSchoolVerification(schoolVerificationToken);
      const kept = <K extends keyof ApplicationValues>(key: K) =>
        changes[key] === undefined ? previous[key] : (changes[key] as ApplicationValues[K]);
      // An application filed before D51 has one of the two addresses, and one filed before D56 no
      // campus; filing it again needs them all.
      const homepageUrl = kept('homepageUrl');
      const instagramUrl = kept('instagramUrl');
      const campusId = kept('campusId');
      if (homepageUrl === null || instagramUrl === null || campusId === null) {
        const missing = Object.entries({ homepageUrl, instagramUrl, campusId }).filter(([, value]) => value === null);
        throw new AppError('VALIDATION_FAILED', {
          errors: missing.map(([field]) => ({
            field,
            message: field === 'campusId' ? '다시 신청하려면 학교 목록에서 캠퍼스를 골라 주세요.' : '다시 신청하려면 이 주소를 적어 주세요.',
          })),
        });
      }
      // R61 again: the email, the campus or the school's domains may have changed since.
      const campus = await this.schools.campusForEmail(campusId, schoolEmail);
      const application = await this.file({
        accountId,
        slug: kept('slug'),
        name: kept('name'),
        genre: kept('genre'),
        description: kept('description'),
        campusId,
        schoolName: campus.name,
        homepageUrl,
        instagramUrl,
        presidentPostLink: kept('presidentPostLink'),
        note: kept('note'),
        schoolEmail,
        previousApplicationId,
      });
      return { ...application, campus };
    });
  }

  // The insert of a new pending application, shared by the first filing and a filing again.
  private async file(values: ClubApplicationInput): Promise<ClubApplicationRow> {
    const application = await this.applications.insert(values);
    if (!application) {
      if (await this.applications.hasPending(values.accountId)) throw new AppError('APPLICATION_PENDING');
      throw new AppError('ALREADY_EXISTS', { field: 'slug' });
    }
    if (await this.clubs.slugTaken(values.slug)) throw new AppError('ALREADY_EXISTS', { field: 'slug' });
    return application;
  }

  mine(accountId: string): Promise<ClubApplicationView[]> {
    return this.transactions.run(async () => this.withCampuses(await this.applications.ofAccount(accountId)));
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
      const { slug, name, genre, description, homepageUrl, instagramUrl, campusId } = application;
      const club = await this.clubs.create({ slug, name, genre, description, homepageUrl, instagramUrl, campusId });
      if (!club) throw new AppError('ALREADY_EXISTS', { field: 'slug' });
      await this.auth.addFirstPresident(club.clubId, application.accountId);
      return this.applications.approve(applicationId, adminId, club.clubId);
    });
  }

  // Step 5. The applicant files again, from scratch or by fixing this one (reapply).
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

  private async withCampuses(applications: ClubApplicationRow[]): Promise<ClubApplicationView[]> {
    const ids = applications.flatMap((row) => (row.campusId ? [row.campusId] : []));
    const campuses = new Map((await this.schools.campuses(ids)).map((campus) => [campus.campusId, campus]));
    return applications.map((row) => ({ ...row, campus: (row.campusId && campuses.get(row.campusId)) || null }));
  }

  private async forAdmin(rows: ClubApplicationRow[]): Promise<AdminClubApplication[]> {
    const applications = await this.withCampuses(rows);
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
