import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { foreignKeyViolation, uniqueViolation, violation } from '../database/constraint.js';
import { TransactionService } from '../database/transaction.service.js';
import { artists, clubs } from './club.schema.js';
import type { GuestType } from './domain/artist.js';

// An artist profile as the studio sees it, consent and link included (UC-03).
export interface ArtistRow {
  artistId: string;
  accountId: string | null;
  guestType: GuestType | null;
  schoolName: string | null;
  slug: string;
  name: string;
  tagline: string | null;
  photoKey: string | null;
  bio: string | null;
  profilePublicConsent: boolean;
  instagramHandle: string | null;
  instagramPublicConsent: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ArtistValues = Pick<
  ArtistRow,
  | 'accountId'
  | 'guestType'
  | 'schoolName'
  | 'slug'
  | 'name'
  | 'tagline'
  | 'bio'
  | 'profilePublicConsent'
  | 'instagramHandle'
  | 'instagramPublicConsent'
>;

// ArtistClub in openapi.yaml: the club a member's own profile belongs to (UC-31).
export interface ArtistClub {
  clubId: string;
  slug: string;
  name: string;
}

// The fields the linked account sets on its own profile (R45).
export type OwnerValues = Partial<Pick<ArtistRow, 'bio' | 'profilePublicConsent' | 'instagramHandle' | 'instagramPublicConsent'>>;

const columns = {
  artistId: artists.id,
  accountId: artists.accountId,
  guestType: artists.guestType,
  schoolName: artists.schoolName,
  slug: artists.slug,
  name: artists.name,
  tagline: artists.tagline,
  photoKey: artists.photoKey,
  bio: artists.bio,
  profilePublicConsent: artists.profilePublicConsent,
  instagramHandle: artists.instagramHandle,
  instagramPublicConsent: artists.instagramPublicConsent,
  createdAt: artists.createdAt,
  updatedAt: artists.updatedAt,
};

// The constraints decide the races: two officers saving one slug, or linking one member to two
// profiles, leave one row and the other request gets ALREADY_EXISTS (R6, R41). Each write runs in a
// savepoint, so a broken constraint undoes only that statement and the transaction can still answer.
function conflict(error: unknown): never {
  const broken = violation(error);
  if (broken?.code === uniqueViolation && broken.constraint === 'artists_club_id_slug_key') {
    throw new AppError('ALREADY_EXISTS', { field: 'slug' });
  }
  if (broken?.code === uniqueViolation && broken.constraint === 'artists_club_id_account_id_key') {
    throw new AppError('ALREADY_EXISTS', { field: 'accountId' });
  }
  // The service locks the member before linking, so this is only the last line of defense (R41).
  if (broken?.code === foreignKeyViolation && broken.constraint === 'artists_club_id_account_id_fkey') {
    throw new AppError('NOT_CLUB_MEMBER');
  }
  throw error;
}

@Injectable()
export class ArtistRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  list(clubId: string): Promise<ArtistRow[]> {
    return this.transactions.executor().select(columns).from(artists).where(eq(artists.clubId, clubId));
  }

  find(clubId: string, artistId: string): Promise<ArtistRow | undefined> {
    return this.transactions
      .executor()
      .select(columns)
      .from(artists)
      .where(and(eq(artists.clubId, clubId), eq(artists.id, artistId)))
      .then(([row]) => row);
  }

  // The profile linked to the account, in any club (UC-31). Undefined for an unknown id and for a
  // profile linked to another account or to none. lock takes the same lock as lockForEdit.
  async findLinked(artistId: string, accountId: string, lock: boolean): Promise<ArtistRow | undefined> {
    const query = this.transactions
      .executor()
      .select(columns)
      .from(artists)
      .where(and(eq(artists.id, artistId), eq(artists.accountId, accountId)));
    const [row] = lock ? await query.for('no key update') : await query;
    return row;
  }

  // UC-31: the profiles linked to the account, each with its club; one a club (R41). With an artist id,
  // only that one, if it is linked to the account.
  async linkedWithClubs(accountId: string, artistId?: string): Promise<(ArtistRow & { club: ArtistClub })[]> {
    const rows = await this.transactions
      .executor()
      .select({ ...columns, clubId: clubs.id, clubSlug: clubs.slug, clubName: clubs.name })
      .from(artists)
      .innerJoin(clubs, eq(clubs.id, artists.clubId))
      .where(and(eq(artists.accountId, accountId), artistId === undefined ? undefined : eq(artists.id, artistId)));
    return rows.map(({ clubId, clubSlug, clubName, ...row }) => ({ ...row, club: { clubId, slug: clubSlug, name: clubName } }));
  }

  // UC-31: call after findLinked with the lock. Only the owner's fields change, so no constraint but the
  // handle format can break, and the request has checked that.
  async updateOwned(artistId: string, patch: OwnerValues): Promise<void> {
    await this.transactions
      .executor()
      .update(artists)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(eq(artists.id, artistId));
  }

  // Locks the profile before an edit reads its link, so two edits run one after the other and the
  // later one sees the link the earlier one set (R45). FOR NO KEY UPDATE does not block the FOR KEY
  // SHARE that foreign keys pointing at the artist take. Undefined for an unknown id and for an artist
  // of another club.
  async lockForEdit(clubId: string, artistId: string): Promise<ArtistRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(columns)
      .from(artists)
      .where(and(eq(artists.clubId, clubId), eq(artists.id, artistId)))
      .for('no key update');
    return row;
  }

  async insert(clubId: string, values: ArtistValues): Promise<ArtistRow> {
    try {
      const [row] = await this.transactions.savepoint(() =>
        this.transactions.executor().insert(artists).values({ clubId, ...values }).returning(columns),
      );
      return row!;
    } catch (error) {
      conflict(error);
    }
  }

  // Call after lockForEdit, which keeps the row in place until the transaction ends.
  async update(clubId: string, artistId: string, patch: Partial<ArtistValues>): Promise<ArtistRow | undefined> {
    try {
      const [row] = await this.transactions.savepoint(() =>
        this.transactions
          .executor()
          .update(artists)
          .set({ ...patch, updatedAt: sql`now()` })
          .where(and(eq(artists.clubId, clubId), eq(artists.id, artistId)))
          .returning(columns),
      );
      return row;
    } catch (error) {
      conflict(error);
    }
  }

  // Call after lockForEdit or findLinked with lock, so the key read before is still the one replaced.
  async setPhoto(artistId: string, photoKey: string | null): Promise<ArtistRow> {
    const [row] = await this.transactions
      .executor()
      .update(artists)
      .set({ photoKey, updatedAt: sql`now()` })
      .where(eq(artists.id, artistId))
      .returning(columns);
    return row!;
  }

  // Appearances, invite quotas, invite links and referrals point at the artist with foreign keys that
  // block the delete, so an artist with show records stays (R7). club does not ask show or ticketing
  // (docs/architecture/contexts.md, 호출 규칙). False if there was no such artist.
  async delete(clubId: string, artistId: string): Promise<boolean> {
    try {
      const rows = await this.transactions.savepoint(() =>
        this.transactions
          .executor()
          .delete(artists)
          .where(and(eq(artists.clubId, clubId), eq(artists.id, artistId)))
          .returning({ artistId: artists.id }),
      );
      return rows.length > 0;
    } catch (error) {
      if (violation(error)?.code === foreignKeyViolation) throw new AppError('ARTIST_IN_USE');
      throw error;
    }
  }
}
