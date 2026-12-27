// Rules for club applications (UC-30). No Nest, Drizzle or pg here.

export type ClubApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

// R44: an application is decided once, while it is pending.
export function decisionRefusal(status: ClubApplicationStatus): 'APPLICATION_DECIDED' | undefined {
  return status === 'PENDING' ? undefined : 'APPLICATION_DECIDED';
}

const names = new Intl.Collator('ko');

// The admin club list, by name and then by slug so equal names keep one order.
export function compareClubs(a: { name: string; slug: string }, b: { name: string; slug: string }): number {
  return names.compare(a.name, b.name) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}
