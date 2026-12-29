import { Inject, Injectable } from '@nestjs/common';
import { TransactionService } from '../database/transaction.service.js';
import { visitReferrals } from './stats.schema.js';

@Injectable()
export class VisitReferralRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  // The show and the performer, and nothing about the visitor (R37).
  async insert(showId: string, artistId: string): Promise<void> {
    await this.transactions.executor().insert(visitReferrals).values({ showId, artistId });
  }
}
