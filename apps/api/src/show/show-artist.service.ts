import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade } from '../auth/auth.facade.js';
import { ClubFacade, type LineupArtist } from '../club/club.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { byPerformerName } from './domain/show-artists.js';
import { showPhase } from './domain/show-phase.js';
import { ShowAccessService } from './show-access.service.js';
import { ShowArtistRepository } from './show-artist.repository.js';
import { ShowRepository, type ShowRow } from './show.repository.js';

export interface ShowArtist extends LineupArtist {
  // The linked member and its real name, which club members may see (D15). Null for an external guest.
  account: { accountId: string; name: string } | null;
}

// UC-05 step 2: the show's lineup. Officers assign any artist profile of the club that runs the show,
// an external guest included (D27); everyone with a role in the show reads it, by name in 가나다 order
// (decision 28, D33). A member whose linked profile is in the lineup holds the artist role there
// (decision 18).
//
// Every change locks the show row first, so lineup changes of one show run one at a time and a change
// never lands after the show has ended by the clock read under that lock (decision 16). Checks run in
// this order: the show exists (404), the account's role (403), the show has not ended (409), then the
// artist (404).
@Injectable()
export class ShowArtistService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(ShowArtistRepository) private readonly artists: ShowArtistRepository,
    @Inject(ShowAccessService) private readonly access: ShowAccessService,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
  ) {}

  // SHOW_PARTICIPANT or OFFICER.
  list(showId: string, actorId: string): Promise<ShowArtist[]> {
    return this.transactions.run(async () => {
      const show = await this.shows.find(showId);
      if (!show) throw new AppError('NOT_FOUND');
      await this.access.require(show, actorId, ['SHOW_PARTICIPANT', 'OFFICER']);
      return this.lineupOf(show);
    });
  }

  // OFFICER. Assigning an artist already in the lineup changes nothing. NOT_FOUND for an id that is no
  // artist of the show's club (R50), deleted meanwhile included.
  assign(showId: string, actorId: string, artistId: string): Promise<ShowArtist[]> {
    return this.transactions.run(async () => {
      const show = await this.changeable(showId, actorId);
      const [artist] = await this.clubs.lineupArtists(show.clubId, [artistId]);
      if (!artist) throw new AppError('NOT_FOUND');
      if ((await this.artists.add(show.showId, show.clubId, artistId)) === 'gone') throw new AppError('NOT_FOUND');
      return this.lineupOf(show);
    });
  }

  // OFFICER. Taking off an artist that is not in the lineup changes nothing. Invite links and tickets made
  // for the performer stay valid (docs/domain/aggregates.md).
  remove(showId: string, actorId: string, artistId: string): Promise<ShowArtist[]> {
    return this.transactions.run(async () => {
      const show = await this.changeable(showId, actorId);
      await this.artists.remove(show.showId, artistId);
      return this.lineupOf(show);
    });
  }

  private async changeable(showId: string, actorId: string): Promise<ShowRow> {
    const show = await this.shows.lock(showId);
    if (!show) throw new AppError('NOT_FOUND');
    await this.access.require(show, actorId, ['OFFICER']);
    const phase = showPhase(show, new Date());
    if (phase === 'ENDED') throw new AppError('INVALID_SHOW_STATUS', { showStatus: show.status, showPhase: phase });
    return show;
  }

  // The lineup by name. A profile the club no longer has is left out.
  private async lineupOf(show: ShowRow): Promise<ShowArtist[]> {
    const profiles = byPerformerName(await this.clubs.lineupArtists(show.clubId, await this.artists.lineup(show.showId)));
    const accountIds = profiles.flatMap(({ accountId }) => (accountId ? [accountId] : []));
    const names = new Map((await this.auth.accountsOf(accountIds)).map(({ accountId, name }) => [accountId, name]));
    return profiles.map((artist) => {
      const name = artist.accountId ? names.get(artist.accountId) : undefined;
      return { ...artist, account: artist.accountId && name !== undefined ? { accountId: artist.accountId, name } : null };
    });
  }
}
