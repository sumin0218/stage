// What the worker does after a send fails (docs/architecture/erd.md, 검표, 알림, 통계).
// The wait starts at 30 seconds and grows fourfold up to an hour: 30 s, 2 min, 8 min, 32 min, then hourly.
// The eighth failure stops the event as FAILED, about 3 hours 40 minutes after the first attempt.

export const MAX_ATTEMPTS = 8;
const FIRST_DELAY_MS = 30_000;
const MAX_DELAY_MS = 60 * 60_000;

export type AfterFailure = { retry: true; delayMs: number } | { retry: false };

// failedAttempts includes the failure just seen. A permanent failure, such as a rejected recipient,
// would fail the same way again, so it stops at once.
export function afterFailure(failedAttempts: number, permanent: boolean): AfterFailure {
  if (permanent || failedAttempts >= MAX_ATTEMPTS) return { retry: false };
  return { retry: true, delayMs: Math.min(FIRST_DELAY_MS * 4 ** (failedAttempts - 1), MAX_DELAY_MS) };
}
