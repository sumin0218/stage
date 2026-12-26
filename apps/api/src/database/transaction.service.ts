import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService, type Database } from './database.service.js';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Transaction;

// One request is one transaction (docs/architecture/contexts.md, 호출 규칙).
// The service that takes the request opens it with run(). Repositories and the facades it calls
// query through executor(), so they join that transaction without passing it around.
@Injectable()
export class TransactionService {
  private readonly current = new AsyncLocalStorage<Transaction>();

  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  // Opens a transaction around work, or joins the one this call already runs in.
  // If work throws, everything since the outermost run() is rolled back and the error is rethrown.
  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.current.getStore()) return work();
    return this.database.connection().transaction((tx) => this.current.run(tx, work));
  }

  // Runs work in a savepoint of the open transaction. If work throws, only the savepoint is undone
  // and the error is rethrown, so the caller can handle it and go on
  // (docs/domain/aggregates.md, 마지막 한 장 경합 step 6).
  savepoint<T>(work: () => Promise<T>): Promise<T> {
    const tx = this.current.getStore();
    if (!tx) throw new Error('savepoint() must be called inside run()');
    return tx.transaction((sp) => this.current.run(sp, work));
  }

  // The open transaction, or the pool for a read that needs no transaction.
  executor(): Executor {
    return this.current.getStore() ?? this.database.connection();
  }

  get active(): boolean {
    return this.current.getStore() !== undefined;
  }
}
