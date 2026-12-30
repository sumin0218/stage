// Rules for changing a show's info (UC-04, UC-40, R10, R48). No Nest, Drizzle or pg here.
//
// PATCH /studio/shows/{showId} is one conditional UPDATE. The guard below goes into its WHERE, so
// a show published, rescheduled or ended while the request waited for the row is checked as it is
// after that change (READ COMMITTED checks WHERE again on the newest row). When no row changes,
// refusal() reads the show again and names the reason.
import { scheduleIsValid, scheduleMessage, showPhase, type ShowPhaseName } from './show-phase.js';

export type ShowStatusName = 'DRAFT' | 'PUBLISHED' | 'ENDED';
export type TicketingModeName = 'FREE_GENERAL_ADMISSION' | 'NONE';
// What publishing needs. The planned end joins them once the studio sends it (decision 15).
export type PublishField = 'startsAt' | 'venueName';

// The fields sent, and only those. null clears a value.
export interface ShowPatch {
  name?: string;
  ticketingMode?: TicketingModeName;
  startsAt?: Date | null;
  endsAt?: Date | null;
  venueName?: string | null;
  venueGuide?: string | null;
  theme?: 'UNDERGROUND';
  accentColor?: string | null;
  description?: string | null;
  notice?: string | null;
}

export interface UpdateGuard {
  // The API server's clock for this request. A published show whose end is at or before it has ended
  // and takes no change (decision 16); a draft has no phase and is always changed, and a published show
  // without an end never ends.
  now: Date;
  // Set when the mode is sent: the show must be a draft or already have this mode (R10).
  ticketingMode?: TicketingModeName;
  // The show must be a draft: a published show keeps its schedule and venue (공개 조건).
  draftOnly: boolean;
  // R48 against the stored half the patch leaves alone: the stored start must be before this end, or
  // the stored end after this start. Sending both is checked on the request itself.
  startsBefore?: Date;
  endsAfter?: Date;
}

export function updateGuard(patch: ShowPatch, now: Date): UpdateGuard {
  return {
    now,
    ticketingMode: patch.ticketingMode,
    draftOnly: publishFields.some((field) => patch[field] === null),
    startsBefore: patch.startsAt === undefined ? (patch.endsAt ?? undefined) : undefined,
    endsAfter: patch.endsAt === undefined ? (patch.startsAt ?? undefined) : undefined,
  };
}

// The error code and the fields docs/architecture/api.md gives it.
export type Refusal =
  | { code: 'INVALID_SHOW_STATUS'; showStatus: ShowStatusName; showPhase: ShowPhaseName | null }
  | { code: 'TICKETING_MODE_LOCKED' }
  | { code: 'PUBLISH_REQUIREMENTS_MISSING'; missingFields: PublishField[] }
  | { code: 'VALIDATION_FAILED'; errors: { field: 'endsAt'; message: string }[] };

const publishFields = ['startsAt', 'venueName'] as const satisfies readonly PublishField[];

// Why the guarded UPDATE changed nothing, judged on the show as it is now and with the request's clock.
// A show only moves forward (R9), a published show keeps its mode, and an ended show never starts again
// because it takes no change, so the reason found now is one the UPDATE also met.
export function refusal(
  show: { status: ShowStatusName; ticketingMode: TicketingModeName; startsAt: Date | null; endsAt: Date | null },
  patch: ShowPatch,
  now: Date,
): Refusal | undefined {
  const phase = showPhase(show, now);
  if (phase === 'ENDED') return { code: 'INVALID_SHOW_STATUS', showStatus: show.status, showPhase: phase };
  if (show.status !== 'DRAFT') {
    if (patch.ticketingMode !== undefined && patch.ticketingMode !== show.ticketingMode) {
      return { code: 'TICKETING_MODE_LOCKED' };
    }
    // A published show has both, so the missing ones are those the patch clears.
    const missingFields = publishFields.filter((field) => patch[field] === null);
    if (missingFields.length > 0) return { code: 'PUBLISH_REQUIREMENTS_MISSING', missingFields };
  }
  const startsAt = patch.startsAt === undefined ? show.startsAt : patch.startsAt;
  const endsAt = patch.endsAt === undefined ? show.endsAt : patch.endsAt;
  if (!scheduleIsValid(startsAt, endsAt)) {
    return { code: 'VALIDATION_FAILED', errors: [{ field: 'endsAt', message: scheduleMessage }] };
  }
  return undefined;
}
