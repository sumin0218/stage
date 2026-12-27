import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { clubs } from './club.schema.js';

export interface ClubSummary {
  clubId: string;
  slug: string;
  name: string;
}

export interface ClubRow extends ClubSummary {
  description: string | null;
  createdAt: Date;
}

const columns = {
  clubId: clubs.id,
  slug: clubs.slug,
  name: clubs.name,
  description: clubs.description,
  createdAt: clubs.createdAt,
};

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

  async find(clubId: string): Promise<ClubRow | undefined> {
    const [row] = await this.transactions.executor().select(columns).from(clubs).where(eq(clubs.id, clubId));
    return row;
  }

  // Returns nothing if the slug is taken. clubs_slug_key decides, so two clubs asking for one slug
  // at once get one club (R6).
  async create(values: { slug: string; name: string; description: string | null }): Promise<ClubRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(clubs)
      .values(values)
      .onConflictDoNothing({ target: clubs.slug })
      .returning(columns);
    return row;
  }
}
