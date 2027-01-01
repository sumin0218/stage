import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, type ClubLeadership, type ClubMember, type ClubRole, type JoinLink } from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ClubRepository, type ClubRow } from './club.repository.js';
import { compareClubs } from './domain/club-application.js';

export type AdminClub = ClubRow & Omit<ClubLeadership, 'clubId'>;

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
  ) {}

  // GET /admin/clubs: every club with its member count and president, by name. Members and shows
  // stay out: a STAGE admin holds no right inside a club (D14).
  listForAdmin(): Promise<AdminClub[]> {
    return this.transactions.run(async () => {
      const clubs = await this.clubs.all();
      const leadership = new Map((await this.auth.leadershipOf(clubs.map((club) => club.clubId))).map((row) => [row.clubId, row]));
      return clubs
        .map((club) => ({
          ...club,
          memberCount: leadership.get(club.clubId)?.memberCount ?? 0,
          president: leadership.get(club.clubId)?.president ?? null,
        }))
        .sort(compareClubs);
    });
  }

  get(clubId: string, accountId: string): Promise<ClubRow> {
    return this.transactions.run(async () => (await this.asMember(clubId, accountId)).club);
  }

  // Any member reads the list. viewerRole tells the controller whether to show emails, which only
  // officers see (ADR 0007).
  members(clubId: string, accountId: string): Promise<{ viewerRole: ClubRole; members: ClubMember[] }> {
    return this.transactions.run(async () => {
      const { role } = await this.asMember(clubId, accountId);
      return { viewerRole: role, members: await this.auth.clubMembersOf(clubId, accountId) };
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
