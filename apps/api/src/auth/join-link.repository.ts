import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { accounts, clubJoinLinks } from './auth.schema.js';

export interface JoinLinkRow {
  joinLinkId: string;
  createdAt: Date;
  createdBy: { accountId: string; name: string };
}

// Club join links (UC-29). auth owns them with the members they let in (docs/architecture/contexts.md,
// 경계를 정한 곳 1). Rows are found by the SHA-256 of the token and are never deleted.
@Injectable()
export class JoinLinkRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  // The link that is on, with the officer who made it.
  async live(clubId: string): Promise<JoinLinkRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({
        joinLinkId: clubJoinLinks.id,
        createdAt: clubJoinLinks.createdAt,
        accountId: accounts.id,
        name: accounts.name,
      })
      .from(clubJoinLinks)
      .innerJoin(accounts, eq(accounts.id, clubJoinLinks.createdByAccountId))
      .where(and(eq(clubJoinLinks.clubId, clubId), isNull(clubJoinLinks.disabledAt)));
    return row && { joinLinkId: row.joinLinkId, createdAt: row.createdAt, createdBy: { accountId: row.accountId, name: row.name } };
  }

  async insert(clubId: string, createdByAccountId: string, tokenHash: string): Promise<void> {
    await this.transactions.executor().insert(clubJoinLinks).values({ clubId, createdByAccountId, tokenHash });
  }

  // Turns the live link off. False when no link was on.
  async disableLive(clubId: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .update(clubJoinLinks)
      .set({ disabledAt: sql`statement_timestamp()` })
      .where(and(eq(clubJoinLinks.clubId, clubId), isNull(clubJoinLinks.disabledAt)))
      .returning({ id: clubJoinLinks.id });
    return rows.length > 0;
  }

  async findByTokenHash(tokenHash: string): Promise<{ clubId: string; disabled: boolean } | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ clubId: clubJoinLinks.clubId, disabledAt: clubJoinLinks.disabledAt })
      .from(clubJoinLinks)
      .where(eq(clubJoinLinks.tokenHash, tokenHash));
    return row && { clubId: row.clubId, disabled: row.disabledAt !== null };
  }
}
