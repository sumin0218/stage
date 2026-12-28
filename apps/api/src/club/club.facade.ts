import { Inject, Injectable } from '@nestjs/common';
import { ClubRepository, type ClubSummary, type PublicArtist } from './club.repository.js';

export type { ClubSummary, PublicArtist } from './club.repository.js';

// What other contexts call on club.
@Injectable()
export class ClubFacade {
  constructor(@Inject(ClubRepository) private readonly clubs: ClubRepository) {}

  // Names and slugs of the given clubs. Unknown ids are left out.
  summaries(clubIds: readonly string[]): Promise<ClubSummary[]> {
    return this.clubs.summaries(clubIds);
  }

  // UC-07, UC-22: the club's artists as the show page shows them, with public consent applied.
  publicArtists(clubId: string, artistIds: readonly string[]): Promise<PublicArtist[]> {
    return this.clubs.publicArtists(clubId, artistIds);
  }
}
