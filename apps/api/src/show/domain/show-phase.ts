// The show phase (R49, UC-40) and the schedule rule (R48). No Nest, Drizzle or pg here.
//
// The phase is never stored. Every server decision that depends on whether a show has ended reads it
// from here, with the API server's clock taken once per request: the edit and poster locks, booking
// CLOSED and the order of my shows (docs/domain/aggregates.md, 공연 진행 상태).
import type { ShowStatusName } from './show-update.js';

export type ShowPhaseName = 'SCHEDULED' | 'IN_PROGRESS' | 'ENDED';

export interface Scheduled {
  status: ShowStatusName;
  startsAt: Date | null;
  endsAt: Date | null;
}

// Half-open [startsAt, endsAt), compared as instants (UTC), so the start second is in progress and the
// end second is ended. A draft has no phase. A stored ENDED (retiring, #153) stays ended. A published
// show always has a start; one without an end (published before ends were asked for) never ends.
export function showPhase(show: Scheduled, now: Date): ShowPhaseName | null {
  if (show.status === 'DRAFT') return null;
  if (show.status === 'ENDED') return 'ENDED';
  const at = now.getTime();
  if (show.endsAt && at >= show.endsAt.getTime()) return 'ENDED';
  if (show.startsAt && at >= show.startsAt.getTime()) return 'IN_PROGRESS';
  return 'SCHEDULED';
}

// R48: the end comes after the start; the same instant is refused. Only judged when both are set.
export function scheduleIsValid(startsAt: Date | null, endsAt: Date | null): boolean {
  return !startsAt || !endsAt || endsAt.getTime() > startsAt.getTime();
}

export const scheduleMessage = '종료 예정 시각은 시작 예정 시각보다 늦어야 합니다.';
