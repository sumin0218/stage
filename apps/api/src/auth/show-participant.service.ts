import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ClubMembershipService } from './club-membership.service.js';
import { isOfficer } from './domain/club-roles.js';
import { participantsOf, type Participant, type ParticipantRoleName } from './domain/show-roles.js';
import { MembershipRepository } from './membership.repository.js';

// UC-05: the show lead and show participants. auth takes these requests because show roles live here
// (docs/architecture/contexts.md, 유스케이스 배정); the club that runs the show comes from its lead row.
//
// Every change first takes the member lock of the club that runs the show, the same lock as member
// changes, then reads the acting account's role and whether the target is a member. So a role given
// while that member is expelled is either taken back with the expel or refused (R4), and two lead
// changes at once leave one lead (R3) (docs/domain/aggregates.md, 동아리 역할과 공연 역할 변경).
//
// Checks run in this order: the show exists (404), the acting account's role (403), then the target (422).
@Injectable()
export class ShowParticipantService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(MembershipRepository) private readonly memberships: MembershipRepository,
    @Inject(ClubMembershipService) private readonly clubMembers: ClubMembershipService,
  ) {}

  // OFFICER: an officer of the club that runs the show.
  list(showId: string, actorId: string): Promise<Participant[]> {
    return this.transactions.run(async () => {
      const { clubId } = await this.showOf(showId);
      if (!isOfficer(await this.memberships.roleIn(clubId, actorId))) throw new AppError('FORBIDDEN');
      return this.participants(showId);
    });
  }

  // PRESIDENT (R38). The old lead loses only the lead role; its staff and artist roles stay. The old
  // lead row goes before the new one is inserted, because show_participants_show_id_key is checked on
  // every row (R3).
  changeLead(showId: string, actorId: string, accountId: string): Promise<Participant[]> {
    return this.transactions.run(async () => {
      const { clubId } = await this.showOf(showId);
      await this.clubMembers.lockAs(clubId, actorId, 'PRESIDENT');
      await this.requireMember(clubId, accountId);
      const { leadId } = await this.showOf(showId);
      if (leadId !== accountId) {
        await this.memberships.deleteShowRole(showId, leadId, 'LEAD');
        await this.memberships.insertShowRole(showId, clubId, accountId, 'LEAD');
      }
      return this.participants(showId);
    });
  }

  // OFFICER. Giving a role the member holds already changes nothing (D10: staff and artist may go together).
  grant(showId: string, actorId: string, accountId: string, role: ParticipantRoleName): Promise<void> {
    return this.transactions.run(async () => {
      const { clubId } = await this.showOf(showId);
      await this.clubMembers.lockAs(clubId, actorId, 'OFFICER');
      await this.requireMember(clubId, accountId);
      await this.memberships.insertShowRole(showId, clubId, accountId, role);
    });
  }

  // OFFICER. Taking back a role the account does not hold changes nothing. The next request of that
  // account reads its roles again and is refused (docs/architecture/api.md, 공연별 권한).
  remove(showId: string, actorId: string, accountId: string, role: ParticipantRoleName): Promise<void> {
    return this.transactions.run(async () => {
      const { clubId } = await this.showOf(showId);
      await this.clubMembers.lockAs(clubId, actorId, 'OFFICER');
      await this.memberships.deleteShowRole(showId, accountId, role);
    });
  }

  // UC-04 step 3: the lead the president named must be a member of the club (R4). Called under the
  // member lock that making a show takes.
  async requireMember(clubId: string, accountId: string): Promise<void> {
    if (!(await this.memberships.roleIn(clubId, accountId))) throw new AppError('NOT_CLUB_MEMBER');
  }

  private async showOf(showId: string): Promise<{ clubId: string; leadId: string }> {
    const show = await this.memberships.clubOfShow(showId);
    if (!show) throw new AppError('NOT_FOUND');
    return show;
  }

  private async participants(showId: string): Promise<Participant[]> {
    return participantsOf(await this.memberships.participantRoles(showId));
  }
}
