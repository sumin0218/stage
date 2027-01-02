// Club role rules for member changes (UC-02, R2, R38, R39). The service takes the club's member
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

export type RoleRefusal = 'TARGET_IS_PRESIDENT' | 'TARGET_IS_OFFICER' | 'TARGET_NOT_OFFICER' | 'PRESIDENT_CANNOT_LEAVE';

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

// Leaving (D43): officers and members leave on their own; the president hands over first (R2).
export function leaveRefusal(own: ClubRoleName): RoleRefusal | undefined {
  return own === 'PRESIDENT' ? 'PRESIDENT_CANNOT_LEAVE' : undefined;
}

// The president hands over only to an officer (R38). The president itself is not an officer here.
export function handOverRefusal(target: ClubRoleName): RoleRefusal | undefined {
  return target === 'OFFICER' ? undefined : 'TARGET_NOT_OFFICER';
}

const names = new Intl.Collator('ko');
const rank: Record<ClubRoleName, number> = { PRESIDENT: 0, OFFICER: 1, MEMBER: 2 };

interface ListedMember {
  role: ClubRoleName;
  name: string;
  accountId: string;
}

// Member lists show the president, then officers, then members, each by name in 가나다 order and then
// account.
export function compareMembers(a: ListedMember, b: ListedMember): number {
  return rank[a.role] - rank[b.role] || names.compare(a.name, b.name) || a.accountId.localeCompare(b.accountId);
}

// D43: the member list a member reads starts with that member, then goes on like compareMembers.
export function memberListFor<T extends ListedMember>(members: readonly T[], viewerId: string): T[] {
  const first = (member: T) => (member.accountId === viewerId ? 0 : 1);
  return [...members].sort((a, b) => first(a) - first(b) || compareMembers(a, b));
}

// D28: the club home shows ten members a page.
export const memberPageSize = 10;

export interface MemberFilter {
  // A part of the real name. Case and the spaces around it do not count; empty means no filter.
  query?: string;
  role?: ClubRoleName;
}

const searchable = (text: string) => text.normalize('NFC').toLocaleLowerCase('ko');

// The member list narrowed by name and role. The order stays.
export function filterMembers<T extends ListedMember>(members: readonly T[], filter: MemberFilter): T[] {
  const part = searchable(filter.query?.trim() ?? '');
  return members.filter(
    (member) => (filter.role === undefined || member.role === filter.role) && (part === '' || searchable(member.name).includes(part)),
  );
}

// Page n, counted from 1. A page past the end is empty.
export function pageOf<T>(items: readonly T[], page: number, size = memberPageSize): T[] {
  return items.slice((page - 1) * size, page * size);
}
