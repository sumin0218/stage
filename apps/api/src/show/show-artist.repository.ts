import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { foreignKeyViolation, violation } from '../database/constraint.js';
import { TransactionService } from '../database/transaction.service.js';
import { lineupOrder, type LineupRow } from './domain/show-artists.js';
import { showArtists } from './show.schema.js';

// A show's lineup (D27, R50). Writes run after ShowRepository.lock, so lineup changes of one show run
// one at a time and positions stay 0, 1, 2….
@Injectable()
export class ShowArtistRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  // The artist ids of the lineup, in order.
  async lineup(showId: string): Promise<string[]> {
    const rows: LineupRow[] = await this.transactions
      .executor()
      .select({ artistId: showArtists.artistId, position: showArtists.position, createdAt: showArtists.createdAt })
      .from(showArtists)
      .where(eq(showArtists.showId, showId));
    return lineupOrder(rows);
  }

  async has(showId: string, artistId: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .select({ artistId: showArtists.artistId })
      .from(showArtists)
      .where(and(eq(showArtists.showId, showId), eq(showArtists.artistId, artistId)));
    return rows.length > 0;
  }

  // The shows whose lineups hold any of the artists.
  async showsOf(artistIds: readonly string[]): Promise<string[]> {
    if (artistIds.length === 0) return [];
    const rows = await this.transactions
      .executor()
      .selectDistinct({ showId: showArtists.showId })
      .from(showArtists)
      .where(inArray(showArtists.artistId, [...artistIds]));
    return rows.map((row) => row.showId);
  }

  // Puts the artist last. An artist already in the lineup keeps its place: show_artists_pkey decides,
  // and the answer is false. 'gone' when the artist was deleted after the caller read it: the foreign
  // key to artists (id, club_id) refuses the row (R7, R50). Call after ShowRepository.lock.
  async append(showId: string, clubId: string, artistId: string): Promise<boolean | 'gone'> {
    try {
      const rows = await this.transactions.savepoint(() =>
        this.transactions
          .executor()
          .insert(showArtists)
          .values({
            showId,
            clubId,
            artistId,
            position: sql`(SELECT coalesce(max(${showArtists.position}) + 1, 0) FROM ${showArtists} WHERE ${showArtists.showId} = ${showId})`,
          })
          .onConflictDoNothing({ target: [showArtists.showId, showArtists.artistId] })
          .returning({ artistId: showArtists.artistId }),
      );
      return rows.length > 0;
    } catch (error) {
      if (violation(error)?.code === foreignKeyViolation) return 'gone';
      throw error;
    }
  }

  // False if the artist was not in the lineup. Call after ShowRepository.lock.
  async remove(showId: string, artistId: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .delete(showArtists)
      .where(and(eq(showArtists.showId, showId), eq(showArtists.artistId, artistId)))
      .returning({ artistId: showArtists.artistId });
    return rows.length > 0;
  }

  // Gives the artists positions 0, 1, 2… in the order given. The ids are the whole lineup. Call after
  // ShowRepository.lock.
  async order(showId: string, artistIds: readonly string[]): Promise<void> {
    for (const [position, artistId] of artistIds.entries()) {
      await this.transactions
        .executor()
        .update(showArtists)
        .set({ position })
        .where(and(eq(showArtists.showId, showId), eq(showArtists.artistId, artistId)));
    }
  }
}
