import { Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { clubs } from './club.schema.js';

export interface ClubSummary {
  clubId: string;
  slug: string;
  name: string;
}

@Injectable()
export class ClubRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async summaries(clubIds: readonly string[]): Promise<ClubSummary[]> {
    if (clubIds.length === 0) return [];
    return this.transactions
      .executor()
      .select({ clubId: clubs.id, slug: clubs.slug, name: clubs.name })
      .from(clubs)
      .where(inArray(clubs.id, [...clubIds]));
  }
}
