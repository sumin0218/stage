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

  // Any signed-in account may make a club and becomes its first admin (D5).
  create(accountId: string, values: { slug: string; name: string; description: string | null }): Promise<ClubRow> {
    return this.transactions.run(async () => {
      const club = await this.clubs.create(values);
      if (!club) throw new AppError('ALREADY_EXISTS', { field: 'slug' });
      await this.auth.addFirstAdmin(club.clubId, accountId);
      return club;
    });
  }

  get(clubId: string, accountId: string): Promise<ClubRow> {
    return this.transactions.run(() => this.asMember(clubId, accountId));
  }

  members(clubId: string, accountId: string): Promise<ClubMember[]> {
    return this.transactions.run(async () => {
      await this.asMember(clubId, accountId);
      return this.auth.clubMembersOf(clubId);
    });
  }

  addMember(clubId: string, actorId: string, email: string, role: ClubRole): Promise<ClubMember> {
    return this.transactions.run(async () => {
      await this.existing(clubId);
      return this.auth.addMember(clubId, actorId, email, role);
    });
  }

  changeMemberRole(clubId: string, actorId: string, accountId: string, role: ClubRole): Promise<ClubMember> {
    return this.transactions.run(async () => {
      await this.existing(clubId);
      return this.auth.changeMemberRole(clubId, actorId, accountId, role);
    });
  }

  removeMember(clubId: string, actorId: string, accountId: string): Promise<void> {
    return this.transactions.run(async () => {
      await this.existing(clubId);
      await this.auth.removeMember(clubId, actorId, accountId);
    });
  }

  private async existing(clubId: string): Promise<ClubRow> {
    const club = await this.clubs.find(clubId);
    if (!club) throw new AppError('NOT_FOUND');
    return club;
  }

  // CLUB_MEMBER: any member, whatever its club role (docs/architecture/api.md, 공연별 권한).
  private async asMember(clubId: string, accountId: string): Promise<ClubRow> {
    const club = await this.existing(clubId);
    if (!(await this.auth.clubRoleOf(clubId, accountId))) throw new AppError('FORBIDDEN');
    return club;
  }
}
