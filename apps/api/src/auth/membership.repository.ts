import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { affiliationOf, type StoredAffiliation } from './account.repository.js';
import { accounts, clubMembers, clubRole, showParticipants, showRole } from './auth.schema.js';
import type { ParticipantRole } from './domain/show-roles.js';

export type ClubRole = (typeof clubRole.enumValues)[number];
export type ShowRole = (typeof showRole.enumValues)[number];

export interface MemberRow {
  accountId: string;
  email: string;
  name: string;
  photoKey: string | null;
  // 학교 소속, which only members of the same club read (R51).
  school: StoredAffiliation | null;
  role: ClubRole;
  createdAt: Date;
}

const memberColumns = {
  accountId: clubMembers.accountId,
  email: accounts.email,
  name: accounts.name,
  photoKey: accounts.photoKey,
  campusId: accounts.campusId,
  department: accounts.department,
  admissionYear: accounts.admissionYear,
  role: clubMembers.role,
  createdAt: clubMembers.createdAt,
};

// Club memberships and show roles. auth owns club_members and show_participants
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
      .select({ showId: showParticipants.showId, clubId: showParticipants.clubId, role: showParticipants.role })
      .from(showParticipants)
      .where(eq(showParticipants.accountId, accountId));
  }

  // The account's roles in one show. Roles in other shows are left out.
  async rolesInShow(showId: string, accountId: string): Promise<ShowRole[]> {
    const rows = await this.transactions
      .executor()
      .select({ role: showParticipants.role })
      .from(showParticipants)
      .where(and(eq(showParticipants.showId, showId), eq(showParticipants.accountId, accountId)));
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

  async members(clubId: string): Promise<MemberRow[]> {
    const rows = await this.transactions
      .executor()
      .select(memberColumns)
      .from(clubMembers)
      .innerJoin(accounts, eq(accounts.id, clubMembers.accountId))
      .where(eq(clubMembers.clubId, clubId));
    return rows.map(affiliationOf);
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
    return row && affiliationOf(row);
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

  // Locks one member's row. 'update' also waits out and then blocks show_participants inserts that point at
  // it, so no show role can be granted to a member while it is being expelled (R4). 'no key update'
  // changes the role and does not block those inserts, whose foreign key check takes FOR KEY SHARE.
  // 'key share' is that foreign key lock taken ahead: linking an artist to the member waits out an
  // expel and then holds it off, but lets role changes through (R41, docs/architecture/erd.md).
  async lockMember(
    clubId: string,
    accountId: string,
    strength: 'update' | 'no key update' | 'key share',
  ): Promise<ClubRole | undefined> {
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

  // A role the account already holds in the show stays as it is: show_participants_pkey decides.
  // A second lead is refused by show_participants_show_id_key (R3).
  async insertShowRole(showId: string, clubId: string, accountId: string, role: ShowRole): Promise<void> {
    await this.transactions
      .executor()
      .insert(showParticipants)
      .values({ showId, clubId, accountId, role })
      .onConflictDoNothing({ target: [showParticipants.showId, showParticipants.accountId, showParticipants.role] });
  }

  async deleteShowRole(showId: string, accountId: string, role: ShowRole): Promise<void> {
    await this.transactions
      .executor()
      .delete(showParticipants)
      .where(and(eq(showParticipants.showId, showId), eq(showParticipants.accountId, accountId), eq(showParticipants.role, role)));
  }

  // The club that runs the show, read from its lead row: every show has exactly one (R3), so no lead
  // means no show. auth answers show participant routes without calling show
  // (docs/architecture/contexts.md, 유스케이스 배정).
  async clubOfShow(showId: string): Promise<{ clubId: string; leadId: string } | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ clubId: showParticipants.clubId, leadId: showParticipants.accountId })
      .from(showParticipants)
      .where(and(eq(showParticipants.showId, showId), eq(showParticipants.role, 'LEAD')));
    return row;
  }

  // Every role stored in the show, one row per role.
  participantRoles(showId: string): Promise<ParticipantRole[]> {
    return this.transactions
      .executor()
      .select({ accountId: showParticipants.accountId, role: showParticipants.role })
      .from(showParticipants)
      .where(eq(showParticipants.showId, showId));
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
      .select({ showId: showParticipants.showId })
      .from(showParticipants)
      .where(and(eq(showParticipants.clubId, clubId), eq(showParticipants.accountId, accountId), eq(showParticipants.role, 'LEAD')));
    return rows.map((row) => row.showId);
  }

  // Every show role the account holds in the club's shows (R4).
  async deleteShowRoles(clubId: string, accountId: string): Promise<number> {
    const rows = await this.transactions
      .executor()
      .delete(showParticipants)
      .where(and(eq(showParticipants.clubId, clubId), eq(showParticipants.accountId, accountId)))
      .returning({ showId: showParticipants.showId });
    return rows.length;
  }
}
