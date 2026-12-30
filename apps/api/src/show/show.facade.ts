import { Inject, Injectable } from '@nestjs/common';
import { ShowArtistRepository } from './show-artist.repository.js';
import { ShowRepository } from './show.repository.js';

export type AudiencePerformer = 'PERFORMER' | 'NOT_PERFORMER' | 'NO_SHOW';

// What other contexts read from show (docs/architecture/contexts.md, 호출 규칙). Called inside the
// caller's transaction.
@Injectable()
export class ShowFacade {
  constructor(
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(ShowArtistRepository) private readonly artists: ShowArtistRepository,
  ) {}

  // An artist as audiences meet it in a show (UC-22). NO_SHOW for an unknown show and for a draft, which
  // answers like a show that does not exist; NOT_PERFORMER when the artist is not in its lineup (R50).
  async audiencePerformer(showId: string, artistId: string): Promise<AudiencePerformer> {
    const show = await this.shows.find(showId);
    if (!show || show.status === 'DRAFT') return 'NO_SHOW';
    return (await this.artists.has(showId, artistId)) ? 'PERFORMER' : 'NOT_PERFORMER';
  }
}
