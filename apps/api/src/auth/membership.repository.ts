import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { clubMembers, clubRole, showRole, showStaff } from './auth.schema.js';

export type ClubRole = (typeof clubRole.enumValues)[number];
export type ShowRole = (typeof showRole.enumValues)[number];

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
}
