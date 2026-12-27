import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, type ClubMember, type ClubRole } from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ClubRepository, type ClubRow } from './club.repository.js';

// UC-02: clubs and their members. club takes the requests and opens the transaction; members and
// club roles belong to auth, so those steps go through the auth facade
// (docs/architecture/contexts.md, 유스케이스 배정).
//
// Checks run in this order: the club exists (404), then the account's role in it (403), then the rule.
@Injectable()
export class ClubService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ClubRepository) private readonly clubs: ClubRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
  ) {}

  // Any signed-in account may make a club and becomes its first president (D8). UC-30 replaces this
  // with an application that a STAGE admin approves (D13).
  create(accountId: string, values: { slug: string; name: string; description: string | null }): Promise<ClubRow> {
    return this.transactions.run(async () => {
      const club = await this.clubs.create(values);
      if (!club) throw new AppError('ALREADY_EXISTS', { field: 'slug' });
      await this.auth.addFirstPresident(club.clubId, accountId);
      return club;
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
      return { viewerRole: role, members: await this.auth.clubMembersOf(clubId) };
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
