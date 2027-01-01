import { Inject, Injectable } from '@nestjs/common';
import { ClubFacade } from '../club/club.facade.js';
import { BookingReadinessPort, type BookingReadinessReader } from './booking-readiness.port.js';
import { byPerformerName } from './domain/show-artists.js';
import { showPhase, type ShowPhaseName } from './domain/show-phase.js';
import type { ShowStatusName, TicketingModeName } from './domain/show-update.js';
import { ShowArtistRepository } from './show-artist.repository.js';
import { ShowRepository } from './show.repository.js';

export type { BookingReadinessReader } from './booking-readiness.port.js';
export type { BookingPublishField, BookingReadiness } from './domain/publish.js';
// Ticketing refuses clearing the booking of a published show with the rule publishing checks (R58).
export { missingBooking } from './domain/publish.js';

export type AudiencePerformer = 'PERFORMER' | 'NOT_PERFORMER' | 'NO_SHOW';

// A show as ticketing reads it (UC-08): whose it is, whether it has tickets and its phase by the
// clock the caller passes (R49), so the caller checks the role and decision 16 itself.
export interface TicketingShow {
  showId: string;
  clubId: string;
  status: ShowStatusName;
  ticketingMode: TicketingModeName;
  phase: ShowPhaseName | null;
}

export interface NamedArtist {
  artistId: string;
  name: string;
}

// What other contexts read from show (docs/architecture/contexts.md, 호출 규칙). Called inside the
// caller's transaction.
@Injectable()
export class ShowFacade {
  constructor(
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(ShowArtistRepository) private readonly artists: ShowArtistRepository,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
    @Inject(BookingReadinessPort) private readonly bookingReadiness: BookingReadinessPort,
  ) {}

  // Ticketing hands over how publishing reads a show's booking, once, when the app starts
  // (docs/adr/0015-publish-readiness-port.md).
  provideBookingReadiness(reader: BookingReadinessReader): void {
    this.bookingReadiness.provide(reader);
  }

  // An artist as audiences meet it in a show (UC-22). NO_SHOW for an unknown show and for a draft, which
  // answers like a show that does not exist; NOT_PERFORMER when the artist is not in its lineup (R50).
  async audiencePerformer(showId: string, artistId: string): Promise<AudiencePerformer> {
    const show = await this.shows.find(showId);
    if (!show || show.status === 'DRAFT') return 'NO_SHOW';
    return (await this.artists.has(showId, artistId)) ? 'PERFORMER' : 'NOT_PERFORMER';
  }

  // UC-08: the show, read without a lock, or with share: true locked until the caller's transaction ends
  // so a publish waits for it (R58). Undefined for an unknown show.
  async ticketingShow(showId: string, now: Date, share = false): Promise<TicketingShow | undefined> {
    const show = share ? await this.shows.findShared(showId) : await this.shows.find(showId);
    if (!show) return undefined;
    const { clubId, status, ticketingMode } = show;
    return { showId, clubId, status, ticketingMode, phase: showPhase(show, now) };
  }

  // UC-08: the lineup with names, which invite quotas go to (R50), and the names of the other artists of
  // the show's club among `others`, each by name in 가나다 order (decision 28). Ids of no artist of the
  // club are left out.
  async performers(
    show: { showId: string; clubId: string },
    others: readonly string[] = [],
  ): Promise<{ lineup: NamedArtist[]; others: NamedArtist[] }> {
    const lineup = await this.artists.lineup(show.showId);
    const inLineup = new Set(lineup);
    const rest = [...new Set(others)].filter((artistId) => !inLineup.has(artistId));
    const profiles = byPerformerName(await this.clubs.lineupArtists(show.clubId, [...lineup, ...rest]));
    const named = (keep: (artistId: string) => boolean) =>
      profiles.flatMap(({ artistId, name }) => (keep(artistId) ? [{ artistId, name }] : []));
    return { lineup: named((artistId) => inLineup.has(artistId)), others: named((artistId) => !inLineup.has(artistId)) };
  }
}
