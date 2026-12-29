import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { TransactionService } from '../database/transaction.service.js';
import { describeError } from './describe-error.js';

// Events a context sends against the arrows of the dependency graph, after its transaction commits
// (docs/architecture/contexts.md, 의존 방향). They only start work that resynchronizes if missed:
// a listener that is down misses nothing it cannot read back from the database.
export type CommitEvent = {
  kind: 'CUE_SHEET_CHANGED';
  showId: string;
  // The version the save committed (R14).
  cueSheetVersion: number;
};

export type CommitListener = (event: CommitEvent) => void | Promise<void>;

// One API server delivers to its own listeners. Delivery across servers is #55.
@Injectable()
export class CommitEvents {
  private readonly logger = new Logger(CommitEvents.name);
  private readonly listeners = new Set<CommitListener>();

  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  // Delivers event once the open transaction commits, and drops it if the transaction rolls back.
  publish(event: CommitEvent): void {
    this.transactions.afterCommit(() => this.deliver(event));
  }

  // Returns the function that removes the listener.
  subscribe(listener: CommitListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // A listener's failure is logged and does not reach the request, whose transaction has committed.
  private deliver(event: CommitEvent): void {
    for (const listener of this.listeners) {
      try {
        void Promise.resolve(listener(event)).catch((error: unknown) => this.failed(event, error));
      } catch (error) {
        this.failed(event, error);
      }
    }
  }

  private failed(event: CommitEvent, error: unknown): void {
    this.logger.error(`commit event ${event.kind} listener failed: ${describeError(error)}`);
  }
}

@Global()
@Module({ providers: [CommitEvents], exports: [CommitEvents] })
export class CommitEventsModule {}
