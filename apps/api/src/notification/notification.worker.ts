import { Inject, Injectable, Logger } from '@nestjs/common';
import { describeError } from '../common/describe-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { composeClubApplicationDecided, composeEmailVerification, type Composed } from './domain/mails.js';
import { afterFailure } from './domain/retry.js';
import { MAIL_SENDER, MailSendError, type MailSender } from './mail-sender.js';
import { OutboxRepository, type ClaimedEvent, type OutboxEventKind } from './outbox.repository.js';

// The kinds this worker can send. Others stay PENDING until a worker that knows them runs:
// TICKET_ISSUED is added with the ticket mail (#40).
const composers: Partial<Record<OutboxEventKind, (payload: unknown, now: number) => Composed>> = {
  EMAIL_VERIFICATION: composeEmailVerification,
  CLUB_APPLICATION_DECIDED: composeClubApplicationDecided,
};
const handledKinds = Object.keys(composers) as OutboxEventKind[];

const POLL_INTERVAL_MS = 1000;
export const WORKER_CONCURRENCY = 4;

// UC-28 and the verification mail of UC-01: reads due outbox events and sends their mails.
// Runs only in worker.ts; the API process never calls start().
@Injectable()
export class NotificationWorker {
  private readonly logger = new Logger(NotificationWorker.name);
  private readonly sleepers = new Set<() => void>();
  private loops: Promise<void>[] = [];
  private stopping = false;

  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(MAIL_SENDER) private readonly sender: MailSender,
  ) {}

  // Processes one due event and reports whether there was one. The event's row stays locked while
  // its mail is sent, so another worker skips it (R36). If the worker stops after the send and
  // before the commit, the event stays PENDING and is sent again: SMTP and the database cannot
  // share a transaction (docs/domain/aggregates.md, 알림).
  processNext(): Promise<boolean> {
    return this.transactions.run(async () => {
      const event = await this.outbox.claimNext(handledKinds);
      if (!event) return false;
      await this.process(event);
      return true;
    });
  }

  // Processes events until none is due. Returns how many it processed.
  async drain(): Promise<number> {
    let processed = 0;
    while (await this.processNext()) processed += 1;
    return processed;
  }

  start(concurrency = WORKER_CONCURRENCY) {
    if (this.loops.length > 0) return;
    this.stopping = false;
    this.loops = Array.from({ length: concurrency }, () => this.loop());
    this.logger.log(`Started ${concurrency} loops`);
  }

  // Lets the events in progress finish, then returns.
  async stop() {
    this.stopping = true;
    for (const wake of this.sleepers) wake();
    await Promise.all(this.loops);
    this.loops = [];
  }

  private async process(event: ClaimedEvent) {
    const composed = composers[event.kind]!(event.payload, Date.now());
    if ('skip' in composed) {
      await this.outbox.markFailed(event.id, composed.skip, false);
      this.logger.warn(`Event ${event.id} stopped without sending: ${composed.skip}`);
      return;
    }
    try {
      await this.sender.send(composed.mail, event.id);
    } catch (error) {
      const failure = error instanceof MailSendError ? error : new MailSendError('UNKNOWN', false);
      const next = afterFailure(event.attemptCount + 1, failure.permanent);
      if (next.retry) {
        await this.outbox.markRetry(event.id, failure.code, next.delayMs);
        this.logger.warn(`Event ${event.id} failed with ${failure.code}; retrying in ${next.delayMs / 1000}s`);
      } else {
        await this.outbox.markFailed(event.id, failure.code, true);
        this.logger.error(`Event ${event.id} failed with ${failure.code}; stopped`);
      }
      return;
    }
    await this.outbox.markSent(event.id);
  }

  private async loop() {
    while (!this.stopping) {
      let processed = false;
      try {
        processed = await this.processNext();
      } catch (error) {
        // The transaction rolled back, so the event is still PENDING and is tried on the next poll.
        // No message: a query error's message holds the SQL and its parameters, which include the payload.
        this.logger.error(`Processing failed (${describeError(error)})`);
      }
      if (!processed) await this.sleep(POLL_INTERVAL_MS);
    }
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        this.sleepers.delete(wake);
        resolve();
      };
      const timer = setTimeout(wake, ms);
      this.sleepers.add(wake);
    });
  }
}
