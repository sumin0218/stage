import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { AccountRepository, type AccountSummary } from './account.repository.js';
import { ClubMembershipService, type ClubMember, type MemberList, type MemberQuery } from './club-membership.service.js';
import { needsProfileSetup } from './domain/profile.js';
import { heldAccess, sortRoles, withLineupRole, type ShowAccess, type ShowRoleName } from './domain/show-roles.js';
import { EmailVerificationService } from './email-verification.service.js';
import { JoinLinkService, type JoinLink, type JoinResult } from './join-link.service.js';
import { MembershipRepository, type ClubRole } from './membership.repository.js';
import { SchoolAffiliationService, schoolAffiliationResponse, type SchoolAffiliation } from './school-affiliation.service.js';
import { ShowParticipantService } from './show-participant.service.js';
import { StageAdminRepository } from './stage-admin.repository.js';

export type { ClubRole } from './membership.repository.js';
// A show role held or computed: LEAD and STAFF are stored, ARTIST comes from the lineup (ADR 0011).
export type ShowRole = ShowRoleName;
export type { ShowAccess } from './domain/show-roles.js';
export { isOfficer } from './domain/club-roles.js';
export { withLineupRole, withOfficerStaff } from './domain/show-roles.js';
export type { ClubMember, MemberList, MemberQuery } from './club-membership.service.js';
export { schoolAffiliationResponse, type SchoolAffiliation } from './school-affiliation.service.js';
export type { AccountSummary } from './account.repository.js';
export type { JoinLink, JoinResult } from './join-link.service.js';

// ArtistAccount in openapi.yaml: a linked member's real name and 학교 소속. Callers hand it only to
// members of the club that owns the profile (R51).
export interface LinkedAccount {
  accountId: string;
  name: string;
  school: SchoolAffiliation | null;
}

// ArtistAccount, field by field.
export function artistAccountResponse({ accountId, name, school }: LinkedAccount) {
  return { accountId, name, school: schoolAffiliationResponse(school) };
}

export interface ClubLeadership {
  clubId: string;
  memberCount: number;
  president: { accountId: string; name: string } | null;
}

export interface Memberships {
  clubs: { clubId: string; role: ClubRole }[];
  // One entry per show, with every role stored for the account there in the order LEAD, STAFF.
  shows: { showId: string; clubId: string; roles: ShowRole[] }[];
}

// What other contexts call on auth. Calls join the caller's transaction.
@Injectable()
export class AuthFacade {
  constructor(
    @Inject(MembershipRepository) private readonly memberships: MembershipRepository,
    @Inject(ClubMembershipService) private readonly clubMembers: ClubMembershipService,
    @Inject(StageAdminRepository) private readonly stageAdmins: StageAdminRepository,
    @Inject(EmailVerificationService) private readonly verifications: EmailVerificationService,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(JoinLinkService) private readonly joinLinks: JoinLinkService,
    @Inject(ShowParticipantService) private readonly participants: ShowParticipantService,
    @Inject(SchoolAffiliationService) private readonly affiliations: SchoolAffiliationService,
  ) {}

  // D14: read from the database on every admin request, like club and show roles.
  isStageAdmin(accountId: string): Promise<boolean> {
    return this.stageAdmins.isAdmin(accountId);
  }

  // Every admin route calls this before it looks at its target. Throws FORBIDDEN.
  async requireStageAdmin(accountId: string): Promise<void> {
    if (!(await this.stageAdmins.isAdmin(accountId))) throw new AppError('FORBIDDEN');
  }

  // UC-30: ends the school verification token in the caller's transaction and returns its email (R5).
  // Throws VERIFICATION_EXPIRED.
  useSchoolVerification(verificationToken: string): Promise<string> {
    return this.verifications.useSchoolToken(verificationToken);
  }

  // 보완 필요 for GET /studio/me: no confirmed phone or no birth date (ADR 0018).
  async needsProfileSetup(accountId: string): Promise<boolean> {
    const state = await this.accounts.setupState(accountId);
    return state === undefined || needsProfileSetup(state);
  }

  // Names and emails for the admin views and the decision mail.
  accountsOf(accountIds: readonly string[]): Promise<AccountSummary[]> {
    return this.accounts.summaries(accountIds);
  }

  // The accounts linked to artist profiles, for the artist list and the show lineup (UC-03, UC-05).
  async linkedAccountsOf(accountIds: readonly string[]): Promise<LinkedAccount[]> {
    return this.affiliations.named(await this.accounts.linked([...new Set(accountIds)]));
  }

  // Member counts and presidents for the admin club list (UC-30).
  async leadershipOf(clubIds: readonly string[]): Promise<ClubLeadership[]> {
    const rows = await this.memberships.leadership(clubIds);
    return rows.map(({ clubId, memberCount, presidentId, presidentName }) => ({
      clubId,
      memberCount,
      president: presidentId && presidentName ? { accountId: presidentId, name: presidentName } : null,
    }));
  }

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
    return { clubs, shows: [...shows.values()].map((show) => ({ ...show, roles: sortRoles(show.roles) })) };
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

  // UC-03: the account an officer links to an artist profile is a member of the club (R41). Locks the
  // member row FOR KEY SHARE before the check, so an expel either has run and the link is refused, or
  // waits until the link commits and then clears it with the ON DELETE SET NULL of the profile's key
  // (docs/domain/aggregates.md, 동아리 역할과 공연 역할 변경). Throws NOT_CLUB_MEMBER.
  async lockMemberToLink(clubId: string, accountId: string): Promise<void> {
    if (!(await this.memberships.lockMember(clubId, accountId, 'key share'))) throw new AppError('NOT_CLUB_MEMBER');
  }

  // UC-04 step 3: the lead the president names is a member of the club. Throws NOT_CLUB_MEMBER.
  async requireClubMember(clubId: string, accountId: string): Promise<void> {
    await this.participants.requireMember(clubId, accountId);
  }

  // UC-04 step 3: the show's first lead, the named member or else the president that made it.
  addFirstLead(showId: string, clubId: string, accountId: string): Promise<void> {
    return this.memberships.insertShowRole(showId, clubId, accountId, 'LEAD');
  }

  // A show route's x-stage-roles, checked against the database on every request (docs/architecture/api.md,
  // 공연별 권한). show.clubId is the club that runs the show: an officer there may use the routes that
  // allow OFFICER. Roles in other shows and other clubs do not count. inLineup is whether the account's
  // linked artist profile is in this show's lineup, which show reads in the same transaction; it gives
  // the artist role (decision 18). Returns the required values the account holds, in the order given.
  // Throws FORBIDDEN if it holds none.
  async requireShowAccess(
    show: { showId: string; clubId: string },
    accountId: string,
    required: readonly ShowAccess[],
    inLineup = false,
  ): Promise<ShowAccess[]> {
    const [stored, clubRole] = await Promise.all([
      this.memberships.rolesInShow(show.showId, accountId),
      this.memberships.roleIn(show.clubId, accountId),
    ]);
    const access = heldAccess(withLineupRole(stored, inLineup), clubRole, required);
    if (access.length === 0) throw new AppError('FORBIDDEN');
    return access;
  }

  // UC-30 step 4: the approved applicant is the new club's first president (D13).
  addFirstPresident(clubId: string, accountId: string): Promise<void> {
    return this.clubMembers.addFirstPresident(clubId, accountId);
  }

  // Members of the club as the viewer reads them: the viewer, then the president, officers and members,
  // each by name (D43), narrowed by name and role and split into pages of ten when asked (D28).
  clubMembersOf(clubId: string, viewerId: string, request: MemberQuery = {}): Promise<MemberList> {
    return this.clubMembers.members(clubId, viewerId, request);
  }

  // UC-02 steps 2–5. Each throws FORBIDDEN when actorId lacks the role: officer for addMember and
  // expelMember, president for setMemberRole and handOver.
  // addMember: ACCOUNT_NOT_FOUND, ALREADY_EXISTS. setMemberRole: NOT_FOUND, TARGET_IS_PRESIDENT.
  // handOver: NOT_FOUND, TARGET_NOT_OFFICER. expelMember: NOT_FOUND, TARGET_IS_PRESIDENT,
  // TARGET_IS_OFFICER, TARGET_IS_LEAD with showIds.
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

  // D43: the account leaves the club. NOT_FOUND, PRESIDENT_CANNOT_LEAVE, LEAD_CANNOT_LEAVE with showIds.
  leaveClub(clubId: string, accountId: string): Promise<void> {
    return this.clubMembers.leave(clubId, accountId);
  }

  // UC-29 for officers; each throws FORBIDDEN when actorId is not an officer. liveJoinLink and
  // disableJoinLink throw NOT_FOUND when no link is on. createJoinLink turns the live one off (R40).
  liveJoinLink(clubId: string, actorId: string): Promise<JoinLink> {
    return this.joinLinks.live(clubId, actorId);
  }

  createJoinLink(clubId: string, actorId: string): Promise<JoinLink & { token: string }> {
    return this.joinLinks.create(clubId, actorId);
  }

  disableJoinLink(clubId: string, actorId: string): Promise<void> {
    return this.joinLinks.disable(clubId, actorId);
  }

  // UC-29 for the account that opened a link: NOT_FOUND for an unknown token, JOIN_LINK_DISABLED for
  // one turned off. role is the account's role there, if it is a member already.
  previewJoinLink(token: string, accountId: string): Promise<{ clubId: string; role: ClubRole | undefined }> {
    return this.joinLinks.preview(token, accountId);
  }

  joinWithLink(token: string, accountId: string): Promise<JoinResult> {
    return this.joinLinks.join(token, accountId);
  }
}
