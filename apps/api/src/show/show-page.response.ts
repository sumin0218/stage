import type { ImageStorage } from '../storage/image-storage.js';
import type { ArtistProfile, PageSegment } from './domain/show-page.js';
import type { PerformerPage, ShowPage } from './show-page.service.js';

export interface PageImages {
  posterUrl: string | null;
  // The show photos in order. A server without an image store signs none, and they are left out.
  showPhotoUrls: string[];
  photoUrls: ReadonlyMap<string, string | null>;
}

// The signed addresses of the poster, the show photos and the performer photos. A performer's photoKey
// is already empty without photo consent (ClubFacade), so a photo without it has no address.
export async function showPageImages(storage: ImageStorage, { show, performers, photoKeys }: ShowPage): Promise<PageImages> {
  const [posterUrl, showPhotos, photos] = await Promise.all([
    storage.urlOf(show.posterKey),
    Promise.all(photoKeys.map((key) => storage.urlOf(key))),
    Promise.all(performers.map(async ({ artistId, photoKey }) => [artistId, await storage.urlOf(photoKey)] as const)),
  ]);
  return {
    posterUrl,
    showPhotoUrls: showPhotos.filter((url): url is string => url !== null),
    photoUrls: new Map(photos),
  };
}

// ShowPage, field by field, so that nothing staff-only reaches it by accident: no private memo, staff
// note, contact, length or actual time (docs/architecture/contexts.md, 관객 응답에서 빼는 필드). The poster
// color is staff-only too: the page has its accent.
export function showPageResponse(page: ShowPage, images: PageImages) {
  const { show, performers, setlist } = page;
  return {
    ...showSummaryResponse(page, images),
    venueGuide: show.venueGuide,
    description: show.description,
    notice: show.notice,
    // Never in the poster's place (D35).
    photoUrls: images.showPhotoUrls,
    performers: performers.map((artist) => publicArtist(artist, images)),
    setlist: setlist.map(setlistSegment),
  };
}

// PerformerPage: the show as its summary, the performer, and the performer's segments in cue sheet
// order (UC-21 step 1). Built from the same parts as the show page, so the two never disagree.
export function performerPageResponse({ page, performer }: PerformerPage, images: PageImages) {
  return {
    show: showSummaryResponse(page, images),
    performer: publicArtist(performer, images),
    segments: page.setlist
      .filter((segment) => segment.artists.some(({ artistId }) => artistId === performer.artistId))
      .map(setlistSegment),
  };
}

// ShowSummary.
function showSummaryResponse({ show, club, phase, booking }: ShowPage, images: PageImages) {
  return {
    showId: show.showId,
    clubSlug: club.slug,
    clubName: club.name,
    clubGenre: club.genre,
    slug: show.slug,
    name: show.name,
    status: show.status,
    startsAt: iso(show.startsAt),
    endsAt: iso(show.endsAt),
    phase,
    venueName: show.venueName,
    venueLocation: show.venueLocation,
    posterUrl: images.posterUrl,
    theme: show.theme,
    accentColor: show.accentColor,
    ticketingMode: show.ticketingMode,
    booking: booking && { status: booking.status, opensAt: iso(booking.opensAt) },
  };
}

// PublicArtist. The profile's bio and photo are already empty without consent (R45).
function publicArtist(artist: ArtistProfile, images: PageImages) {
  return {
    artistId: artist.artistId,
    slug: artist.slug,
    name: artist.name,
    tagline: artist.tagline,
    photoUrl: images.photoUrls.get(artist.artistId) ?? null,
    bio: artist.bio,
  };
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
