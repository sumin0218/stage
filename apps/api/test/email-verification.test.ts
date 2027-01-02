// The school email request without a database: one request is one transaction (apps/api/AGENTS.md),
// so the school lookup runs inside the transaction that starts the verification (R61). The DB tests
// cannot see this, since every request there joins the test's own transaction.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EmailVerificationService } from '../src/auth/email-verification.service.js';
import type { AccountRepository } from '../src/auth/account.repository.js';
import type { VerificationRepository } from '../src/auth/verification.repository.js';
import { AppError } from '../src/common/app-error.js';
import type { TransactionService } from '../src/database/transaction.service.js';
import type { NotificationFacade } from '../src/notification/notification.facade.js';
import type { SchoolFacade } from '../src/school/school.facade.js';

// Counts the outermost transactions, and joins an open one the way TransactionService.run() does.
class CountingTransactions {
  active = false;
  opened = 0;
  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active) return work();
    this.opened += 1;
    this.active = true;
    try {
      return await work();
    } finally {
      this.active = false;
    }
  }
}

function service(listed: boolean) {
  const transactions = new CountingTransactions();
  const lookups: boolean[] = [];
  const schools = {
    isListedSchoolEmail: async () => {
      lookups.push(transactions.active);
      return listed;
    },
  };
  const verifications = {
    lockEmail: async () => {},
    recentRequests: async () => ({ now: new Date('2027-01-02T00:00:00Z'), times: [] }),
    expireOpen: async () => {},
    create: async () => ({ id: '01a2d4f8-c6f8-767e-b188-e2424f0c7567', expiresAt: new Date('2027-01-02T00:10:00Z') }),
  };
  const notification = { requestEmailVerificationMail: async () => {} };
  const verification = new EmailVerificationService(
    transactions as unknown as TransactionService,
    verifications as unknown as VerificationRepository,
    {} as AccountRepository,
    notification as unknown as NotificationFacade,
    schools as unknown as SchoolFacade,
  );
  return { verification, transactions, lookups };
}

test('a school email request looks up the school list inside its one transaction', async () => {
  const { verification, transactions, lookups } = service(true);
  const started = await verification.requestForSchool('uc30@khu.ac.kr');
  assert.equal(started.verificationId, '01a2d4f8-c6f8-767e-b188-e2424f0c7567');
  assert.deepEqual(lookups, [true]);
  assert.equal(transactions.opened, 1);
});

test('an email of no listed school is NOT_SCHOOL_EMAIL from that same transaction', async () => {
  const { verification, transactions, lookups } = service(false);
  await assert.rejects(verification.requestForSchool('uc30@gmail.com'), (error: unknown) => error instanceof AppError && error.code === 'NOT_SCHOOL_EMAIL');
  assert.deepEqual(lookups, [true]);
  assert.equal(transactions.opened, 1);
});
