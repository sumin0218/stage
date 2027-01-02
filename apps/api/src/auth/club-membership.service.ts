import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { AccountRepository } from './account.repository.js';
import {
  expelRefusal,
  filterMembers,
  handOverRefusal,
  leaveRefusal,
  mayAct,
  memberListFor,
  memberPageSize,
  pageOf,
  setRoleRefusal,
  type MemberFilter,
  type RoleRefusal,
} from './domain/club-roles.js';
import { MembershipRepository, type ClubRole, type MemberRow } from './membership.repository.js';
import { SchoolAffiliationService, type WithSchool } from './school-affiliation.service.js';

// ClubMember in openapi.yaml before the photo key is signed.
export type ClubMember = WithSchool<MemberRow>;

export interface MemberQuery extends MemberFilter {
  page?: number;
}

// ClubMemberList in openapi.yaml.
export interface MemberList {
  items: ClubMember[];
  total: number;
  memberCount: number;
  page: number | null;
  pageSize: number;
}

// Members and club roles (UC-02). club takes the requests and calls these through the auth facade,
// because members, club roles and show roles live together here (docs/architecture/contexts.md,
// 경계를 정한 곳 1). Each method joins the transaction club opened.
//
// Every change first takes the club's member lock, then reads the acting account's role and the
// target's, so a role is read from the database after every earlier change has committed
// (docs/domain/aggregates.md, 동아리 역할과 공연 역할 변경). When the president hands over twice at
// once, the later request finds it is an officer now and is refused (R2, R38).
//
// Checks run in this order: the acting account's role (403), the target (404), then the rule (409).
@Injectable()
export class ClubMembershipService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(MembershipRepository) private readonly memberships: MembershipRepository,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(SchoolAffiliationService) private readonly affiliations: SchoolAffiliationService,
  ) {}

  roleOf(clubId: string, accountId: string): Promise<ClubRole | undefined> {
    return this.memberships.roleIn(clubId, accountId);
  }

  // The account that made the club becomes its first member and president (D8).
  async addFirstPresident(clubId: string, accountId: string): Promise<void> {
    const added = await this.memberships.insertMember(clubId, accountId, 'PRESIDENT');
    if (!added) throw new Error('a new club already had members');
  }

  // D43: the viewer first, then the president, officers and members, each by name. The name and role
  // filters keep that order, and a page holds ten of the members they leave (D28). Without a page every
  // member they leave comes back. Only the members handed out get their campus names.
  async members(clubId: string, viewerId: string, request: MemberQuery = {}): Promise<MemberList> {
    const all = memberListFor(await this.memberships.members(clubId), viewerId);
    const matching = filterMembers(all, request);
    const shown = request.page === undefined ? matching : pageOf(matching, request.page);
    return {
      items: await this.affiliations.named(shown),
      total: matching.length,
      memberCount: all.length,
      page: request.page ?? null,
      pageSize: memberPageSize,
    };
  }

  // An officer adds an account as a member. Only an email that has an account can be added
  // (UC-02 예외 흐름); officers are named afterwards by the president.
  add(clubId: string, actorId: string, email: string): Promise<ClubMember> {
    return this.transactions.run(async () => {
      await this.lockAs(clubId, actorId, 'OFFICER');
      const account = await this.accounts.findByEmail(email);
      if (!account) throw new AppError('ACCOUNT_NOT_FOUND');
      const added = await this.memberships.insertMember(clubId, account.accountId, 'MEMBER');
      if (!added) throw new AppError('ALREADY_EXISTS', { field: 'email' });
      return this.found(clubId, account.accountId);
    });
  }

  // The president names an officer or takes it back (R38). Setting the role the member already has
  // changes nothing.
  setRole(clubId: string, actorId: string, accountId: string, role: 'OFFICER' | 'MEMBER'): Promise<ClubMember> {
    return this.transactions.run(async () => {
      await this.lockAs(clubId, actorId, 'PRESIDENT');
      const current = await this.target(clubId, accountId, 'no key update', setRoleRefusal);
      if (current !== role) await this.memberships.updateRole(clubId, accountId, role);
      return this.found(clubId, accountId);
    });
  }

  // The president hands over to an officer and becomes an officer (R2, R38). The president's row
  // changes first: the partial UNIQUE on presidents is checked on every row, so the other order would
  // hold two presidents for a moment and be refused.
  handOver(clubId: string, actorId: string, accountId: string): Promise<ClubMember> {
    return this.transactions.run(async () => {
      await this.lockAs(clubId, actorId, 'PRESIDENT');
      await this.target(clubId, accountId, 'no key update', handOverRefusal);
      await this.memberships.updateRole(clubId, actorId, 'OFFICER');
      await this.memberships.updateRole(clubId, accountId, 'PRESIDENT');
      return this.found(clubId, accountId);
    });
  }

  // An officer expels a member (R39). A show lead is not expelled (R3): the president names another
  // lead first. Expelling takes back every other show role the account holds in the club's shows in
  // the same transaction (R4); the account and the records it left stay (UC-02 step 5).
  expel(clubId: string, actorId: string, accountId: string): Promise<void> {
    return this.transactions.run(async () => {
      // Lock order: the club's member lock, then the member (docs/domain/aggregates.md, 잠금 순서).
      // Lead changes and role grants take the same member lock, so the leads read next are final.
      // FOR UPDATE on the member also waits out and blocks show role inserts that point at it.
      await this.lockAs(clubId, actorId, 'OFFICER');
      await this.target(clubId, accountId, 'update', expelRefusal);
      await this.takeOut(clubId, accountId, 'TARGET_IS_LEAD');
    });
  }

  // D43: a member or an officer leaves on its own, in the order an expel of itself would take: the
  // club's member lock, then its own row, then its role. The president hands over first (R2), and a
  // show lead waits until the president names another lead (R3). An account that is not a member,
  // or a club that does not exist, is NOT_FOUND.
  leave(clubId: string, accountId: string): Promise<void> {
    return this.transactions.run(async () => {
      await this.memberships.lockClubMembers(clubId);
      await this.target(clubId, accountId, 'update', leaveRefusal);
      await this.takeOut(clubId, accountId, 'LEAD_CANNOT_LEAVE');
    });
  }

  // Under the member lock and the member's row lock: a show lead stays, with every show role it holds
  // (R3). Otherwise its other show roles in the club's shows go in the same transaction (R4), and the
  // foreign key takes the artist links off (R41). The account and its records stay (UC-02 step 5).
  private async takeOut(clubId: string, accountId: string, leadRefusal: 'TARGET_IS_LEAD' | 'LEAD_CANNOT_LEAVE'): Promise<void> {
    const showIds = (await this.memberships.ledShows(clubId, accountId)).sort();
    if (showIds.length > 0) throw new AppError(leadRefusal, { showIds });
    await this.memberships.deleteShowRoles(clubId, accountId);
    await this.memberships.deleteMember(clubId, accountId);
  }

  // UC-04: only the president makes a show (D9, R38). Taken before the show is inserted, so an
  // expel of the president's lead role waits for the show and then sees it (R3).
  async lockAsPresident(clubId: string, actorId: string): Promise<void> {
    await this.lockAs(clubId, actorId, 'PRESIDENT');
  }

  // Waits for the club's earlier member changes, then reads the acting account's role. An account
  // without the needed role is refused, whether it never had it or lost it while this request waited.
  // Show participant changes take the same lock (UC-05).
  async lockAs(clubId: string, actorId: string, needs: 'OFFICER' | 'PRESIDENT'): Promise<void> {
    await this.memberships.lockClubMembers(clubId);
    if (!mayAct(await this.memberships.roleIn(clubId, actorId), needs)) throw new AppError('FORBIDDEN');
  }

  private async target(
    clubId: string,
    accountId: string,
    strength: 'update' | 'no key update',
    refusal: (role: ClubRole) => RoleRefusal | undefined,
  ): Promise<ClubRole> {
    const role = await this.memberships.lockMember(clubId, accountId, strength);
    if (!role) throw new AppError('NOT_FOUND');
    const code = refusal(role);
    if (code) throw new AppError(code);
    return role;
  }

  private async found(clubId: string, accountId: string): Promise<ClubMember> {
    const member = await this.memberships.member(clubId, accountId);
    if (!member) throw new Error('a member changed under the member lock is gone');
    const [named] = await this.affiliations.named([member]);
    return named!;
  }
}
