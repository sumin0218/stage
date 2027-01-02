import { Inject, Injectable } from '@nestjs/common';
import {
  AuthFacade,
  type ClubLeadership,
  type ClubMember,
  type ClubRole,
  type JoinLink,
  type MemberList,
  type MemberQuery,
} from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { SchoolFacade, type Campus } from '../school/school.facade.js';
import { ClubApplicationRepository } from './club-application.repository.js';
import { ClubRepository, type ClubRow } from './club.repository.js';
import { compareClubs } from './domain/club-application.js';

// AdminClub in openapi.yaml. The application's school name and mail domain help a STAGE admin link a
// club made before the school list (UC-41, S184); the whole school email stays out.
export type AdminClub = ClubRow &
  Omit<ClubLeadership, 'clubId'> & {
    campus: Campus | null;
    applicationSchoolName: string | null;
    applicationEmailDomain: string | null;
  };

// UC-02: clubs and their members. club takes the requests and opens the transaction; members and
// club roles belong to auth, so those steps go through the auth facade
// (docs/architecture/contexts.md, 유스케이스 배정). Clubs are made only by approving an application
// (ClubApplicationService, D13).
//
// Checks run in this order: the club exists (404), then the account's role in it (403), then the rule.
@Injectable()
export class ClubService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ClubRepository) private readonly clubs: ClubRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ClubApplicationRepository) private readonly applications: ClubApplicationRepository,
    @Inject(SchoolFacade) private readonly schools: SchoolFacade,
  ) {}

  // GET /admin/clubs: every club with its member count, president and campus, by name. Members and
  // shows stay out: a STAGE admin holds no right inside a club (D14).
  listForAdmin(): Promise<AdminClub[]> {
    return this.transactions.run(async () => (await this.forAdmin(await this.clubs.all())).sort(compareClubs));
  }

  getForAdmin(clubId: string): Promise<AdminClub> {
    return this.transactions.run(async () => {
      const [club] = await this.forAdmin([await this.existing(clubId)]);
      return club!;
    });
  }

  // UC-41: a STAGE admin links a club to a campus, or moves it to another (D56). Campuses are never
  // deleted, so the one read here stays.
  linkCampus(clubId: string, campusId: string): Promise<AdminClub> {
    return this.transactions.run(async () => {
      await this.existing(clubId);
      if ((await this.schools.campuses([campusId])).length === 0) {
        throw new AppError('REFERENCE_NOT_FOUND', { field: 'campusId' });
      }
      const [club] = await this.forAdmin([(await this.clubs.setCampus(clubId, campusId))!]);
      return club!;
    });
  }

  private async forAdmin(clubs: ClubRow[]): Promise<AdminClub[]> {
    const clubIds = clubs.map((club) => club.clubId);
    const leadership = new Map((await this.auth.leadershipOf(clubIds)).map((row) => [row.clubId, row]));
    const campuses = new Map(
      (await this.schools.campuses(clubs.flatMap((club) => (club.campusId ? [club.campusId] : [])))).map((campus) => [campus.campusId, campus]),
    );
    const applications = new Map((await this.applications.approvedOfClubs(clubIds)).map((row) => [row.clubId, row]));
    return clubs.map((club) => {
      const application = applications.get(club.clubId);
      return {
        ...club,
        memberCount: leadership.get(club.clubId)?.memberCount ?? 0,
        president: leadership.get(club.clubId)?.president ?? null,
        campus: (club.campusId && campuses.get(club.campusId)) || null,
        applicationSchoolName: application?.schoolName ?? null,
        applicationEmailDomain: application ? application.schoolEmail.slice(application.schoolEmail.lastIndexOf('@') + 1) : null,
      };
    });
  }

  get(clubId: string, accountId: string): Promise<ClubRow> {
    return this.transactions.run(async () => (await this.asMember(clubId, accountId)).club);
  }

  // Any member reads the list. viewerRole tells the controller whether to show emails, which only
  // officers see (ADR 0007).
  // Members of the club read its members; another club's member gets FORBIDDEN (R51).
  members(clubId: string, accountId: string, query: MemberQuery = {}): Promise<{ viewerRole: ClubRole; list: MemberList }> {
    return this.transactions.run(async () => {
      const { role } = await this.asMember(clubId, accountId);
      return { viewerRole: role, list: await this.auth.clubMembersOf(clubId, accountId, query) };
    });
  }

  addMember(clubId: string, actorId: string, email: string): Promise<ClubMember> {
    return this.inClub(clubId, () => this.auth.addMember(clubId, actorId, email));
  }

  setMemberRole(clubId: string, actorId: string, accountId: string, role: 'OFFICER' | 'MEMBER'): Promise<ClubMember> {
    return this.inClub(clubId, () => this.auth.setMemberRole(clubId, actorId, accountId, role));
  }

  handOver(clubId: string, actorId: string, accountId: string): Promise<ClubMember> {
    return this.inClub(clubId, () => this.auth.handOver(clubId, actorId, accountId));
  }

  expelMember(clubId: string, actorId: string, accountId: string): Promise<void> {
    return this.inClub(clubId, () => this.auth.expelMember(clubId, actorId, accountId));
  }

  // D43: any member leaves on its own (UC-02 step 6).
  leave(clubId: string, accountId: string): Promise<void> {
    return this.inClub(clubId, () => this.auth.leaveClub(clubId, accountId));
  }

  // UC-29 for officers: the live join link, a new one in its place, or none.
  liveJoinLink(clubId: string, actorId: string): Promise<JoinLink> {
    return this.inClub(clubId, () => this.auth.liveJoinLink(clubId, actorId));
  }

  createJoinLink(clubId: string, actorId: string): Promise<JoinLink & { token: string }> {
    return this.inClub(clubId, () => this.auth.createJoinLink(clubId, actorId));
  }

  disableJoinLink(clubId: string, actorId: string): Promise<void> {
    return this.inClub(clubId, () => this.auth.disableJoinLink(clubId, actorId));
  }

  // UC-29 for the account that opened a link: the club it opens, and the account's role there if it
  // is a member already.
  previewJoinLink(token: string, accountId: string): Promise<{ club: ClubRow; role: ClubRole | undefined }> {
    return this.transactions.run(async () => {
      const { clubId, role } = await this.auth.previewJoinLink(token, accountId);
      return { club: await this.existing(clubId), role };
    });
  }

  joinWithLink(token: string, accountId: string): Promise<{ club: ClubRow; role: ClubRole; joined: boolean }> {
    return this.transactions.run(async () => {
      const { clubId, role, joined } = await this.auth.joinWithLink(token, accountId);
      return { club: await this.existing(clubId), role, joined };
    });
  }

  private inClub<T>(clubId: string, change: () => Promise<T>): Promise<T> {
    return this.transactions.run(async () => {
      await this.existing(clubId);
      return change();
    });
  }

  private async existing(clubId: string): Promise<ClubRow> {
    const club = await this.clubs.find(clubId);
    if (!club) throw new AppError('NOT_FOUND');
    return club;
  }

  // CLUB_MEMBER: any member, whatever its club role (docs/architecture/api.md, 공연별 권한).
  private async asMember(clubId: string, accountId: string): Promise<{ club: ClubRow; role: ClubRole }> {
    const club = await this.existing(clubId);
    const role = await this.auth.clubRoleOf(clubId, accountId);
    if (!role) throw new AppError('FORBIDDEN');
    return { club, role };
  }
}
