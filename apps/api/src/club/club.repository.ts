import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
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

  async slugTaken(slug: string): Promise<boolean> {
    const rows = await this.transactions.executor().select({ id: clubs.id }).from(clubs).where(eq(clubs.slug, slug));
    return rows.length > 0;
  }

  // Every club, for STAGE admins (UC-30).
  all(): Promise<ClubRow[]> {
    return this.transactions.executor().select(columns).from(clubs).orderBy(asc(clubs.slug));
  }

  // Returns nothing if the slug is taken. clubs_slug_key decides, so two approvals for one slug at
  // once make one club (R6, R43).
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
