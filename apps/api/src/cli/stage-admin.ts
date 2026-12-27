import 'reflect-metadata';
import { AccountRepository } from '../auth/account.repository.js';
import { StageAdminRepository } from '../auth/stage-admin.repository.js';
import { StageAdminService } from '../auth/stage-admin.service.js';
import { describeError } from '../common/describe-error.js';
import { requireDatabaseUrl } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { TransactionService } from '../database/transaction.service.js';

// Names or removes a STAGE admin (D14): pnpm --filter @stage/api admin:grant <email>, admin:revoke <email>.
// Runs on the server with DATABASE_URL. The email is never printed: output and logs name the account id
// only (docs/operations/README.md).
const usage = 'Usage: stage-admin grant|revoke <email>';
const messages = {
  grant: { changed: 'is now a STAGE admin', unchanged: 'was already a STAGE admin' },
  revoke: { changed: 'is no longer a STAGE admin', unchanged: 'was not a STAGE admin' },
};

async function main([command, rawEmail]: string[]): Promise<number> {
  if ((command !== 'grant' && command !== 'revoke') || !rawEmail) {
    console.error(usage);
    return 2;
  }
  const email = rawEmail.trim().toLowerCase();
  let url: string;
  try {
    url = requireDatabaseUrl();
  } catch (error) {
    // Fixed messages that name the missing or malformed variables, never their values.
    console.error(error instanceof Error ? error.message : usage);
    return 1;
  }
  const database = new DatabaseService(url);
  try {
    const transactions = new TransactionService(database);
    const service = new StageAdminService(
      transactions,
      new AccountRepository(transactions),
      new StageAdminRepository(transactions),
    );
    const result = command === 'grant' ? await service.grant(email) : await service.revoke(email);
    if (result.kind === 'no-account') {
      console.error('No account has that email. Make the account in the studio first.');
      return 1;
    }
    console.log(`Account ${result.accountId} ${messages[command][result.kind]}.`);
    return 0;
  } finally {
    await database.onModuleDestroy();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    // Driver messages can quote the query and its email, so only class names and codes are printed.
    console.error(`stage-admin failed: ${describeError(error)}`);
    process.exitCode = 1;
  },
);
