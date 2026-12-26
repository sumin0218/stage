import { Inject, Injectable } from '@nestjs/common';
import { showRole } from './auth.schema.js';
import { MembershipRepository, type ClubRole, type ShowRole } from './membership.repository.js';

export type { ClubRole, ShowRole } from './membership.repository.js';

export interface Memberships {
  clubs: { clubId: string; role: ClubRole }[];
  // One entry per show, with every role the account holds there in the order LEAD, STAGE_MANAGER, DOOR_STAFF.
  shows: { showId: string; clubId: string; roles: ShowRole[] }[];
}

const roleOrder = showRole.enumValues;

// What other contexts call on auth.
@Injectable()
export class AuthFacade {
  constructor(@Inject(MembershipRepository) private readonly memberships: MembershipRepository) {}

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
}
