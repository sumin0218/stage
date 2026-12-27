// Rules for changing a show's info (UC-04, R10). No Nest, Drizzle or pg here.
//
// PATCH /studio/shows/{showId} is one conditional UPDATE. The guard below goes into its WHERE, so
// a show published or ended while the request waited for the row is checked as it is after that
// change (READ COMMITTED checks WHERE again on the newest row). When no row changes, refusal() reads
// the show again and names the reason.

export type ShowStatusName = 'DRAFT' | 'PUBLISHED' | 'ENDED';
export type TicketingModeName = 'FREE_GENERAL_ADMISSION' | 'NONE';

// The fields sent, and only those. null clears a value.
export interface ShowPatch {
  name?: string;
  ticketingMode?: TicketingModeName;
  startsAt?: Date | null;
  venueName?: string | null;
  venueGuide?: string | null;
  theme?: 'UNDERGROUND';
  accentColor?: string | null;
  description?: string | null;
  notice?: string | null;
}

export interface UpdateGuard {
  // Set when the mode is sent: the show must be a draft or already have this mode (R10).
  ticketingMode?: TicketingModeName;
  // The show must be a draft: a published show keeps its date and venue (게시 조건).
  draftOnly: boolean;
}

// An ended show is never changed, whatever the patch; the repository always adds that condition.
export function updateGuard(patch: ShowPatch): UpdateGuard {
  return {
    ticketingMode: patch.ticketingMode,
    draftOnly: patch.startsAt === null || patch.venueName === null,
  };
}

export type Refusal = 'INVALID_SHOW_STATUS' | 'TICKETING_MODE_LOCKED' | 'PUBLISH_REQUIREMENTS_MISSING';

// Why the guarded UPDATE changed nothing, judged on the show as it is now. A show only moves forward
// (R9) and a published show keeps its mode, so the reason found now is one the UPDATE also met.
export function refusal(
  show: { status: ShowStatusName; ticketingMode: TicketingModeName },
  patch: ShowPatch,
): Refusal | undefined {
  if (show.status === 'ENDED') return 'INVALID_SHOW_STATUS';
  if (show.status === 'DRAFT') return undefined;
  if (patch.ticketingMode !== undefined && patch.ticketingMode !== show.ticketingMode) return 'TICKETING_MODE_LOCKED';
  if (patch.startsAt === null || patch.venueName === null) return 'PUBLISH_REQUIREMENTS_MISSING';
  return undefined;
}
