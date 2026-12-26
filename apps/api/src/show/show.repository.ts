import { Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { shows, showStatus } from './show.schema.js';

export type ShowStatus = (typeof showStatus.enumValues)[number];

export interface ShowSummary {
  showId: string;
  clubId: string;
  slug: string;
  name: string;
  status: ShowStatus;
  startsAt: Date | null;
}

@Injectable()
export class ShowRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async summaries(showIds: readonly string[]): Promise<ShowSummary[]> {
    if (showIds.length === 0) return [];
    return this.transactions
      .executor()
      .select({
        showId: shows.id,
        clubId: shows.clubId,
        slug: shows.slug,
        name: shows.name,
        status: shows.status,
        startsAt: shows.startsAt,
      })
      .from(shows)
      .where(inArray(shows.id, [...showIds]));
  }
}
