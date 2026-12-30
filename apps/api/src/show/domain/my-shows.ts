// The order of the lists on the studio home (GET /studio/me). No Nest, Drizzle or pg here.
import type { ShowPhaseName } from './show-phase.js';

export interface Orderable {
  name: string;
  startsAt: Date | null;
  // From showPhase with the request's clock; null for a draft.
  phase: ShowPhaseName | null;
}

const names = new Intl.Collator('ko');

// Shows not ended yet come first, the nearest date first; one with no date yet comes after them.
// Ended shows (phase ENDED, R49) follow, the latest first. Equal dates fall back to the name.
export function compareMyShows(a: Orderable, b: Orderable): number {
  return rank(a) - rank(b) || byDate(a, b) || names.compare(a.name, b.name);
}

export function compareByName(a: { name: string }, b: { name: string }): number {
  return names.compare(a.name, b.name);
}

function rank(show: Orderable) {
  if (show.phase === 'ENDED') return 2;
  return show.startsAt ? 0 : 1;
}

function byDate(a: Orderable, b: Orderable) {
  if (!a.startsAt || !b.startsAt) return 0;
  const difference = a.startsAt.getTime() - b.startsAt.getTime();
  return a.phase === 'ENDED' ? -difference : difference;
}
