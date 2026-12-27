import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { accounts, clubMembers, clubRole, showRole, showStaff } from './auth.schema.js';

export type ClubRole = (typeof clubRole.enumValues)[number];
export type ShowRole = (typeof showRole.enumValues)[number];

export interface MemberRow {
  accountId: string;
  email: string;
  name: string;
  role: ClubRole;
  createdAt: Date;
}

const memberColumns = {
  accountId: clubMembers.accountId,
  email: accounts.email,
  name: accounts.name,
  role: clubMembers.role,
  createdAt: clubMembers.createdAt,
};

// Club memberships and show roles. auth owns club_members and show_staff
// (docs/architecture/contexts.md, 컨텍스트 목록); club and show ask through the auth facade.
@Injectable()
export class MembershipRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  clubsOf(accountId: string): Promise<{ clubId: string; role: ClubRole }[]> {
    return this.transactions
      .executor()
      .select({ clubId: clubMembers.clubId, role: clubMembers.role })
      .from(clubMembers)
      .where(eq(clubMembers.accountId, accountId));
  }

  showRolesOf(accountId: string): Promise<{ showId: string; clubId: string; role: ShowRole }[]> {
    return this.transactions
      .executor()
      .select({ showId: showStaff.showId, clubId: showStaff.clubId, role: showStaff.role })
      .from(showStaff)
      .where(eq(showStaff.accountId, accountId));
  }

  // The account's roles in one show. Roles in other shows are left out.
  async rolesInShow(showId: string, accountId: string): Promise<ShowRole[]> {
    const rows = await this.transactions
      .executor()
      .select({ role: showStaff.role })
      .from(showStaff)
      .where(and(eq(showStaff.showId, showId), eq(showStaff.accountId, accountId)));
    return rows.map((row) => row.role);
  }

  async roleIn(clubId: string, accountId: string): Promise<ClubRole | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ role: clubMembers.role })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.accountId, accountId)));
    return row?.role;
  }

  members(clubId: string): Promise<MemberRow[]> {
    return this.transactions
      .executor()
      .select(memberColumns)
      .from(clubMembers)
      .innerJoin(accounts, eq(accounts.id, clubMembers.accountId))
      .where(eq(clubMembers.clubId, clubId));
  }

  // For the admin club list: how many members each club has and who its president is.
  async leadership(clubIds: readonly string[]) {
    if (clubIds.length === 0) return [];
    return this.transactions
      .executor()
      .select({
        clubId: clubMembers.clubId,
        memberCount: sql<number>`count(*)::int`,
        presidentId: sql<string | null>`(array_agg(${clubMembers.accountId}) FILTER (WHERE ${clubMembers.role} = 'PRESIDENT'))[1]`,
        presidentName: sql<string | null>`(array_agg(${accounts.name}) FILTER (WHERE ${clubMembers.role} = 'PRESIDENT'))[1]`,
      })
      .from(clubMembers)
      .innerJoin(accounts, eq(accounts.id, clubMembers.accountId))
      .where(inArray(clubMembers.clubId, [...clubIds]))
      .groupBy(clubMembers.clubId);
  }

  async member(clubId: string, accountId: string): Promise<MemberRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(memberColumns)
      .from(clubMembers)
      .innerJoin(accounts, eq(accounts.id, clubMembers.accountId))
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.accountId, accountId)));
    return row;
  }

  // Member and role changes in one club run one at a time, behind a transaction-level advisory lock
  // taken before any role is read (docs/domain/aggregates.md, 동아리 역할과 공연 역할 변경).
  // Row locks alone are not enough: under READ COMMITTED a query that waited on a locked row still
  // misses a member promoted meanwhile, so two hand-overs could both see the same president. After
  // this lock the next query sees every earlier change.
  async lockClubMembers(clubId: string): Promise<void> {
    await this.transactions
      .executor()
      .execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`club_members:${clubId}`}, 0))`);
  }

  // Locks one member's row. 'update' also waits out and then blocks show_staff inserts that point at
  // it, so no show role can be granted to a member while it is being expelled (R4). 'no key update'
  // changes the role and does not block those inserts, whose foreign key check takes FOR KEY SHARE.
  async lockMember(clubId: string, accountId: string, strength: 'update' | 'no key update'): Promise<ClubRole | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ role: clubMembers.role })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.accountId, accountId)))
      .for(strength);
    return row?.role;
  }

  // Returns nothing if the account is already a member: club_members_pkey decides.
  async insertMember(clubId: string, accountId: string, role: ClubRole): Promise<{ createdAt: Date } | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(clubMembers)
      .values({ clubId, accountId, role })
      .onConflictDoNothing({ target: [clubMembers.clubId, clubMembers.accountId] })
      .returning({ createdAt: clubMembers.createdAt });
    return row;
  }

  async insertShowRole(showId: string, clubId: string, accountId: string, role: ShowRole): Promise<void> {
    await this.transactions.executor().insert(showStaff).values({ showId, clubId, accountId, role });
  }

  async updateRole(clubId: string, accountId: string, role: ClubRole): Promise<void> {
    await this.transactions
      .executor()
      .update(clubMembers)
      .set({ role })
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.accountId, accountId)));
  }

  async deleteMember(clubId: string, accountId: string): Promise<void> {
    await this.transactions
      .executor()
      .delete(clubMembers)
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.accountId, accountId)));
  }

  // The club's shows where the account is a lead.
  async ledShows(clubId: string, accountId: string): Promise<string[]> {
    const rows = await this.transactions
      .executor()
      .select({ showId: showStaff.showId })
      .from(showStaff)
      .where(and(eq(showStaff.clubId, clubId), eq(showStaff.accountId, accountId), eq(showStaff.role, 'LEAD')));
    return rows.map((row) => row.showId);
  }

  // The leads of these shows, locked in show then account order (R3, docs/domain/aggregates.md 잠금 순서).
  async lockLeads(showIds: readonly string[]): Promise<{ showId: string; accountId: string }[]> {
    if (showIds.length === 0) return [];
    return this.transactions
      .executor()
      .select({ showId: showStaff.showId, accountId: showStaff.accountId })
      .from(showStaff)
      .where(and(inArray(showStaff.showId, [...showIds]), eq(showStaff.role, 'LEAD')))
      .orderBy(asc(showStaff.showId), asc(showStaff.accountId))
      .for('no key update');
  }

  // Every show role the account holds in the club's shows (R4).
  async deleteShowRoles(clubId: string, accountId: string): Promise<number> {
    const rows = await this.transactions
      .executor()
      .delete(showStaff)
      .where(and(eq(showStaff.clubId, clubId), eq(showStaff.accountId, accountId)))
      .returning({ showId: showStaff.showId });
    return rows.length;
  }
}
