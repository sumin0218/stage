import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { showPublishFields } from './domain/publish.js';
import type { SetlistRow } from './domain/show-page.js';
import type { ShowPatch, TicketingModeName, UpdateGuard } from './domain/show-update.js';
import { appearances, cueSheets, segments, showPhotos, shows, showStatus } from './show.schema.js';

export type ShowStatus = (typeof showStatus.enumValues)[number];

export interface ShowSummary {
  showId: string;
  clubId: string;
  slug: string;
  name: string;
  status: ShowStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  ticketingMode: TicketingModeName;
  venueName: string | null;
  accentColor: string | null;
}

export interface ShowRow extends ShowSummary {
  venueLocation: string | null;
  venueGuide: string | null;
  posterKey: string | null;
  posterColor: string | null;
  theme: 'UNDERGROUND';
  description: string | null;
  notice: string | null;
  publishedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const columns = {
  showId: shows.id,
  clubId: shows.clubId,
  slug: shows.slug,
  name: shows.name,
  status: shows.status,
  ticketingMode: shows.ticketingMode,
  startsAt: shows.startsAt,
  endsAt: shows.endsAt,
  venueName: shows.venueName,
  venueLocation: shows.venueLocation,
  venueGuide: shows.venueGuide,
  posterKey: shows.posterKey,
  posterColor: shows.posterColor,
  theme: shows.theme,
  accentColor: shows.accentColor,
  description: shows.description,
  notice: shows.notice,
  publishedAt: shows.publishedAt,
  endedAt: shows.endedAt,
  createdAt: shows.createdAt,
  updatedAt: shows.updatedAt,
};

export interface ShowPhotoRow {
  photoId: string;
  objectKey: string;
  position: number;
}

export interface NewShow {
  slug: string;
  name: string;
  ticketingMode: TicketingModeName;
  startsAt: Date | null;
  endsAt: Date | null;
  venueName: string | null;
  venueLocation: string | null;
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
        endsAt: shows.endsAt,
        ticketingMode: shows.ticketingMode,
        venueName: shows.venueName,
        accentColor: shows.accentColor,
      })
      .from(shows)
      .where(inArray(shows.id, [...showIds]));
  }

  // Every show of these clubs, for the clubs where the account is an officer (GET /studio/me).
  async idsInClubs(clubIds: readonly string[]): Promise<string[]> {
    if (clubIds.length === 0) return [];
    const rows = await this.transactions
      .executor()
      .select({ showId: shows.id })
      .from(shows)
      .where(inArray(shows.clubId, [...clubIds]));
    return rows.map((row) => row.showId);
  }

  async find(showId: string): Promise<ShowRow | undefined> {
    const [row] = await this.transactions.executor().select(columns).from(shows).where(eq(shows.id, showId));
    return row;
  }

  // The show, share-locked until the transaction ends. A ticket allocation save takes it before the
  // inventory root, so it waits for a publish holding the row and a publish waits for it (R58). Shares
  // do not block each other.
  async findShared(showId: string): Promise<ShowRow | undefined> {
    const [row] = await this.transactions.executor().select(columns).from(shows).where(eq(shows.id, showId)).for('share');
    return row;
  }

  // The show a page address names: its slug is one per club (R8).
  async bySlug(clubId: string, slug: string): Promise<ShowRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(columns)
      .from(shows)
      .where(and(eq(shows.clubId, clubId), eq(shows.slug, slug)));
    return row;
  }

  // A draft show. Returns nothing if the club already has a show with this slug: shows_club_id_slug_key
  // decides, so two requests for one slug at once make one show (R8).
  async create(clubId: string, values: NewShow): Promise<ShowRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(shows)
      .values({ clubId, ...values })
      .onConflictDoNothing({ target: [shows.clubId, shows.slug] })
      .returning(columns);
    return row;
  }

  // The cue sheet root is made with the show, at version 0 (docs/architecture/erd.md).
  async createCueSheet(showId: string): Promise<void> {
    await this.transactions.executor().insert(cueSheets).values({ showId });
  }

  // R9: a draft that has the show's publish values becomes published, once. Returns nothing otherwise.
  // Call after lock and after checking the booking (R58); the WHERE repeats
  // shows_status_publish_requirements_check, so a change that slipped in is refused here too.
  async publish(showId: string): Promise<ShowRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(shows)
      .set({ status: 'PUBLISHED', publishedAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(shows.id, showId), eq(shows.status, 'DRAFT'), ...showPublishFields.map((field) => isNotNull(shows[field]))))
      .returning(columns);
    return row;
  }

  // The segments of the show in order and who appears in them, for the show page. Staff-only fields
  // are not read.
  async setlist(showId: string): Promise<{ segments: SetlistRow[]; appearances: { segmentId: string; artistId: string }[] }> {
    const rows = await this.transactions
      .executor()
      .select({
        segmentId: segments.id,
        position: segments.position,
        title: segments.title,
        status: segments.status,
        expectedDuration: segments.expectedDuration,
        changeoverDuration: segments.changeoverDuration,
      })
      .from(segments)
      .where(eq(segments.showId, showId))
      .orderBy(asc(segments.position));
    if (rows.length === 0) return { segments: [], appearances: [] };
    const cast = await this.transactions
      .executor()
      .select({ segmentId: appearances.segmentId, artistId: appearances.artistId })
      .from(appearances)
      .where(inArray(appearances.segmentId, rows.map((row) => row.segmentId)));
    return { segments: rows, appearances: cast };
  }

  // The show, locked until the transaction ends, so show updates and poster changes go one at a time
  // (R46–R48). FOR NO KEY UPDATE leaves the foreign key checks of other tables free.
  async lock(showId: string): Promise<ShowRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(columns)
      .from(shows)
      .where(eq(shows.id, showId))
      .for('no key update');
    return row;
  }

  // The show photos in the order they were added (R60).
  async photos(showId: string): Promise<ShowPhotoRow[]> {
    return this.transactions
      .executor()
      .select({ photoId: showPhotos.id, objectKey: showPhotos.objectKey, position: showPhotos.position })
      .from(showPhotos)
      .where(eq(showPhotos.showId, showId))
      .orderBy(asc(showPhotos.position));
  }

  // Call after lock, with the position after the largest.
  async addPhoto(showId: string, objectKey: string, position: number): Promise<void> {
    await this.transactions.executor().insert(showPhotos).values({ showId, objectKey, position });
  }

  // Call after lock. Returns the key of the photo taken away, or nothing if the show has no such photo.
  async removePhoto(showId: string, photoId: string): Promise<string | undefined> {
    const [row] = await this.transactions
      .executor()
      .delete(showPhotos)
      .where(and(eq(showPhotos.id, photoId), eq(showPhotos.showId, showId)))
      .returning({ objectKey: showPhotos.objectKey });
    return row?.objectKey;
  }

  // Call after lock.
  async setPoster(
    showId: string,
    values: { posterKey: string | null; posterColor: string | null; accentColor: string | null },
  ): Promise<ShowRow> {
    const [row] = await this.transactions
      .executor()
      .update(shows)
      .set({ ...values, updatedAt: sql`now()` })
      .where(eq(shows.id, showId))
      .returning(columns);
    if (!row) throw new Error('a locked show was not found');
    return row;
  }

  // Changes the sent fields if the show meets the guard and has not ended. Returns nothing otherwise.
  // Call after lock, so the row the guard refused is the row refusal() explains.
  // A published show is changed only before its end by the request's clock (decision 16), as
  // showPhase reads it: a draft, and a published show without an end, are never ended. The stored ENDED
  // is retiring (#153).
  async update(showId: string, patch: ShowPatch, guard: UpdateGuard): Promise<ShowRow | undefined> {
    const conditions: SQL[] = [
      eq(shows.id, showId),
      ne(shows.status, 'ENDED'),
      or(eq(shows.status, 'DRAFT'), isNull(shows.endsAt), gt(shows.endsAt, guard.now))!,
    ];
    if (guard.ticketingMode) {
      conditions.push(or(eq(shows.status, 'DRAFT'), eq(shows.ticketingMode, guard.ticketingMode))!);
    }
    if (guard.draftOnly) conditions.push(eq(shows.status, 'DRAFT'));
    // R48 with the half of the schedule the patch leaves as stored. shows_ends_at_check stops the rest.
    if (guard.startsBefore) conditions.push(or(isNull(shows.startsAt), lt(shows.startsAt, guard.startsBefore))!);
    if (guard.endsAfter) conditions.push(or(isNull(shows.endsAt), gt(shows.endsAt, guard.endsAfter))!);
    const [row] = await this.transactions
      .executor()
      .update(shows)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(and(...conditions))
      .returning(columns);
    return row;
  }
}
