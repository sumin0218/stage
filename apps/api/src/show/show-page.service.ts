import { Inject, Injectable } from '@nestjs/common';
import { ClubFacade, type ClubSummary } from '../club/club.facade.js';
import { AppError } from '../common/app-error.js';
import { slugField } from '../common/validation.js';
import { TransactionService } from '../database/transaction.service.js';
import { showPhase, type ShowPhaseName } from './domain/show-phase.js';
import { bookingInfo, lineupProfiles, pageSetlist, type ArtistProfile, type BookingInfo, type PageSegment } from './domain/show-page.js';
import { ShowAccessService } from './show-access.service.js';
import { ShowArtistRepository } from './show-artist.repository.js';
import { ShowRepository, type ShowRow } from './show.repository.js';

export interface ShowPage {
  show: ShowRow;
  club: ClubSummary;
  // By the API server's clock when the page was read (R49).
  phase: ShowPhaseName | null;
  booking: BookingInfo | null;
  // Until #153: the cue sheet's segments. Its appearances no longer make performers.
  setlist: PageSegment[];
  // The lineup, in order (D27).
  performers: ArtistProfile[];
  // The object keys of the show photos, in the order they were added (D35, R60).
  photoKeys: string[];
}

// A performer page is its show page seen from one performer.
export interface PerformerPage {
  page: ShowPage;
  performer: ArtistProfile;
}

// The show page (docs/architecture/api.md, 관객 응답). UC-22: audiences open it by its address once the
// show is published, without an account. UC-07 step 2: the show's participants and the officers of its
// club preview the same page, drafts included, so what is previewed is what goes public.
@Injectable()
export class ShowPageService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(ShowArtistRepository) private readonly artists: ShowArtistRepository,
    @Inject(ShowAccessService) private readonly access: ShowAccessService,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
  ) {}

  // No role: a published or ended show. A draft and an address that names nothing are both NOT_FOUND,
  // so a draft's address tells nothing about it. A value that is not a slug cannot name anything and
  // never reaches the query.
  published(clubSlug: string, showSlug: string): Promise<ShowPage> {
    return this.transactions.run(async () => {
      if (!slugField.safeParse(clubSlug).success || !slugField.safeParse(showSlug).success) {
        throw new AppError('NOT_FOUND');
      }
      const club = await this.clubs.bySlug(clubSlug);
      const show = club && (await this.shows.bySlug(club.clubId, showSlug));
      if (!show || show.status === 'DRAFT') throw new AppError('NOT_FOUND');
      return this.page(show);
    });
  }

  // UC-20, UC-22: no role, as for the show page, whose rules come first. The performer is an artist in
  // the show's lineup; any other slug, an artist taken off the lineup included, is PERFORMER_NOT_FOUND,
  // and the audience web sends the visitor on to the show page.
  performer(clubSlug: string, showSlug: string, artistSlug: string): Promise<PerformerPage> {
    return this.transactions.run(async () => {
      const page = await this.published(clubSlug, showSlug);
      const performer = page.performers.find((artist) => artist.slug === artistSlug);
      if (!performer) throw new AppError('PERFORMER_NOT_FOUND');
      return { page, performer };
    });
  }

  // SHOW_PARTICIPANT or OFFICER.
  preview(showId: string, accountId: string): Promise<ShowPage> {
    return this.transactions.run(async () => {
      const show = await this.shows.find(showId);
      if (!show) throw new AppError('NOT_FOUND');
      await this.access.require(show, accountId, ['SHOW_PARTICIPANT', 'OFFICER']);
      return this.page(show);
    });
  }

  private async page(show: ShowRow): Promise<ShowPage> {
    const [club] = await this.clubs.summaries([show.clubId]);
    if (!club) throw new Error(`show ${show.showId} has no club`);
    const [{ segments, appearances }, lineup, photos] = await Promise.all([
      this.shows.setlist(show.showId),
      this.artists.lineup(show.showId),
      this.shows.photos(show.showId),
    ]);
    const cast = [...new Set(appearances.map((appearance) => appearance.artistId))];
    const profiles = await this.clubs.publicArtists(show.clubId, [...new Set([...lineup, ...cast])]);
    const phase = showPhase(show, new Date());
    return {
      show,
      club,
      phase,
      booking: bookingInfo(show, phase),
      setlist: pageSetlist(show.startsAt, segments, appearances, profiles),
      performers: lineupProfiles(lineup, profiles),
      photoKeys: photos.map((photo) => photo.objectKey),
    };
  }
}
