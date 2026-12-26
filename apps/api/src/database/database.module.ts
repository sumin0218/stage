import { Global, Module } from '@nestjs/common';
import { readConfig } from '../config.js';
import { DatabaseService } from './database.service.js';
import { TransactionService } from './transaction.service.js';

// The pool and the transaction helper, shared by every context module.
@Global()
@Module({
  providers: [
    { provide: DatabaseService, useFactory: () => new DatabaseService(readConfig().DATABASE_URL) },
    TransactionService,
  ],
  exports: [DatabaseService, TransactionService],
})
export class DatabaseModule {}
