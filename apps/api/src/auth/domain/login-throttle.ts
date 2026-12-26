import { login, retryAfterSeconds } from './limits.js';

// Recent login tries per email and client address, kept in this process's memory.
// The key is never one email alone: a stranger failing on purpose from another address must not
// keep a staff member out on show day (docs/architecture/api.md, 운영진 로그인).
// Nothing here is written to the database or to logs.
export class LoginThrottle {
  private readonly tries = new Map<string, Date[]>();

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly maxKeys = 10_000,
  ) {}

  // Counts one try and returns 0, or returns the seconds to wait if five tries in the window have
  // not succeeded. A try is counted before the password is checked, so tries sent at once cannot
  // get past five.
  take(email: string, client: string): number {
    const id = key(email, client);
    const now = this.now();
    const times = this.recent(id, now);
    const wait = retryAfterSeconds(times, now, [login]);
    if (wait > 0) return wait;
    this.tries.delete(id);
    this.tries.set(id, [...times, now].slice(-login.limit));
    // A Map keeps insertion order, so the first keys are the ones tried least recently.
    while (this.tries.size > this.maxKeys) {
      const oldest = this.tries.keys().next().value;
      if (oldest === undefined) break;
      this.tries.delete(oldest);
    }
    return 0;
  }

  // A correct password forgets the tries of that email and client.
  succeeded(email: string, client: string) {
    this.tries.delete(key(email, client));
  }

  get size(): number {
    return this.tries.size;
  }

  private recent(id: string, now: Date): Date[] {
    const since = now.getTime() - login.windowMs;
    return (this.tries.get(id) ?? []).filter((time) => time.getTime() > since);
  }
}

function key(email: string, client: string) {
  return `${email}\n${client}`;
}
