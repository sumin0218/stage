import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade } from '../auth/auth.facade.js';
import { ClubFacade, type LineupArtist } from '../club/club.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { isReorderOf } from './domain/show-artists.js';
import { showPhase } from './domain/show-phase.js';
import { ShowAccessService } from './show-access.service.js';
import { ShowArtistRepository } from './show-artist.repository.js';
import { ShowRepository, type ShowRow } from './show.repository.js';

export interface ShowArtist extends LineupArtist {
  // The linked member and its real name, which club members may see (D15). Null for an external guest.
  account: { accountId: string; name: string } | null;
}

// UC-05 step 2: the show's lineup. Officers assign any artist profile of the club that runs the show,
// an external guest included (D27), and set the order; everyone with a role in the show reads it. A
// member whose linked profile is in the lineup holds the artist role there (decision 18).
//
// Every change locks the show row first, so lineup changes of one show run one at a time, a change
// never lands after the show has ended by the clock read under that lock (decision 16), and positions
// stay 0, 1, 2…. Checks run in this order: the show exists (404), the account's role (403), the show
// has not ended (409), then the artist (404) or the order (409).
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

  // OFFICER. The artist goes last; one already in the lineup keeps its place. NOT_FOUND for an id that
  // is no artist of the show's club (R50), deleted meanwhile included.
  assign(showId: string, actorId: string, artistId: string): Promise<ShowArtist[]> {
    return this.transactions.run(async () => {
      const show = await this.changeable(showId, actorId);
      const [artist] = await this.clubs.lineupArtists(show.clubId, [artistId]);
      if (!artist) throw new AppError('NOT_FOUND');
      if ((await this.artists.append(show.showId, show.clubId, artistId)) === 'gone') throw new AppError('NOT_FOUND');
      return this.lineupOf(show);
    });
  }

  // OFFICER. Taking off an artist that is not in the lineup changes nothing. The others close the gap.
  // Invite links and tickets made for the performer stay valid (docs/domain/aggregates.md).
  remove(showId: string, actorId: string, artistId: string): Promise<ShowArtist[]> {
    return this.transactions.run(async () => {
      const show = await this.changeable(showId, actorId);
      if (await this.artists.remove(show.showId, artistId)) {
        await this.artists.order(show.showId, await this.artists.lineup(show.showId));
      }
      return this.lineupOf(show);
    });
  }

  // OFFICER. artistIds is the whole lineup in its new order. LINEUP_CHANGED when it is not, which means
  // another officer assigned or took off an artist since this one read the lineup.
  reorder(showId: string, actorId: string, artistIds: readonly string[]): Promise<ShowArtist[]> {
    return this.transactions.run(async () => {
      const show = await this.changeable(showId, actorId);
      if (!isReorderOf(await this.artists.lineup(show.showId), artistIds)) throw new AppError('LINEUP_CHANGED');
      await this.artists.order(show.showId, artistIds);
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

  private async lineupOf(show: ShowRow): Promise<ShowArtist[]> {
    const order = await this.artists.lineup(show.showId);
    const profiles = new Map((await this.clubs.lineupArtists(show.clubId, order)).map((artist) => [artist.artistId, artist]));
    const accountIds = [...profiles.values()].flatMap(({ accountId }) => (accountId ? [accountId] : []));
    const names = new Map((await this.auth.accountsOf(accountIds)).map(({ accountId, name }) => [accountId, name]));
    return order.flatMap((artistId) => {
      const artist = profiles.get(artistId);
      if (!artist) return [];
      const name = artist.accountId ? names.get(artist.accountId) : undefined;
      return [{ ...artist, account: artist.accountId && name !== undefined ? { accountId: artist.accountId, name } : null }];
    });
  }
}
