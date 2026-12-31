import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ClubMembershipService } from './club-membership.service.js';
import { isOfficer } from './domain/club-roles.js';
import { participantsOf, staffChangeFor, type Participant, type ParticipantRoleName } from './domain/show-roles.js';
import { MembershipRepository, type ClubRole } from './membership.repository.js';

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
      return this.participants(showId, clubId);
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
      return this.participants(showId, clubId);
    });
  }

  // OFFICER. Giving a role the member holds already changes nothing (D10: staff and artist may go together).
  // An officer holds the staff role in every show already, so giving it stores no row (R55). The
  // target's club role is read under the member lock, so a naming or taking back of officers at the
  // same time runs before or after this one.
  grant(showId: string, actorId: string, accountId: string, role: ParticipantRoleName): Promise<void> {
    return this.transactions.run(async () => {
      const { clubId } = await this.showOf(showId);
      await this.clubMembers.lockAs(clubId, actorId, 'OFFICER');
      const clubRole = await this.requireMember(clubId, accountId);
      if (role === 'STAFF' && staffChangeFor(clubRole, 'GRANT') === 'NOTHING') return;
      await this.memberships.insertShowRole(showId, clubId, accountId, role);
    });
  }

  // OFFICER. Taking back a role the account does not hold changes nothing. The next request of that
  // account reads its roles again and is refused (docs/architecture/api.md, 공연별 권한). An officer's
  // staff role is not taken back (R55): OFFICER_IS_STAFF, read under the member lock like grant.
  remove(showId: string, actorId: string, accountId: string, role: ParticipantRoleName): Promise<void> {
    return this.transactions.run(async () => {
      const { clubId } = await this.showOf(showId);
      await this.clubMembers.lockAs(clubId, actorId, 'OFFICER');
      if (role === 'STAFF' && staffChangeFor(await this.memberships.roleIn(clubId, accountId), 'REMOVE') === 'OFFICER_IS_STAFF') {
        throw new AppError('OFFICER_IS_STAFF');
      }
      await this.memberships.deleteShowRole(showId, accountId, role);
    });
  }

  // UC-04 step 3: the lead the president named must be a member of the club (R4). Called under the
  // member lock that making a show takes.
  async requireMember(clubId: string, accountId: string): Promise<ClubRole> {
    const role = await this.memberships.roleIn(clubId, accountId);
    if (!role) throw new AppError('NOT_CLUB_MEMBER');
    return role;
  }

  private async showOf(showId: string): Promise<{ clubId: string; leadId: string }> {
    const show = await this.memberships.clubOfShow(showId);
    if (!show) throw new AppError('NOT_FOUND');
    return show;
  }

  // Stored roles and the club's members, so every officer appears as staff (R55).
  private async participants(showId: string, clubId: string): Promise<Participant[]> {
    const [stored, members] = await Promise.all([this.memberships.participantRoles(showId), this.memberships.members(clubId)]);
    return participantsOf(stored, members);
  }
}
