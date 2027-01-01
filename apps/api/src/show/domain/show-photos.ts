// Show photos: the photos of the pamphlet, shown under the show description in the order they were
// added (D35, R60).

export const maxShowPhotos = 8;

// Whether a show with this many photos takes one more.
export function hasPhotoRoom(count: number): boolean {
  return count < maxShowPhotos;
}

// The position of a photo added now: after the largest, so taking a photo away leaves the order of the
// rest as it was and never reuses a position still held.
export function nextPhotoPosition(positions: readonly number[]): number {
  return positions.reduce((largest, position) => Math.max(largest, position), 0) + 1;
}
