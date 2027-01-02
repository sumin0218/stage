// The show page (UC-07, UC-22) and publishing (R9). No Nest, Drizzle or pg here.
import { byPerformerName } from './show-artists.js';
import type { ShowPhaseName } from './show-phase.js';
import type { TicketingModeName } from './show-update.js';

export type BookingStatusName = 'NOT_OPEN' | 'OPEN' | 'SOLD_OUT' | 'CLOSED';

export interface BookingInfo {
  status: BookingStatusName;
  opensAt: Date | null;
}

// What the show page says about booking. A show without booking says nothing. A free general admission
// show is published with its tickets allocated and an opening set (R58), but booking does not open with
// it: OPEN, SOLD_OUT and the opening time come with UC-24. Booking closes when the show ends (phase
// ENDED, R49).
export function bookingInfo(show: { ticketingMode: TicketingModeName }, phase: ShowPhaseName | null): BookingInfo | null {
  if (show.ticketingMode === 'NONE') return null;
  return { status: phase === 'ENDED' ? 'CLOSED' : 'NOT_OPEN', opensAt: null };
}

export interface ArtistProfile {
  artistId: string;
  slug: string;
  name: string;
  tagline: string | null;
  photoKey: string | null;
  bio: string | null;
  instagramHandle: string | null;
}

// The performers of the show page: the whole lineup by name in 가나다 order (docs/domain/glossary.md,
// 출연자, D27, D33, decision 28). A profile the club no longer has is left out.
export function lineupProfiles(lineup: readonly string[], profiles: readonly ArtistProfile[]): ArtistProfile[] {
  const inLineup = new Set(lineup);
  return byPerformerName(profiles.filter((profile) => inLineup.has(profile.artistId)));
}
