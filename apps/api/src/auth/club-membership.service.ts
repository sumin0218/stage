import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { AccountRepository } from './account.repository.js';
import { compareMembers, leavesNoAdmin, showsLedOnlyBy } from './domain/club-roles.js';
import { MembershipRepository, type ClubRole, type MemberRow } from './membership.repository.js';

// Members and club roles (UC-02). club takes the requests and calls these through the auth facade,
// because members, club roles and show staff live together here (docs/architecture/contexts.md,
// 경계를 정한 곳 1). Each method joins the transaction club opened.
//
// Admin actions take the club's member lock, then lock its ADMIN rows and check the acting account
// against them, so the role is read from the database on every request and cannot change before the
// action commits. When two admins demote each other at once, the later one finds it is no longer an
// admin (R2). The member lock comes first so every change reads the admin set its predecessor left.
@Injectable()
export class ClubMembershipService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(MembershipRepository) private readonly memberships: MembershipRepository,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
  ) {}

  roleOf(clubId: string, accountId: string): Promise<ClubRole | undefined> {
    return this.memberships.roleIn(clubId, accountId);
  }

  // The account that made the club becomes its first member and admin (D5).
  async addFirstAdmin(clubId: string, accountId: string): Promise<void> {
    const added = await this.memberships.insertMember(clubId, accountId, 'ADMIN');
    if (!added) throw new Error('a new club already had members');
  }

  async members(clubId: string): Promise<MemberRow[]> {
    return (await this.memberships.members(clubId)).sort(compareMembers);
  }

  // Only an email that has an account can be added (UC-02 예외 흐름).
  add(clubId: string, actorId: string, email: string, role: ClubRole): Promise<MemberRow> {
    return this.transactions.run(async () => {
      await this.lockAsAdmin(clubId, actorId);
      const account = await this.accounts.findByEmail(email);
      if (!account) throw new AppError('ACCOUNT_NOT_FOUND');
      const added = await this.memberships.insertMember(clubId, account.accountId, role);
      if (!added) throw new AppError('ALREADY_EXISTS', { field: 'email' });
      return { ...account, role, createdAt: added.createdAt };
    });
  }

  changeRole(clubId: string, actorId: string, accountId: string, role: ClubRole): Promise<MemberRow> {
    return this.transactions.run(async () => {
      const admins = await this.lockAsAdmin(clubId, actorId);
      const current = await this.memberships.lockMember(clubId, accountId, 'no key update');
      if (!current) throw new AppError('NOT_FOUND');
      if (current === 'ADMIN' && role === 'MEMBER' && leavesNoAdmin(admins, accountId)) {
        throw new AppError('LAST_ADMIN');
      }
      if (current !== role) await this.memberships.updateRole(clubId, accountId, role);
      return this.found(clubId, accountId);
    });
  }

  // Removing a member takes back every show role the account holds in the club's shows in the same
  // transaction (R4). The account and the records it left stay (UC-02 step 4).
  remove(clubId: string, actorId: string, accountId: string): Promise<void> {
    return this.transactions.run(async () => {
      // Lock order: the club's member lock and admin rows, then the member, then the leads of its
      // shows by show (docs/domain/aggregates.md, 잠금 순서).
      const admins = await this.lockAsAdmin(clubId, actorId);
      const current = await this.memberships.lockMember(clubId, accountId, 'update');
      if (!current) throw new AppError('NOT_FOUND');
      if (current === 'ADMIN' && leavesNoAdmin(admins, accountId)) throw new AppError('LAST_ADMIN');

      const leads = await this.memberships.lockLeads(await this.memberships.ledShows(clubId, accountId));
      const showIds = showsLedOnlyBy(accountId, leads);
      if (showIds.length > 0) throw new AppError('LAST_LEAD', { showIds });

      await this.memberships.deleteShowRoles(clubId, accountId);
      await this.memberships.deleteMember(clubId, accountId);
    });
  }

  // Waits for the club's earlier member changes, then locks its admins and returns them. An account
  // that is not one of them is refused, whether it never was an admin or was demoted or removed
  // while this request waited.
  private async lockAsAdmin(clubId: string, actorId: string): Promise<string[]> {
    await this.memberships.lockClubMembers(clubId);
    const admins = await this.memberships.lockAdmins(clubId);
    if (!admins.includes(actorId)) throw new AppError('FORBIDDEN');
    return admins;
  }

  private async found(clubId: string, accountId: string): Promise<MemberRow> {
    const member = await this.memberships.member(clubId, accountId);
    if (!member) throw new AppError('NOT_FOUND');
    return member;
  }
}
