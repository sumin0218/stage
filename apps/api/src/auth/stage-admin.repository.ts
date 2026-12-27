import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { stageAdmins } from './auth.schema.js';

// STAGE admins (D14). Only the admin:grant and admin:revoke commands write here; no route does.
@Injectable()
export class StageAdminRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async isAdmin(accountId: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .select({ accountId: stageAdmins.accountId })
      .from(stageAdmins)
      .where(eq(stageAdmins.accountId, accountId));
    return rows.length > 0;
  }

  // False if the account was already an admin.
  async grant(accountId: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .insert(stageAdmins)
      .values({ accountId })
      .onConflictDoNothing({ target: stageAdmins.accountId })
      .returning({ accountId: stageAdmins.accountId });
    return rows.length > 0;
  }

  // False if the account was not an admin.
  async revoke(accountId: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .delete(stageAdmins)
      .where(eq(stageAdmins.accountId, accountId))
      .returning({ accountId: stageAdmins.accountId });
    return rows.length > 0;
  }
}
