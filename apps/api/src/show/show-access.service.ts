import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, type ShowAccess } from '../auth/auth.facade.js';
import { ClubFacade } from '../club/club.facade.js';
import { ShowArtistRepository } from './show-artist.repository.js';

// Show roles as show routes check them: the roles auth stores, and the artist role read from the
// lineup (decision 18, docs/architecture/contexts.md 유스케이스 배정). show reads the lineup because
// the lineup is show's; auth never reads it. Every call runs inside the caller's transaction.
@Injectable()
export class ShowAccessService {
  constructor(
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
    @Inject(ShowArtistRepository) private readonly artists: ShowArtistRepository,
  ) {}

  // AuthFacade.requireShowAccess with the lineup counted. The lineup is read only when the route lets
  // the artist role in. Throws FORBIDDEN.
  async require(
    show: { showId: string; clubId: string },
    accountId: string,
    required: readonly ShowAccess[],
  ): Promise<ShowAccess[]> {
    const artistCounts = required.includes('SHOW_PARTICIPANT') || required.includes('ARTIST');
    return this.auth.requireShowAccess(show, accountId, required, artistCounts && (await this.inLineup(show, accountId)));
  }

  // Whether the account's linked profile in the show's club is in its lineup.
  async inLineup(show: { showId: string; clubId: string }, accountId: string): Promise<boolean> {
    const artistId = await this.clubs.linkedArtistIn(show.clubId, accountId);
    return artistId !== undefined && (await this.artists.has(show.showId, artistId));
  }

  // The shows whose lineups hold a profile linked to the account (GET /studio/me).
  async lineupShowsOf(accountId: string): Promise<Set<string>> {
    const linked = await this.clubs.linkedArtistsOf(accountId);
    return new Set(await this.artists.showsOf(linked.map(({ artistId }) => artistId)));
  }
}
