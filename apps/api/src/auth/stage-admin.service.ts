import { Inject, Injectable } from '@nestjs/common';
import { TransactionService } from '../database/transaction.service.js';
import { AccountRepository } from './account.repository.js';
import { StageAdminRepository } from './stage-admin.repository.js';

export type StageAdminChange =
  | { kind: 'changed'; accountId: string }
  | { kind: 'unchanged'; accountId: string }
  | { kind: 'no-account' };

// Naming and removing STAGE admins (D14). Called only by src/cli/stage-admin.ts, which runs on the
// server: an API route that names admins would itself become the strongest right
// (docs/adr/0008-club-registration.md).
@Injectable()
export class StageAdminService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(StageAdminRepository) private readonly admins: StageAdminRepository,
  ) {}

  grant(email: string): Promise<StageAdminChange> {
    return this.change(email, (accountId) => this.admins.grant(accountId));
  }

  revoke(email: string): Promise<StageAdminChange> {
    return this.change(email, (accountId) => this.admins.revoke(accountId));
  }

  private change(email: string, apply: (accountId: string) => Promise<boolean>): Promise<StageAdminChange> {
    return this.transactions.run(async () => {
      const account = await this.accounts.findByEmail(email);
      if (!account) return { kind: 'no-account' };
      const changed = await apply(account.accountId);
      return { kind: changed ? 'changed' : 'unchanged', accountId: account.accountId };
    });
  }
}
