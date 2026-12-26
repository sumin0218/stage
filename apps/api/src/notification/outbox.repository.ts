import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { TransactionService } from '../database/transaction.service.js';
import { outboxEventKind, outboxEvents } from './notification.schema.js';

export type OutboxEventKind = (typeof outboxEventKind.enumValues)[number];

export interface ClaimedEvent {
  id: string;
  kind: OutboxEventKind;
  payload: unknown;
  attemptCount: number;
}

const due = sql`statement_timestamp()`;

@Injectable()
export class OutboxRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async add(kind: OutboxEventKind, payload: unknown): Promise<string> {
    const [row] = await this.transactions
      .executor()
      .insert(outboxEvents)
      .values({ kind, payload })
      .returning({ id: outboxEvents.id });
    return row.id;
  }

  // The oldest due event of these kinds, locked until the transaction ends. SKIP LOCKED passes over
  // an event another worker holds, so two workers never process the same event (R36).
  async claimNext(kinds: OutboxEventKind[]): Promise<ClaimedEvent | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({
        id: outboxEvents.id,
        kind: outboxEvents.kind,
        payload: outboxEvents.payload,
        attemptCount: outboxEvents.attemptCount,
      })
      .from(outboxEvents)
      .where(and(
        eq(outboxEvents.status, 'PENDING'),
        lte(outboxEvents.nextAttemptAt, due),
        inArray(outboxEvents.kind, kinds),
      ))
      .orderBy(asc(outboxEvents.nextAttemptAt))
      .limit(1)
      .for('update', { skipLocked: true });
    return row;
  }

  // Every update below applies only while the event is PENDING, so a completed event is never
  // marked again (R36). Leaving PENDING clears the payload: no address or code stays behind.
  async markSent(id: string): Promise<boolean> {
    return this.update(id, { status: 'SENT', payload: null, processedAt: due });
  }

  async markRetry(id: string, errorCode: string, delayMs: number): Promise<boolean> {
    return this.update(id, {
      attemptCount: sql`${outboxEvents.attemptCount} + 1`,
      nextAttemptAt: sql`statement_timestamp() + make_interval(secs => ${delayMs / 1000})`,
      lastErrorCode: errorCode,
    });
  }

  // attempted is false when the event stops without a send, as for an expired verification code.
  async markFailed(id: string, errorCode: string, attempted: boolean): Promise<boolean> {
    return this.update(id, {
      status: 'FAILED',
      payload: null,
      processedAt: due,
      lastErrorCode: errorCode,
      ...(attempted ? { attemptCount: sql`${outboxEvents.attemptCount} + 1` } : {}),
    });
  }

  private async update(id: string, values: PgUpdateSetSource<typeof outboxEvents>): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .update(outboxEvents)
      .set(values)
      .where(and(eq(outboxEvents.id, id), eq(outboxEvents.status, 'PENDING')))
      .returning({ id: outboxEvents.id });
    return rows.length === 1;
  }
}
