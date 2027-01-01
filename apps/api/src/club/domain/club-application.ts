// Rules for club applications (UC-30). No Nest, Drizzle or pg here.

export type ClubApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

// D34 and openapi.yaml ClubGenre: chosen on the application and kept once approved (정할 것 26).
export const clubGenres = ['HIP_HOP', 'BAND', 'DANCE', 'CLASSICAL', 'THEATER', 'MUSICAL', 'VOCAL_CHOIR', 'TRADITIONAL'] as const;
export type ClubGenre = (typeof clubGenres)[number];

// R44: an application is decided once, while it is pending.
export function decisionRefusal(status: ClubApplicationStatus): 'APPLICATION_DECIDED' | undefined {
  return status === 'PENDING' ? undefined : 'APPLICATION_DECIDED';
}

// R54: only a rejected application is filed again. A pending one is still waiting (R42), and an
// approved one already made its club.
export function reapplyRefusal(
  status: ClubApplicationStatus,
): 'APPLICATION_PENDING' | 'APPLICATION_NOT_REJECTED' | undefined {
  if (status === 'REJECTED') return undefined;
  return status === 'PENDING' ? 'APPLICATION_PENDING' : 'APPLICATION_NOT_REJECTED';
}

// D51: the Instagram address of a club is its profile page, https://instagram.com/{account}, so the
// screens can show the account as @{account}. A query such as a share code is allowed.
const instagramHosts = new Set(['instagram.com', 'www.instagram.com']);
export function isInstagramProfile(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && instagramHosts.has(url.hostname) && /^\/[A-Za-z0-9._]{1,30}\/?$/.test(url.pathname);
}

const names = new Intl.Collator('ko');

// The admin club list, by name and then by slug so equal names keep one order.
export function compareClubs(a: { name: string; slug: string }, b: { name: string; slug: string }): number {
  return names.compare(a.name, b.name) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}
