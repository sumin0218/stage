import { Inject, Injectable } from '@nestjs/common';
import { showRole } from './auth.schema.js';
import { ClubMembershipService } from './club-membership.service.js';
import { MembershipRepository, type ClubRole, type MemberRow, type ShowRole } from './membership.repository.js';

export type { ClubRole, ShowRole } from './membership.repository.js';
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

  // UC-02 step 1: the account that made the club is its first admin.
  addFirstAdmin(clubId: string, accountId: string): Promise<void> {
    return this.clubMembers.addFirstAdmin(clubId, accountId);
  }

  // Members of the club, admins first and then by name.
  clubMembersOf(clubId: string): Promise<ClubMember[]> {
    return this.clubMembers.members(clubId);
  }

  // UC-02 steps 2–4. actorId must be an admin of the club; each throws FORBIDDEN otherwise.
  // addMember: ACCOUNT_NOT_FOUND, ALREADY_EXISTS. changeMemberRole: NOT_FOUND, LAST_ADMIN.
  // removeMember: NOT_FOUND, LAST_ADMIN, LAST_LEAD with showIds.
  addMember(clubId: string, actorId: string, email: string, role: ClubRole): Promise<ClubMember> {
    return this.clubMembers.add(clubId, actorId, email, role);
  }

  changeMemberRole(clubId: string, actorId: string, accountId: string, role: ClubRole): Promise<ClubMember> {
    return this.clubMembers.changeRole(clubId, actorId, accountId, role);
  }

  removeMember(clubId: string, actorId: string, accountId: string): Promise<void> {
    return this.clubMembers.remove(clubId, actorId, accountId);
  }
}
