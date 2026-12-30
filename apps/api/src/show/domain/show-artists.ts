// A show's lineup: the artist profiles assigned to it, in order (D27, R50). No Nest, Drizzle or pg here.

export interface LineupRow {
  artistId: string;
  position: number;
  createdAt: Date;
}

// The lineup order: by position, then by when the artist was assigned, then by id. The show service
// keeps positions 0, 1, 2…; the tie-breakers only make the order total.
export function lineupOrder(rows: readonly LineupRow[]): string[] {
  return [...rows]
    .sort(
      (a, b) =>
        a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime() || a.artistId.localeCompare(b.artistId),
    )
    .map((row) => row.artistId);
}

// A new order names every artist of the lineup once and no other. Anything else means the lineup
// changed since the client read it (LINEUP_CHANGED).
export function isReorderOf(current: readonly string[], requested: readonly string[]): boolean {
  const wanted = new Set(requested);
  return wanted.size === requested.length && requested.length === current.length && current.every((id) => wanted.has(id));
}

