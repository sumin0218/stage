import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService, type Database } from './database.service.js';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Transaction;

// The open transaction or savepoint, and what runs once the outermost transaction commits.
interface Scope {
  tx: Transaction;
  afterCommit: (() => void)[];
}

// One request is one transaction (docs/architecture/contexts.md, 호출 규칙).
// The service that takes the request opens it with run(). Repositories and the facades it calls
// query through executor(), so they join that transaction without passing it around.
@Injectable()
export class TransactionService {
  private readonly current = new AsyncLocalStorage<Scope>();

  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  // Opens a transaction around work, or joins the one this call already runs in.
  // If work throws, everything since the outermost run() is rolled back and the error is rethrown.
  // After the outermost run() commits, the afterCommit() callbacks run in the order they were given.
  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.current.getStore()) return work();
    const afterCommit: (() => void)[] = [];
    const result = await this.database.connection().transaction((tx) => this.current.run({ tx, afterCommit }, work));
    for (const callback of afterCommit) callback();
    return result;
  }

  // Runs work in a savepoint of the open transaction. If work throws, only the savepoint is undone
  // and the error is rethrown, so the caller can handle it and go on
  // (docs/domain/aggregates.md, 마지막 한 장 경합 step 6). The afterCommit() callbacks given inside a
  // savepoint that is undone are dropped with it.
  async savepoint<T>(work: () => Promise<T>): Promise<T> {
    const scope = this.current.getStore();
    if (!scope) throw new Error('savepoint() must be called inside run()');
    const afterCommit: (() => void)[] = [];
    const result = await scope.tx.transaction((sp) => this.current.run({ tx: sp, afterCommit }, work));
    scope.afterCommit.push(...afterCommit);
    return result;
  }

  // Runs callback once the open transaction has committed, and never if it rolls back. It runs before
  // run() returns, so it must not throw: the transaction has already committed by then
  // (docs/architecture/contexts.md, 의존 방향).
  afterCommit(callback: () => void): void {
    const scope = this.current.getStore();
    if (!scope) throw new Error('afterCommit() must be called inside run()');
    scope.afterCommit.push(callback);
  }

  // The open transaction, or the pool for a read that needs no transaction.
  executor(): Executor {
    return this.current.getStore()?.tx ?? this.database.connection();
  }

  get active(): boolean {
    return this.current.getStore() !== undefined;
  }
}
