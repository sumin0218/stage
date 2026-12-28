import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade } from '../auth/auth.facade.js';
import { ClubFacade, type ClubSummary } from '../club/club.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { bookingInfo, setlistAndPerformers, type ArtistProfile, type BookingInfo, type PageSegment } from './domain/show-page.js';
import { ShowRepository, type ShowRow } from './show.repository.js';

export interface ShowPage {
  show: ShowRow;
  club: ClubSummary;
  booking: BookingInfo | null;
  setlist: PageSegment[];
  performers: ArtistProfile[];
}

// UC-07 step 2: the show page as audiences will see it, for the show's participants and the officers of
// its club, drafts included. It is the same page the audience route gives once the show is published
// (docs/architecture/api.md, 관객 응답), so what is previewed is what goes public.
@Injectable()
export class ShowPageService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
  ) {}

  // SHOW_PARTICIPANT or OFFICER.
  preview(showId: string, accountId: string): Promise<ShowPage> {
    return this.transactions.run(async () => {
      const show = await this.shows.find(showId);
      if (!show) throw new AppError('NOT_FOUND');
      await this.auth.requireShowAccess(show, accountId, ['SHOW_PARTICIPANT', 'OFFICER']);
      return this.page(show);
    });
  }

  private async page(show: ShowRow): Promise<ShowPage> {
    const [club] = await this.clubs.summaries([show.clubId]);
    if (!club) throw new Error(`show ${show.showId} has no club`);
    const { segments, appearances } = await this.shows.setlist(show.showId);
    const artistIds = [...new Set(appearances.map((appearance) => appearance.artistId))];
    const profiles = await this.clubs.publicArtists(show.clubId, artistIds);
    return { show, club, booking: bookingInfo(show), ...setlistAndPerformers(show.startsAt, segments, appearances, profiles) };
  }
}
