import type { ErrorCode } from './error-codes.js';

// Fields a problem may carry next to code, title and status (Problem in openapi.yaml).
// Every API may send these. test/problem.test.ts keeps the lists equal to the spec.
export interface FieldError {
  field: string;
  message: string;
}

export interface PublicProblemFields {
  detail?: string;
  errors?: FieldError[];
  field?: string;
  remainingAttempts?: number;
  reason?: string;
  bookingOpensAt?: string | null;
  showStatus?: string;
  showPhase?: string | null;
}

// Fields only the studio API sends (StudioProblem). They never reach an attendee response.
export interface StudioProblemFields extends PublicProblemFields {
  ticketType?: string;
  remaining?: number;
  minimum?: number;
  artistId?: string;
  showIds?: string[];
  // PublishField in openapi.yaml: show/domain/publish.ts names them (R58).
  missingFields?: string[];
  checkedInAt?: string;
  cueSheet?: object;
  live?: object;
}

export const publicProblemFields = [
  'detail', 'errors', 'field', 'remainingAttempts', 'reason', 'bookingOpensAt', 'showStatus',
  'showPhase',
] as const satisfies readonly (keyof PublicProblemFields)[];

export const studioOnlyProblemFields = [
  'ticketType', 'remaining', 'minimum', 'artistId', 'showIds', 'missingFields', 'checkedInAt',
  'cueSheet', 'live',
] as const satisfies readonly Exclude<keyof StudioProblemFields, keyof PublicProblemFields>[];

export interface AppErrorOptions {
  // Seconds until the client may retry. Sent as the Retry-After header with RATE_LIMITED.
  retryAfter?: number;
}

// A rule the request broke. Services throw it; ProblemFilter turns it into application/problem+json.
// Put only values the caller may see into fields: never secrets, SQL text or another attendee's email.
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly fields: StudioProblemFields = {},
    readonly options: AppErrorOptions = {},
  ) {
    super(code);
    this.name = 'AppError';
  }
}
