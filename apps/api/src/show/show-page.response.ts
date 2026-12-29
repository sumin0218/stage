import type { ImageStorage } from '../storage/image-storage.js';
import type { ShowPage } from './show-page.service.js';

export interface PageImages {
  posterUrl: string | null;
  photoUrls: ReadonlyMap<string, string | null>;
}

// The signed addresses of the poster and the performer photos. A performer's photoKey is already empty
// without photo consent (ClubFacade), so a photo without it has no address.
export async function showPageImages(storage: ImageStorage, { show, performers }: ShowPage): Promise<PageImages> {
  const [posterUrl, photos] = await Promise.all([
    storage.urlOf(show.posterKey),
    Promise.all(performers.map(async ({ artistId, photoKey }) => [artistId, await storage.urlOf(photoKey)] as const)),
  ]);
  return { posterUrl, photoUrls: new Map(photos) };
}

// ShowPage, field by field, so that nothing staff-only reaches it by accident: no private memo, staff
// note, contact, length or actual time (docs/architecture/contexts.md, 관객 응답에서 빼는 필드). The poster
// color is staff-only too: the page has its accent.
export function showPageResponse({ show, club, booking, setlist, performers }: ShowPage, images: PageImages) {
  return {
    showId: show.showId,
    clubSlug: club.slug,
    clubName: club.name,
    slug: show.slug,
    name: show.name,
    status: show.status,
    startsAt: iso(show.startsAt),
    venueName: show.venueName,
    posterUrl: images.posterUrl,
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
      photoUrl: images.photoUrls.get(artist.artistId) ?? null,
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
