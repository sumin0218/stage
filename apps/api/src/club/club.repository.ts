import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { artists, clubs } from './club.schema.js';

export interface ClubSummary {
  clubId: string;
  slug: string;
  name: string;
}

// An artist as audiences see it: the photo and the bio only with public consent, and never the consent
// itself (docs/architecture/contexts.md, 관객 응답에서 빼는 필드).
export interface PublicArtist {
  artistId: string;
  slug: string;
  name: string;
  photoKey: string | null;
  bio: string | null;
}

// An artist as the cue sheet names it (StudioArtistRef).
export interface ArtistRef {
  artistId: string;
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

  async bySlug(slug: string): Promise<ClubSummary | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ clubId: clubs.id, slug: clubs.slug, name: clubs.name })
      .from(clubs)
      .where(eq(clubs.slug, slug));
    return row;
  }

  // Names of this club's artists among the given ids. Ids of other clubs and unknown ids are left out.
  async artistRefs(clubId: string, artistIds: readonly string[]): Promise<ArtistRef[]> {
    if (artistIds.length === 0) return [];
    return this.transactions
      .executor()
      .select({ artistId: artists.id, name: artists.name })
      .from(artists)
      .where(and(eq(artists.clubId, clubId), inArray(artists.id, [...artistIds])));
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
        photoKey: artists.photoKey,
        photoPublicConsent: artists.photoPublicConsent,
        bio: artists.bio,
        bioPublicConsent: artists.bioPublicConsent,
      })
      .from(artists)
      .where(and(eq(artists.clubId, clubId), inArray(artists.id, [...artistIds])));
    return rows.map(({ artistId, slug, name, photoKey, photoPublicConsent, bio, bioPublicConsent }) => ({
      artistId,
      slug,
      name,
      photoKey: photoPublicConsent ? photoKey : null,
      bio: bioPublicConsent ? bio : null,
    }));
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
