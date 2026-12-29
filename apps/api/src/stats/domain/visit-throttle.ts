// How many visits one client address may record for one show (docs/architecture/api.md, 통계).
// Generous, because a school network can put a whole audience behind one address. No Nest here.
export const visitReferral = {
  limit: 20,
  windowMs: 60 * 1000,
  // How often keys whose window has passed are removed, so an address leaves memory within this
  // long after its last visit is a minute old, even if nothing more is sent.
  sweepMs: 10 * 1000,
} as const;

// Recent visit referrals per client address and show, kept in this process's memory only, so that
// one client cannot send visits in a loop to swell a performer's count. Nothing here is written to
// the database or to logs (R37). sweep() forgets a key once its last visit has left the window; the
// stats service runs it every sweepMs.
export class VisitThrottle {
  private readonly visits = new Map<string, number[]>();

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly maxKeys = 10_000,
  ) {}

  // Counts one visit and returns 0, or returns the seconds to wait if the client has already sent
  // the limit for this show within the window. A visit is counted before the show is looked up.
  take(client: string, showId: string): number {
    this.sweep();
    // PostgreSQL reads a uuid in any letter case as the same show, so the key does too.
    const id = `${client}\n${showId.toLowerCase()}`;
    const now = this.now().getTime();
    const since = now - visitReferral.windowMs;
    // Kept oldest first, and never more than the limit.
    const times = (this.visits.get(id) ?? []).filter((time) => time > since);
    if (times.length >= visitReferral.limit) {
      return Math.ceil((times[0]! + visitReferral.windowMs - now) / 1000);
    }
    this.visits.delete(id);
    this.visits.set(id, [...times, now].slice(-visitReferral.limit));
    // A Map keeps insertion order, so the first keys are the ones used least recently.
    while (this.visits.size > this.maxKeys) {
      const oldest = this.visits.keys().next().value;
      if (oldest === undefined) break;
      this.visits.delete(oldest);
    }
    return 0;
  }

  // Forgets every key whose last visit has left the window. A key moves to the end of the Map on
  // each counted visit, so the keys are in order of their last visit and this stops at the first
  // one still in its window.
  sweep(): void {
    const since = this.now().getTime() - visitReferral.windowMs;
    for (const [id, times] of this.visits) {
      if (times[times.length - 1]! > since) break;
      this.visits.delete(id);
    }
  }

  get size(): number {
    return this.visits.size;
  }
}
