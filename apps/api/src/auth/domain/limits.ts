// How often an email or a phone may ask for a code and how long a code, a token and a session last
// (docs/architecture/api.md, 이메일 인증, 휴대전화 인증 and 운영진 로그인). No Nest, Drizzle or pg here.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const verification = {
  codeLifetimeMs: 10 * MINUTE,
  maxAttempts: 5,
  tokenLifetimeMs: 30 * MINUTE,
  // One request per 60 seconds and ten per 24 hours for the same purpose and email.
  // Ten codes with five attempts each bound guesses against one email to 50 a day.
  windows: [
    { limit: 1, windowMs: MINUTE },
    { limit: 10, windowMs: DAY },
  ],
} as const;

// Text message codes (D49, R56, R65). A text costs money and reaches a person, so the limits are per
// number, per account email and per client address (docs/adr/0018-phone-verification.md).
export const phoneVerification = {
  codeLifetimeMs: 3 * MINUTE,
  maxAttempts: 5,
  tokenLifetimeMs: 30 * MINUTE,
  // One text per 60 seconds and five a day to the same number.
  phoneWindows: [
    { limit: 1, windowMs: MINUTE },
    { limit: 5, windowMs: DAY },
  ],
  // Ten a day for the same account, or the same verified email while signing up.
  emailWindows: [{ limit: 10, windowMs: DAY }],
  // Twenty an hour from the same client address, counted in memory.
  client: { limit: 20, windowMs: HOUR },
} as const;

export const session = {
  idleMs: 7 * DAY,
  absoluteMs: 30 * DAY,
  // last_used_at is written at most once an hour, so a session in use is not updated per request.
  touchIntervalMs: HOUR,
} as const;

export const login = {
  // Five failures for the same email from the same client within 15 minutes hold that pair back
  // until the oldest of them is 15 minutes old. Other clients can still sign in to that email.
  limit: 5,
  windowMs: 15 * MINUTE,
} as const;

export interface Window {
  limit: number;
  windowMs: number;
}

// Seconds until one more event fits in every window, or 0 if it fits now.
// times are earlier events, in any order.
export function retryAfterSeconds(times: readonly Date[], now: Date, windows: readonly Window[]): number {
  let waitMs = 0;
  for (const { limit, windowMs } of windows) {
    const inWindow = times
      .map((time) => time.getTime())
      .filter((time) => time > now.getTime() - windowMs)
      .sort((a, b) => b - a);
    if (inWindow.length < limit) continue;
    // The newest `limit` events fill the window; the oldest of them has to leave it.
    const leaves = inWindow[limit - 1] + windowMs;
    waitMs = Math.max(waitMs, leaves - now.getTime());
  }
  return Math.ceil(waitMs / SECOND);
}

// When a session ends if it is not used again: 7 days after its last use, never after the absolute end.
export function sessionEndsAt(lastUsedAt: Date, absoluteEnd: Date): Date {
  return new Date(Math.min(lastUsedAt.getTime() + session.idleMs, absoluteEnd.getTime()));
}

export function needsTouch(lastUsedAt: Date, now: Date): boolean {
  return now.getTime() - lastUsedAt.getTime() >= session.touchIntervalMs;
}
