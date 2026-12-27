import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { showRole } from './auth.schema.js';
import { ClubMembershipService } from './club-membership.service.js';
import { allowsShow, type ShowAccess } from './domain/show-roles.js';
import { MembershipRepository, type ClubRole, type MemberRow, type ShowRole } from './membership.repository.js';

export type { ClubRole, ShowRole } from './membership.repository.js';
export type { ShowAccess } from './domain/show-roles.js';
export { isOfficer } from './domain/club-roles.js';
export type ClubMember = MemberRow;

export interface Memberships {
  clubs: { clubId: string; role: ClubRole }[];
  // One entry per show, with every role the account holds there in the order LEAD, STAGE_MANAGER, DOOR_STAFF.
  shows: { showId: string; clubId: string; roles: ShowRole[] }[];
}

const roleOrder = showRole.enumValues;

// What other contexts call on auth. Calls join the caller's transaction.
@Injectable()
export class AuthFacade {
  constructor(
    @Inject(MembershipRepository) private readonly memberships: MembershipRepository,
    @Inject(ClubMembershipService) private readonly clubMembers: ClubMembershipService,
  ) {}

  // The clubs an account belongs to and the shows where it holds a role (UC-01 step 2).
  async membershipsOf(accountId: string): Promise<Memberships> {
    const [clubs, roles] = await Promise.all([
      this.memberships.clubsOf(accountId),
      this.memberships.showRolesOf(accountId),
    ]);
    const shows = new Map<string, Memberships['shows'][number]>();
    for (const { showId, clubId, role } of roles) {
      const show = shows.get(showId) ?? { showId, clubId, roles: [] };
      show.roles.push(role);
      shows.set(showId, show);
    }
    for (const show of shows.values()) show.roles.sort((a, b) => roleOrder.indexOf(a) - roleOrder.indexOf(b));
    return { clubs, shows: [...shows.values()] };
  }

  // The account's club role, read from the database on every request (docs/architecture/api.md,
  // 공연별 권한). Undefined if it is not a member.
  clubRoleOf(clubId: string, accountId: string): Promise<ClubRole | undefined> {
    return this.clubMembers.roleOf(clubId, accountId);
  }

  // UC-04: only the president makes a show (D9). Takes the club's member lock, so an expel or a
  // hand-over waits for the show and then sees its lead role. Throws FORBIDDEN.
  lockAsPresident(clubId: string, accountId: string): Promise<void> {
    return this.clubMembers.lockAsPresident(clubId, accountId);
  }

  // UC-04 step 3: the president that made the show is its first lead.
  addFirstLead(showId: string, clubId: string, accountId: string): Promise<void> {
    return this.memberships.insertShowRole(showId, clubId, accountId, 'LEAD');
  }

  // A show route's x-stage-roles, checked against the database on every request (docs/architecture/api.md,
  // 공연별 권한). show.clubId is the club that runs the show: an officer there may use the routes that
  // allow OFFICER. Roles in other shows and other clubs do not count. Throws FORBIDDEN.
  async requireShowAccess(
    show: { showId: string; clubId: string },
    accountId: string,
    required: readonly ShowAccess[],
  ): Promise<void> {
    const [held, clubRole] = await Promise.all([
      this.memberships.rolesInShow(show.showId, accountId),
      this.memberships.roleIn(show.clubId, accountId),
    ]);
    if (!allowsShow(held, clubRole, required)) throw new AppError('FORBIDDEN');
  }

  // UC-02 step 1: the account that made the club is its first president (D8).
  addFirstPresident(clubId: string, accountId: string): Promise<void> {
    return this.clubMembers.addFirstPresident(clubId, accountId);
  }

  // Members of the club: the president, officers, then members, each by name.
  clubMembersOf(clubId: string): Promise<ClubMember[]> {
    return this.clubMembers.members(clubId);
  }

  // UC-02 steps 2–5. Each throws FORBIDDEN when actorId lacks the role: officer for addMember and
  // expelMember, president for setMemberRole and handOver.
  // addMember: ACCOUNT_NOT_FOUND, ALREADY_EXISTS. setMemberRole: NOT_FOUND, TARGET_IS_PRESIDENT.
  // handOver: NOT_FOUND, TARGET_NOT_OFFICER. expelMember: NOT_FOUND, TARGET_IS_PRESIDENT,
  // TARGET_IS_OFFICER, LAST_LEAD with showIds.
  addMember(clubId: string, actorId: string, email: string): Promise<ClubMember> {
    return this.clubMembers.add(clubId, actorId, email);
  }

  setMemberRole(clubId: string, actorId: string, accountId: string, role: 'OFFICER' | 'MEMBER'): Promise<ClubMember> {
    return this.clubMembers.setRole(clubId, actorId, accountId, role);
  }

  handOver(clubId: string, actorId: string, accountId: string): Promise<ClubMember> {
    return this.clubMembers.handOver(clubId, actorId, accountId);
  }

  expelMember(clubId: string, actorId: string, accountId: string): Promise<void> {
    return this.clubMembers.expel(clubId, actorId, accountId);
  }
}
