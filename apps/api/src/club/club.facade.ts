import { Inject, Injectable } from '@nestjs/common';
import { ClubRepository, type ArtistRef, type ClubSummary, type PublicArtist } from './club.repository.js';

export type { ArtistRef, ClubSummary, PublicArtist } from './club.repository.js';

// What other contexts call on club.
@Injectable()
export class ClubFacade {
  constructor(@Inject(ClubRepository) private readonly clubs: ClubRepository) {}

  // Names and slugs of the given clubs. Unknown ids are left out.
  summaries(clubIds: readonly string[]): Promise<ClubSummary[]> {
    return this.clubs.summaries(clubIds);
  }

  // UC-22: the club a show page address names (docs/architecture/api.md, 경로 규칙).
  bySlug(slug: string): Promise<ClubSummary | undefined> {
    return this.clubs.bySlug(slug);
  }

  // UC-06: the club's artists among the given ids, with their names. The cue sheet names them, and a
  // save checks with it that every artist it casts belongs to the club that runs the show (R17).
  artistRefs(clubId: string, artistIds: readonly string[]): Promise<ArtistRef[]> {
    return this.clubs.artistRefs(clubId, artistIds);
  }

  // UC-07, UC-22: the club's artists as the show page shows them, with public consent applied.
  publicArtists(clubId: string, artistIds: readonly string[]): Promise<PublicArtist[]> {
    return this.clubs.publicArtists(clubId, artistIds);
  }
}
