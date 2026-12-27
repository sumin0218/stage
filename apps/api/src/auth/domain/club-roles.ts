// Club role rules for member changes (UC-02, R2, R3, R38, R39). The service takes the club's member
// lock, reads the roles and passes them in. No Nest, Drizzle or pg here.

export type ClubRoleName = 'PRESIDENT' | 'OFFICER' | 'MEMBER';

// When rights are talked about, 임원진 includes the president (docs/domain/glossary.md).
export function isOfficer(role: ClubRoleName | undefined): boolean {
  return role === 'PRESIDENT' || role === 'OFFICER';
}

// Who may do what to members (docs/architecture/contexts.md, 역할별 운영 API).
// Adding and expelling need an officer; naming officers and handing over need the president.
export function mayAct(actor: ClubRoleName | undefined, needs: 'OFFICER' | 'PRESIDENT'): boolean {
  return needs === 'PRESIDENT' ? actor === 'PRESIDENT' : isOfficer(actor);
}

export type RoleRefusal = 'TARGET_IS_PRESIDENT' | 'TARGET_IS_OFFICER' | 'TARGET_NOT_OFFICER';

// Naming an officer or taking it back. The president's row changes only by a hand-over (R2).
export function setRoleRefusal(target: ClubRoleName): RoleRefusal | undefined {
  return target === 'PRESIDENT' ? 'TARGET_IS_PRESIDENT' : undefined;
}

// Expelling reaches members only. An officer is first taken back by the president (R39), and the
// president is never expelled (R2).
export function expelRefusal(target: ClubRoleName): RoleRefusal | undefined {
  if (target === 'PRESIDENT') return 'TARGET_IS_PRESIDENT';
  if (target === 'OFFICER') return 'TARGET_IS_OFFICER';
  return undefined;
}

// The president hands over only to an officer (R38). The president itself is not an officer here.
export function handOverRefusal(target: ClubRoleName): RoleRefusal | undefined {
  return target === 'OFFICER' ? undefined : 'TARGET_NOT_OFFICER';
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
const rank: Record<ClubRoleName, number> = { PRESIDENT: 0, OFFICER: 1, MEMBER: 2 };

// Member lists show the president, then officers, then members, each by name and then account.
export function compareMembers(
  a: { role: ClubRoleName; name: string; accountId: string },
  b: { role: ClubRoleName; name: string; accountId: string },
): number {
  return rank[a.role] - rank[b.role] || names.compare(a.name, b.name) || a.accountId.localeCompare(b.accountId);
}
