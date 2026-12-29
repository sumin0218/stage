import type { ShowPage } from './show-page.service.js';

// ShowPage, field by field, so that nothing staff-only reaches it by accident: no private memo, staff
// note, contact, length or actual time (docs/architecture/contexts.md, 관객 응답에서 빼는 필드). Poster
// and photo addresses come with uploads (#29).
export function showPageResponse({ show, club, booking, setlist, performers }: ShowPage) {
  return {
    showId: show.showId,
    clubSlug: club.slug,
    clubName: club.name,
    slug: show.slug,
    name: show.name,
    status: show.status,
    startsAt: iso(show.startsAt),
    venueName: show.venueName,
    posterUrl: null,
    theme: show.theme,
    accentColor: show.accentColor,
    ticketingMode: show.ticketingMode,
    booking: booking && { status: booking.status, opensAt: iso(booking.opensAt) },
    venueGuide: show.venueGuide,
    description: show.description,
    notice: show.notice,
    performers: performers.map((artist) => ({
      artistId: artist.artistId,
      slug: artist.slug,
      name: artist.name,
      photoUrl: null,
      bio: artist.bio,
    })),
    setlist: setlist.map((segment) => ({
      segmentId: segment.segmentId,
      position: segment.position,
      title: segment.title,
      artists: segment.artists.map(({ artistId, slug, name }) => ({ artistId, slug, name })),
      status: segment.status,
      plannedStartAt: iso(segment.plannedStartAt),
    })),
  };
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
