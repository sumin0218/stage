import type { ArtistProfile, PageSegment } from './domain/show-page.js';
import type { PerformerPage, ShowPage } from './show-page.service.js';

// ShowPage, field by field, so that nothing staff-only reaches it by accident: no private memo, staff
// note, contact, length or actual time (docs/architecture/contexts.md, 관객 응답에서 빼는 필드). Poster
// and photo addresses come with uploads (#29).
export function showPageResponse(page: ShowPage) {
  const { show, performers, setlist } = page;
  return {
    ...showSummaryResponse(page),
    venueGuide: show.venueGuide,
    description: show.description,
    notice: show.notice,
    performers: performers.map(publicArtist),
    setlist: setlist.map(setlistSegment),
  };
}

// PerformerPage: the show as its summary, the performer, and the performer's segments in cue sheet
// order (UC-21 step 1). Built from the same parts as the show page, so the two never disagree.
export function performerPageResponse({ page, performer }: PerformerPage) {
  return {
    show: showSummaryResponse(page),
    performer: publicArtist(performer),
    segments: page.setlist
      .filter((segment) => segment.artists.some(({ artistId }) => artistId === performer.artistId))
      .map(setlistSegment),
  };
}

// ShowSummary.
function showSummaryResponse({ show, club, booking }: ShowPage) {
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
  };
}

// PublicArtist. The profile's bio is already empty without consent (R45).
function publicArtist(artist: ArtistProfile) {
  return { artistId: artist.artistId, slug: artist.slug, name: artist.name, photoUrl: null, bio: artist.bio };
}

function setlistSegment(segment: PageSegment) {
  return {
    segmentId: segment.segmentId,
    position: segment.position,
    title: segment.title,
    artists: segment.artists.map(({ artistId, slug, name }) => ({ artistId, slug, name })),
    status: segment.status,
    plannedStartAt: iso(segment.plannedStartAt),
  };
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
