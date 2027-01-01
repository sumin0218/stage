// Publishing (UC-07, R9, R58) and the publish readiness the studio shows before it (D41). No Nest,
// Drizzle or pg here.
//
// The conditions are the show's own values and, for a show with free tickets, the booking ticketing
// keeps (docs/adr/0015-publish-readiness-port.md). Readiness is never stored: it is read from those
// values each time (glossary, 공개 준비 항목), so what the studio shows and why a publish is refused agree.
import type { ShowStatusName, TicketingModeName } from './show-update.js';

// The show's values publishing needs, as PUBLISH_REQUIREMENTS_MISSING names them. The name and the
// address are NOT NULL and never missing. A published show keeps them all (R58).
export const showPublishFields = ['startsAt', 'endsAt', 'venueName', 'description', 'venueGuide', 'notice'] as const;
export type ShowPublishField = (typeof showPublishFields)[number];
export type BookingPublishField = 'capacity' | 'bookingOpensAt';
export type PublishField = ShowPublishField | BookingPublishField;

// The inventory root of a show as ticketing keeps it (UC-08). None until its first save.
export interface BookingReadiness {
  capacity: number;
  bookingOpensAt: Date | null;
}

export interface PublishValues {
  ticketingMode: TicketingModeName;
  startsAt: Date | null;
  endsAt: Date | null;
  venueName: string | null;
  description: string | null;
  venueGuide: string | null;
  notice: string | null;
}

// What a show with free tickets still needs from its booking: someone can book, and booking opens at a
// known time. A show without tickets needs neither. Ticketing refuses a save that would clear them on a
// published show with the same function, so the rule lives here only.
export function missingBooking(
  ticketingMode: TicketingModeName,
  booking: BookingReadiness | undefined,
): BookingPublishField[] {
  if (ticketingMode === 'NONE') return [];
  const missing: BookingPublishField[] = [];
  if (!booking || booking.capacity < 1) missing.push('capacity');
  if (!booking?.bookingOpensAt) missing.push('bookingOpensAt');
  return missing;
}

// Every value publishing still needs, the show's first in showPublishFields order, then the booking's.
// The end after the start is kept by shows_ends_at_check, so both being set is enough.
export function missingForPublish(show: PublishValues, booking: BookingReadiness | undefined): PublishField[] {
  return [...showPublishFields.filter((field) => show[field] === null), ...missingBooking(show.ticketingMode, booking)];
}

export type PublishRefusal =
  | { code: 'INVALID_SHOW_STATUS'; showStatus: ShowStatusName }
  | { code: 'PUBLISH_REQUIREMENTS_MISSING'; missingFields: PublishField[] };

// Why a show is not published: only a draft is (R9), and it meets the conditions (R58).
export function publishRefusal(
  show: PublishValues & { status: ShowStatusName },
  booking: BookingReadiness | undefined,
): PublishRefusal | undefined {
  if (show.status !== 'DRAFT') return { code: 'INVALID_SHOW_STATUS', showStatus: show.status };
  const missingFields = missingForPublish(show, booking);
  if (missingFields.length > 0) return { code: 'PUBLISH_REQUIREMENTS_MISSING', missingFields };
  return undefined;
}

// The five items of the show preparation page, in the order it lists them (D41).
export const readinessItems = ['BASIC', 'SCHEDULE', 'DESCRIPTION', 'GUIDE', 'BOOKING'] as const;
export type ReadinessItemKey = (typeof readinessItems)[number];

const itemFields: Record<ReadinessItemKey, readonly PublishField[]> = {
  BASIC: [],
  SCHEDULE: ['startsAt', 'endsAt', 'venueName'],
  DESCRIPTION: ['description'],
  GUIDE: ['venueGuide', 'notice'],
  BOOKING: ['capacity', 'bookingOpensAt'],
};

export interface ReadinessItem {
  key: ReadinessItemKey;
  done: boolean;
  missingFields: PublishField[];
}

export interface Readiness {
  items: ReadinessItem[];
  // Items not done.
  remaining: number;
  // The first item not done: the next thing to do. Null when the show can be published.
  next: ReadinessItemKey | null;
}

// Each item is done when none of its values is missing. A published show has every item done.
export function readiness(show: PublishValues, booking: BookingReadiness | undefined): Readiness {
  const missing = new Set(missingForPublish(show, booking));
  const items = readinessItems.map((key) => {
    const missingFields = itemFields[key].filter((field) => missing.has(field));
    return { key, done: missingFields.length === 0, missingFields };
  });
  const open = items.filter((item) => !item.done);
  return { items, remaining: open.length, next: open[0]?.key ?? null };
}
