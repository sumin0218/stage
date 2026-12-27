import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { mayAct } from './domain/club-roles.js';
import { JoinLinkRepository, type JoinLinkRow } from './join-link.repository.js';
import { MembershipRepository, type ClubRole } from './membership.repository.js';
import { newLinkToken, tokenHash } from './secrets.js';

export type JoinLink = JoinLinkRow;

export interface JoinResult {
  clubId: string;
  role: ClubRole;
  joined: boolean;
}

// UC-29: officers make and turn off a club's join link; a signed-in account opens it and joins as a
// member. club takes the requests and calls these through the auth facade, since the link lets
// accounts into club_members.
//
// Making, turning off and joining all take the club's member lock first and read the link after it
// (R40). A join that waited for a link to be turned off then finds it off, and two officers making a
// link at once leave the later one on.
@Injectable()
export class JoinLinkService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(MembershipRepository) private readonly memberships: MembershipRepository,
    @Inject(JoinLinkRepository) private readonly links: JoinLinkRepository,
  ) {}

  // Reading changes nothing, so it takes no lock.
  async live(clubId: string, actorId: string): Promise<JoinLink> {
    if (!mayAct(await this.memberships.roleIn(clubId, actorId), 'OFFICER')) throw new AppError('FORBIDDEN');
    const link = await this.links.live(clubId);
    if (!link) throw new AppError('NOT_FOUND');
    return link;
  }

  // The token is returned here only; the row keeps its hash.
  create(clubId: string, actorId: string): Promise<JoinLink & { token: string }> {
    return this.transactions.run(async () => {
      await this.lockAsOfficer(clubId, actorId);
      await this.links.disableLive(clubId);
      const token = newLinkToken();
      await this.links.insert(clubId, actorId, tokenHash(token));
      const link = await this.links.live(clubId);
      if (!link) throw new Error('a join link made under the member lock is gone');
      return { ...link, token };
    });
  }

  disable(clubId: string, actorId: string): Promise<void> {
    return this.transactions.run(async () => {
      await this.lockAsOfficer(clubId, actorId);
      if (!(await this.links.disableLive(clubId))) throw new AppError('NOT_FOUND');
    });
  }

  // What the link opens and whether the account is in that club already. No lock: join checks again.
  async preview(token: string, accountId: string): Promise<{ clubId: string; role: ClubRole | undefined }> {
    const link = await this.links.findByTokenHash(tokenHash(token));
    if (!link) throw new AppError('NOT_FOUND');
    if (link.disabled) throw new AppError('JOIN_LINK_DISABLED');
    return { clubId: link.clubId, role: await this.memberships.roleIn(link.clubId, accountId) };
  }

  // A member already keeps its role (UC-29 예외 흐름). An expelled account has no row and joins again.
  join(token: string, accountId: string): Promise<JoinResult> {
    return this.transactions.run(async () => {
      const hash = tokenHash(token);
      // A link never moves to another club, so its club is read before the lock.
      const found = await this.links.findByTokenHash(hash);
      if (!found) throw new AppError('NOT_FOUND');
      await this.memberships.lockClubMembers(found.clubId);
      // Read again after the lock: an officer may have turned it off while this request waited.
      if ((await this.links.findByTokenHash(hash))?.disabled !== false) throw new AppError('JOIN_LINK_DISABLED');
      const role = await this.memberships.roleIn(found.clubId, accountId);
      if (role) return { clubId: found.clubId, role, joined: false };
      if (!(await this.memberships.insertMember(found.clubId, accountId, 'MEMBER'))) {
        throw new Error('a member was added without the member lock');
      }
      return { clubId: found.clubId, role: 'MEMBER', joined: true };
    });
  }

  private async lockAsOfficer(clubId: string, actorId: string): Promise<void> {
    await this.memberships.lockClubMembers(clubId);
    if (!mayAct(await this.memberships.roleIn(clubId, actorId), 'OFFICER')) throw new AppError('FORBIDDEN');
  }
}
