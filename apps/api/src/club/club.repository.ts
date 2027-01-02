import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, inArray, isNotNull } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { artists, clubs } from './club.schema.js';
import type { ClubGenre } from './domain/club-application.js';

export interface ClubSummary {
  clubId: string;
  slug: string;
  name: string;
  // D34: a show has no genre of its own and shows its club's.
  genre: ClubGenre;
}

// An artist as audiences see it: the photo and the bio only with public consent, and never the consent
// itself (docs/architecture/contexts.md, 관객 응답에서 빼는 필드).
export interface PublicArtist {
  artistId: string;
  slug: string;
  name: string;
  tagline: string | null;
  photoKey: string | null;
  bio: string | null;
  // Only with 인스타그램 공개 (decision 12).
  instagramHandle: string | null;
}

// An artist as a show's lineup names it in the studio (UC-05): the photo without the consent check,
// because only the club's members see it, and the linked account (D15).
export interface LineupArtist {
  artistId: string;
  slug: string;
  name: string;
  tagline: string | null;
  photoKey: string | null;
  accountId: string | null;
}

export interface ClubRow extends ClubSummary {
  description: string | null;
  // D51. A club approved before migration 0014 may lack one.
  homepageUrl: string | null;
  instagramUrl: string | null;
  // D56. Clubs made before migration 0020 have none until a STAGE admin links them.
  campusId: string | null;
  createdAt: Date;
}

const columns = {
  clubId: clubs.id,
  slug: clubs.slug,
  name: clubs.name,
  genre: clubs.genre,
  description: clubs.description,
  homepageUrl: clubs.homepageUrl,
  instagramUrl: clubs.instagramUrl,
  campusId: clubs.campusId,
  createdAt: clubs.createdAt,
};

@Injectable()
export class ClubRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async summaries(clubIds: readonly string[]): Promise<ClubSummary[]> {
    if (clubIds.length === 0) return [];
    return this.transactions
      .executor()
      .select({ clubId: clubs.id, slug: clubs.slug, name: clubs.name, genre: clubs.genre })
      .from(clubs)
      .where(inArray(clubs.id, [...clubIds]));
  }

  async bySlug(slug: string): Promise<ClubSummary | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ clubId: clubs.id, slug: clubs.slug, name: clubs.name, genre: clubs.genre })
      .from(clubs)
      .where(eq(clubs.slug, slug));
    return row;
  }

  // Artists of this club among the given ids. Ids of other clubs and unknown ids are left out.
  async publicArtists(clubId: string, artistIds: readonly string[]): Promise<PublicArtist[]> {
    if (artistIds.length === 0) return [];
    const rows = await this.transactions
      .executor()
      .select({
        artistId: artists.id,
        slug: artists.slug,
        name: artists.name,
        tagline: artists.tagline,
        photoKey: artists.photoKey,
        bio: artists.bio,
        profilePublicConsent: artists.profilePublicConsent,
        instagramHandle: artists.instagramHandle,
        instagramPublicConsent: artists.instagramPublicConsent,
      })
      .from(artists)
      .where(and(eq(artists.clubId, clubId), inArray(artists.id, [...artistIds])));
    return rows.map(({ artistId, slug, name, tagline, photoKey, bio, profilePublicConsent, instagramHandle, instagramPublicConsent }) => ({
      artistId,
      slug,
      name,
      tagline,
      photoKey: profilePublicConsent ? photoKey : null,
      bio: profilePublicConsent ? bio : null,
      instagramHandle: instagramPublicConsent ? instagramHandle : null,
    }));
  }

  // Artists of this club among the given ids, as the studio lineup names them.
  async lineupArtists(clubId: string, artistIds: readonly string[]): Promise<LineupArtist[]> {
    if (artistIds.length === 0) return [];
    return this.transactions
      .executor()
      .select({
        artistId: artists.id,
        slug: artists.slug,
        name: artists.name,
        tagline: artists.tagline,
        photoKey: artists.photoKey,
        accountId: artists.accountId,
      })
      .from(artists)
      .where(and(eq(artists.clubId, clubId), inArray(artists.id, [...artistIds])));
  }

  // The account's linked profile in the club, if any (R41: one per member and club).
  async linkedArtistIn(clubId: string, accountId: string): Promise<string | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ artistId: artists.id })
      .from(artists)
      .where(and(eq(artists.clubId, clubId), eq(artists.accountId, accountId)));
    return row?.artistId;
  }

  // The profiles linked to the account, one per club at most (R41).
  linkedArtistsOf(accountId: string): Promise<{ artistId: string; clubId: string }[]> {
    return this.transactions
      .executor()
      .select({ artistId: artists.id, clubId: artists.clubId })
      .from(artists)
      .where(eq(artists.accountId, accountId));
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
  async create(values: {
    slug: string;
    name: string;
    genre: ClubGenre;
    description: string | null;
    homepageUrl: string | null;
    instagramUrl: string | null;
    campusId: string | null;
  }): Promise<ClubRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(clubs)
      .values(values)
      .onConflictDoNothing({ target: clubs.slug })
      .returning(columns);
    return row;
  }

  // UC-41: a STAGE admin links the club to a campus. The caller has checked that the campus exists.
  async setCampus(clubId: string, campusId: string): Promise<ClubRow | undefined> {
    const [row] = await this.transactions.executor().update(clubs).set({ campusId }).where(eq(clubs.id, clubId)).returning(columns);
    return row;
  }

  // How many clubs each campus has, for the school list (S183). Campuses without clubs are left out.
  async countsByCampus(campusIds: readonly string[]): Promise<Map<string, number>> {
    if (campusIds.length === 0) return new Map();
    const rows = await this.transactions
      .executor()
      .select({ campusId: clubs.campusId, clubs: count() })
      .from(clubs)
      .where(and(isNotNull(clubs.campusId), inArray(clubs.campusId, [...campusIds])))
      .groupBy(clubs.campusId);
    return new Map(rows.map((row) => [row.campusId!, row.clubs]));
  }
}
