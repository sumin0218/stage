// The show page (UC-07, UC-22) and publishing (R9). No Nest, Drizzle or pg here.
import type { ShowPhaseName } from './show-phase.js';
import type { PublishField, ShowStatusName, TicketingModeName } from './show-update.js';

export type SegmentStatusName = 'SCHEDULED' | 'LIVE' | 'DONE' | 'SKIPPED';
export type BookingStatusName = 'NOT_OPEN' | 'OPEN' | 'SOLD_OUT' | 'CLOSED';

export interface TimedSegment {
  segmentId: string;
  status: SegmentStatusName;
  // Seconds (docs/architecture/erd.md, 표기 규칙).
  expectedDuration: number;
  changeoverDuration: number;
}

// Planned start of each segment, in cue sheet order (docs/domain/aggregates.md, 예정 시각). The first
// segment starts with the show; each later one adds the expected length and changeover of the one
// before. Skipped segments are left out of the count and have none (D7). Without a show start there
// is no plan yet.
export function plannedStarts(startsAt: Date | null, ordered: readonly TimedSegment[]): Map<string, Date | null> {
  const planned = new Map<string, Date | null>();
  let next = startsAt?.getTime();
  for (const segment of ordered) {
    if (segment.status === 'SKIPPED' || next === undefined) {
      planned.set(segment.segmentId, null);
      continue;
    }
    planned.set(segment.segmentId, new Date(next));
    next += (segment.expectedDuration + segment.changeoverDuration) * 1000;
  }
  return planned;
}

export interface BookingInfo {
  status: BookingStatusName;
  opensAt: Date | null;
}

// What the show page says about booking. A show without booking says nothing. Ticket allocation and
// the booking opening (UC-08) are not built yet, so a free general admission show is published with
// booking not open (UC-07). OPEN, SOLD_OUT and the opening time come with UC-08. Booking closes when the
// show ends (phase ENDED, R49).
export function bookingInfo(show: { ticketingMode: TicketingModeName }, phase: ShowPhaseName | null): BookingInfo | null {
  if (show.ticketingMode === 'NONE') return null;
  return { status: phase === 'ENDED' ? 'CLOSED' : 'NOT_OPEN', opensAt: null };
}

export type PublishRefusal =
  | { code: 'INVALID_SHOW_STATUS'; showStatus: ShowStatusName }
  | { code: 'PUBLISH_REQUIREMENTS_MISSING'; missingFields: PublishField[] };

// Why publishing changed nothing, judged on the show as it is now. Only a draft is published (R9),
// and it needs a date and a venue (docs/domain/aggregates.md, 공연 상태 전이).
export function publishRefusal(show: {
  status: ShowStatusName;
  startsAt: Date | null;
  venueName: string | null;
}): PublishRefusal | undefined {
  if (show.status !== 'DRAFT') return { code: 'INVALID_SHOW_STATUS', showStatus: show.status };
  const missingFields = (['startsAt', 'venueName'] as const).filter((field) => show[field] === null);
  if (missingFields.length > 0) return { code: 'PUBLISH_REQUIREMENTS_MISSING', missingFields };
  return undefined;
}

export interface ArtistProfile {
  artistId: string;
  slug: string;
  name: string;
  tagline: string | null;
  photoKey: string | null;
  bio: string | null;
}

export interface SetlistRow extends TimedSegment {
  position: number;
  title: string;
}

export interface PageSegment {
  segmentId: string;
  position: number;
  title: string;
  status: SegmentStatusName;
  plannedStartAt: Date | null;
  artists: { artistId: string; slug: string; name: string }[];
}

const byName = new Intl.Collator('ko');

// The performers of the show page: the lineup in its order (docs/domain/glossary.md, 출연자, D27).
// A profile the club no longer has is left out.
export function lineupProfiles(lineup: readonly string[], profiles: readonly ArtistProfile[]): ArtistProfile[] {
  const profileOf = new Map(profiles.map((profile) => [profile.artistId, profile]));
  return lineup.flatMap((artistId) => {
    const profile = profileOf.get(artistId);
    return profile ? [profile] : [];
  });
}

// The setlist of the show page, until #153 takes it away. The artists of one segment come by name.
// Segments keep only what audiences see: no staff notes, lengths or actual times
// (docs/architecture/api.md, 관객 응답). Appearances no longer make performers: the lineup does.
export function pageSetlist(
  startsAt: Date | null,
  segments: readonly SetlistRow[],
  appearances: readonly { segmentId: string; artistId: string }[],
  profiles: readonly ArtistProfile[],
): PageSegment[] {
  const ordered = [...segments].sort((a, b) => a.position - b.position);
  const planned = plannedStarts(startsAt, ordered);
  const profileOf = new Map(profiles.map((profile) => [profile.artistId, profile]));
  return ordered.map((segment) => {
    const artists = appearances
      .filter((appearance) => appearance.segmentId === segment.segmentId)
      .map((appearance) => profileOf.get(appearance.artistId))
      .filter((profile): profile is ArtistProfile => profile !== undefined)
      .sort((a, b) => byName.compare(a.name, b.name) || a.artistId.localeCompare(b.artistId));
    return {
      segmentId: segment.segmentId,
      position: segment.position,
      title: segment.title,
      status: segment.status,
      plannedStartAt: planned.get(segment.segmentId) ?? null,
      artists: artists.map(({ artistId, slug, name }) => ({ artistId, slug, name })),
    };
  });
}
