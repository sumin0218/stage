// Rules for club applications (UC-30). No Nest, Drizzle or pg here.

export type ClubApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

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

const names = new Intl.Collator('ko');

// The admin club list, by name and then by slug so equal names keep one order.
export function compareClubs(a: { name: string; slug: string }, b: { name: string; slug: string }): number {
  return names.compare(a.name, b.name) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}
