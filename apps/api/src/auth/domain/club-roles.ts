// Rules for club roles and show leads when a member is changed or removed (UC-02, R2, R3).
// The service locks the rows first and passes them in. No Nest, Drizzle or pg here.

export type ClubRoleName = 'ADMIN' | 'MEMBER';

// Taking ADMIN away from target leaves the club without an admin (R2).
// admins are the club's ADMIN rows as locked by this request.
export function leavesNoAdmin(admins: readonly string[], target: string): boolean {
  return admins.length === 1 && admins[0] === target;
}

// The shows where accountId is the only lead, in identifier order (R3, LAST_LEAD showIds).
// leads are the LEAD rows of every show the account leads, as locked by this request.
export function showsLedOnlyBy(
  accountId: string,
  leads: readonly { showId: string; accountId: string }[],
): string[] {
  const byShow = new Map<string, Set<string>>();
  for (const lead of leads) {
    const accounts = byShow.get(lead.showId) ?? new Set<string>();
    accounts.add(lead.accountId);
    byShow.set(lead.showId, accounts);
  }
  return [...byShow]
    .filter(([, accounts]) => accounts.size === 1 && accounts.has(accountId))
    .map(([showId]) => showId)
    .sort();
}

const names = new Intl.Collator('ko');

// Member lists show admins first, then members, each by name and then email.
export function compareMembers(
  a: { role: ClubRoleName; name: string; email: string },
  b: { role: ClubRoleName; name: string; email: string },
): number {
  return rank(a.role) - rank(b.role) || names.compare(a.name, b.name) || a.email.localeCompare(b.email);
}

const rank = (role: ClubRoleName) => (role === 'ADMIN' ? 0 : 1);
