import { phoneVerification, retryAfterSeconds } from './limits.js';

// Verification texts asked for per client address, kept in this process's memory (R65). The address
// is never written to the database or to logs (docs/architecture/erd.md, 개인정보). With several API
// processes each counts on its own (docs/adr/0018-phone-verification.md).
export class PhoneSendThrottle {
  private readonly requests = new Map<string, Date[]>();

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly maxKeys = 10_000,
  ) {}

  // Counts one request and returns 0, or returns the seconds to wait. Every request counts, also one
  // refused afterwards, so one address cannot try more than 20 numbers an hour.
  take(client: string): number {
    const now = this.now();
    const since = now.getTime() - phoneVerification.client.windowMs;
    const times = (this.requests.get(client) ?? []).filter((time) => time.getTime() > since);
    const wait = retryAfterSeconds(times, now, [phoneVerification.client]);
    if (wait > 0) return wait;
    this.requests.delete(client);
    this.requests.set(client, [...times, now].slice(-phoneVerification.client.limit));
    // A Map keeps insertion order, so the first keys are the ones that asked least recently.
    while (this.requests.size > this.maxKeys) {
      const oldest = this.requests.keys().next().value;
      if (oldest === undefined) break;
      this.requests.delete(oldest);
    }
    return 0;
  }

  get size(): number {
    return this.requests.size;
  }
}
