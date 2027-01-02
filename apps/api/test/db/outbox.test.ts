// The notification worker against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db).
// The worker commits its own transactions, so these tests cannot roll back. Each test deletes the
// events it made, and the file refuses to run if PENDING events it did not make are already there:
// the worker would send them.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import { Logger } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { requireDatabaseUrl } from '../../src/config.js';
import { DatabaseService } from '../../src/database/database.service.js';
import { outboxEvents } from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import type { MailMessage } from '../../src/notification/domain/mails.js';
import { MAX_ATTEMPTS } from '../../src/notification/domain/retry.js';
import { MailSendError, type MailSender } from '../../src/notification/mail-sender.js';
import { NotificationFacade, type EmailVerificationMailRequest } from '../../src/notification/notification.facade.js';
import { NotificationWorker } from '../../src/notification/notification.worker.js';
import { OutboxRepository } from '../../src/notification/outbox.repository.js';
import { UnconfiguredSmsSender } from '../../src/notification/sms-sender.js';

Logger.overrideLogger(false);

// A second pool stands in for a second worker process.
const databases = [new DatabaseService(requireDatabaseUrl()), new DatabaseService(requireDatabaseUrl())];
const [transactions, otherTransactions] = databases.map((database) => new TransactionService(database));
const db = databases[0].db!;
const facade = new NotificationFacade(transactions, new OutboxRepository(transactions), new UnconfiguredSmsSender());
after(() => Promise.all(databases.map((database) => database.onModuleDestroy())));

const created: string[] = [];

before(async () => {
  const [{ pending }] = await db
    .select({ pending: sql<number>`count(*)::int` })
    .from(outboxEvents)
    .where(eq(outboxEvents.status, 'PENDING'));
  if (pending > 0) throw new Error(`${pending} PENDING outbox events exist. Run test:db against an isolated database.`);
});

afterEach(async () => {
  if (created.length > 0) await db.delete(outboxEvents).where(inArray(outboxEvents.id, created.splice(0)));
});

class Rollback extends Error {}

class FakeSender implements MailSender {
  readonly sent: string[] = [];

  constructor(private readonly before: (eventId: string) => Promise<void> = async () => {}) {}

  async send(_message: MailMessage, idempotencyKey: string) {
    await this.before(idempotencyKey);
    this.sent.push(idempotencyKey);
  }
}

const failing = (code: string, permanent: boolean) => new FakeSender(async () => {
  throw new MailSendError(code, permanent);
});

function workerWith(sender: MailSender, tx = transactions) {
  return new NotificationWorker(tx, new OutboxRepository(tx), sender);
}

function request(overrides: Partial<EmailVerificationMailRequest> = {}): EmailVerificationMailRequest {
  return {
    to: `outbox-${randomBytes(4).toString('hex')}@example.com`,
    verificationCode: '123456',
    purpose: 'ACCOUNT',
    expiresAt: new Date(Date.now() + 10 * 60_000),
    ...overrides,
  };
}

async function enqueue(overrides: Partial<EmailVerificationMailRequest> = {}) {
  const id = await transactions.run(() => facade.requestEmailVerificationMail(request(overrides)));
  created.push(id);
  return id;
}

async function event(id: string) {
  const [row] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, id));
  return row;
}

// Makes an event that waits for a retry due now.
async function makeDue(id: string) {
  await db.update(outboxEvents).set({ nextAttemptAt: sql`statement_timestamp()` }).where(eq(outboxEvents.id, id));
}

test('the event commits or rolls back with the request that caused it (R35)', async () => {
  let id = '';
  await assert.rejects(
    transactions.run(async () => {
      id = await facade.requestEmailVerificationMail(request());
      assert.ok(await event(id) === undefined, 'not visible to other connections before commit');
      throw new Rollback();
    }),
    Rollback,
  );
  assert.equal(await event(id), undefined);
  await assert.rejects(facade.requestEmailVerificationMail(request()), /inside run\(\)/);
});

test('a sent event is marked SENT, loses its payload and is not sent again (R36)', async () => {
  const id = await enqueue();
  assert.equal((await event(id)).status, 'PENDING');
  const sender = new FakeSender();
  const worker = workerWith(sender);
  // One event at a time, so a worker that claimed a completed event fails here instead of looping.
  assert.equal(await worker.processNext(), true);
  const row = await event(id);
  assert.deepEqual([row.status, row.payload, row.attemptCount, row.lastErrorCode], ['SENT', null, 0, null]);
  assert.ok(row.processedAt);
  assert.equal(await worker.processNext(), false);
  assert.deepEqual(sender.sent, [id]);
});

test('a completed event is never marked again (R36)', async () => {
  const id = await enqueue();
  assert.equal(await workerWith(new FakeSender()).drain(), 1);
  const sent = await event(id);
  const outbox = new OutboxRepository(transactions);
  const marked = await transactions.run(async () => [
    await outbox.markSent(id),
    await outbox.markRetry(id, 'SMTP_451', 30_000),
    await outbox.markFailed(id, 'SMTP_550', true),
  ]);
  assert.deepEqual(marked, [false, false, false]);
  assert.deepEqual(await event(id), sent);
});

test('a failed send waits 30 seconds with its payload, then is sent', async () => {
  const id = await enqueue();
  assert.equal(await workerWith(failing('SMTP_451', false)).drain(), 1);
  const [row] = await db
    .select({
      status: outboxEvents.status,
      payload: outboxEvents.payload,
      attemptCount: outboxEvents.attemptCount,
      lastErrorCode: outboxEvents.lastErrorCode,
      wait: sql<number>`extract(epoch from ${outboxEvents.nextAttemptAt} - statement_timestamp())::float`,
    })
    .from(outboxEvents)
    .where(eq(outboxEvents.id, id));
  assert.deepEqual([row.status, row.attemptCount, row.lastErrorCode], ['PENDING', 1, 'SMTP_451']);
  assert.ok(row.payload);
  assert.ok(row.wait > 25 && row.wait <= 30, `waits ${row.wait} s`);

  const sender = new FakeSender();
  assert.equal(await workerWith(sender).drain(), 0, 'not due yet');
  await makeDue(id);
  assert.equal(await workerWith(sender).drain(), 1);
  const sent = await event(id);
  assert.deepEqual([sent.status, sent.attemptCount, sent.lastErrorCode], ['SENT', 1, 'SMTP_451']);
  assert.deepEqual(sender.sent, [id]);
});

test('the eighth failure stops the event as FAILED and clears its payload', async () => {
  const id = await enqueue();
  await db.update(outboxEvents).set({ attemptCount: MAX_ATTEMPTS - 1 }).where(eq(outboxEvents.id, id));
  assert.equal(await workerWith(failing('ECONNECTION', false)).drain(), 1);
  const row = await event(id);
  assert.deepEqual([row.status, row.payload, row.attemptCount, row.lastErrorCode], ['FAILED', null, 8, 'ECONNECTION']);
  assert.ok(row.processedAt);
});

test('a permanent failure stops at once', async () => {
  const id = await enqueue();
  assert.equal(await workerWith(failing('SMTP_550', true)).drain(), 1);
  const row = await event(id);
  assert.deepEqual([row.status, row.payload, row.attemptCount, row.lastErrorCode], ['FAILED', null, 1, 'SMTP_550']);
});

test('an expired verification code is not sent', async () => {
  const id = await enqueue({ expiresAt: new Date(Date.now() - 1000) });
  const sender = new FakeSender();
  assert.equal(await workerWith(sender).drain(), 1);
  const row = await event(id);
  assert.deepEqual([row.status, row.payload, row.attemptCount, row.lastErrorCode], ['FAILED', null, 0, 'EXPIRED']);
  assert.deepEqual(sender.sent, []);
});

test('an event another worker is sending is skipped, not sent twice (R36)', async () => {
  const id = await enqueue();
  let sending!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => { sending = resolve; });
  const held = new Promise<void>((resolve) => { release = resolve; });
  const first = new FakeSender(async () => {
    sending();
    await held;
  });
  const second = new FakeSender();

  const firstRun = workerWith(first).processNext();
  await started;
  // The first worker holds the row lock while it sends. Without SKIP LOCKED the second would wait for it.
  const secondRun = workerWith(second, otherTransactions).drain();
  const outcome = await Promise.race([secondRun, new Promise((resolve) => setTimeout(resolve, 2000, 'waited'))]);
  release();
  await secondRun;
  assert.equal(outcome, 0, 'the second worker skips the locked event instead of waiting for it');
  assert.equal(await firstRun, true);
  assert.equal((await event(id)).status, 'SENT');
  assert.deepEqual([first.sent, second.sent], [[id], []]);
});

test('two workers send each of 40 events exactly once', async () => {
  const ids: string[] = [];
  for (let i = 0; i < 40; i += 1) ids.push(await enqueue());
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
  const senders = [new FakeSender(pause), new FakeSender(pause)];
  const processed = await Promise.all([
    workerWith(senders[0]).drain(),
    workerWith(senders[1], otherTransactions).drain(),
  ]);
  assert.equal(processed[0] + processed[1], 40);
  const sent = senders.flatMap((sender) => sender.sent);
  assert.equal(sent.length, 40, 'no event sent twice');
  assert.deepEqual(new Set(sent), new Set(ids));
  assert.ok(senders.every((sender) => sender.sent.length > 0), `split ${processed.join(' / ')}`);
  const statuses = await db.select({ status: outboxEvents.status }).from(outboxEvents).where(inArray(outboxEvents.id, ids));
  assert.ok(statuses.every((row) => row.status === 'SENT'));
});

test('kinds this worker cannot send stay PENDING', async () => {
  const id = await transactions.run(() => new OutboxRepository(transactions).add('TICKET_ISSUED', { ticketId: 'x' }));
  created.push(id);
  assert.equal(await workerWith(new FakeSender()).drain(), 0);
  assert.equal((await event(id)).status, 'PENDING');
});

test('a started worker sends due events and stops after the one in progress', async () => {
  const id = await enqueue();
  const sender = new FakeSender();
  const worker = workerWith(sender);
  worker.start(2);
  const deadline = Date.now() + 5000;
  while (sender.sent.length === 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
  await worker.stop();
  assert.deepEqual(sender.sent, [id]);
  assert.equal((await event(id)).status, 'SENT');
});
