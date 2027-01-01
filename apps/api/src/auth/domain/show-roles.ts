// Who may use a show's studio route (docs/architecture/api.md, 공연별 권한) and how show participants
// are listed (UC-05). No Nest, Drizzle or pg here.
import { isOfficer, type ClubRoleName } from './club-roles.js';

// LEAD 공연 대표, STAFF 스태프, ARTIST 아티스트 (D10). LEAD and STAFF are stored; ARTIST is computed
// from the lineup (decision 18, ADR 0011).
export type ShowRoleName = 'LEAD' | 'STAFF' | 'ARTIST';
export type StoredShowRoleName = Exclude<ShowRoleName, 'ARTIST'>;
// The role officers give and take back. The lead changes only by a lead change (R3).
export type ParticipantRoleName = Exclude<StoredShowRoleName, 'LEAD'>;
// The show values of x-stage-roles in openapi.yaml. SHOW_PARTICIPANT is any show role. OFFICER and
// PRESIDENT are club roles in the club that runs the show; OFFICER includes the president.
export type ShowAccess = 'SHOW_PARTICIPANT' | 'OFFICER' | 'PRESIDENT' | ShowRoleName;

// held are the account's roles in this show only, and clubRole its role in the club that runs this
// show, both read from the database for this request. One of the required values is enough. An
// officer holds the staff role in every show of its club without a stored row (D48, R55).
export function allowsShow(
  held: readonly ShowRoleName[],
  clubRole: ClubRoleName | undefined,
  required: readonly ShowAccess[],
): boolean {
  return heldAccess(held, clubRole, required).length > 0;
}

// The required values the account holds, in the order given. A route that lets several roles do
// different things looks at which ones.
export function heldAccess(
  held: readonly ShowRoleName[],
  clubRole: ClubRoleName | undefined,
  required: readonly ShowAccess[],
): ShowAccess[] {
  const roles = withOfficerStaff(held, clubRole);
  return required.filter((access) => {
    if (access === 'SHOW_PARTICIPANT') return roles.length > 0;
    if (access === 'OFFICER') return isOfficer(clubRole);
    if (access === 'PRESIDENT') return clubRole === 'PRESIDENT';
    return roles.includes(access);
  });
}

const roleOrder: readonly ShowRoleName[] = ['LEAD', 'STAFF', 'ARTIST'];

// Decision 18: a member whose linked artist profile is in the show's lineup holds the artist role
// there. show reads the lineup on every request and passes it in; the role is never stored, so
// assigning, removing and linking take effect at once.
export function withLineupRole(roles: readonly ShowRoleName[], inLineup: boolean): ShowRoleName[] {
  return sortRoles(inLineup && !roles.includes('ARTIST') ? [...roles, 'ARTIST'] : roles);
}

// D48, R55: an officer of the club that runs the show is its staff. The role is computed from the club
// role on every request and never stored for officers, so naming or taking back an officer reaches
// every show at once. A staff row stored while the account was a member stays (ADR 0013).
export function withOfficerStaff(roles: readonly ShowRoleName[], clubRole: ClubRoleName | undefined): ShowRoleName[] {
  return sortRoles(isOfficer(clubRole) && !roles.includes('STAFF') ? [...roles, 'STAFF'] : roles);
}

// Giving the staff role to an officer stores nothing, because it holds the role already (R55).
// Taking it back is refused: an officer stays staff while it is an officer.
export function staffChangeFor(
  clubRole: ClubRoleName | undefined,
  change: 'GRANT' | 'REMOVE',
): 'STORE' | 'NOTHING' | 'OFFICER_IS_STAFF' {
  if (!isOfficer(clubRole)) return 'STORE';
  return change === 'GRANT' ? 'NOTHING' : 'OFFICER_IS_STAFF';
}

// One account's roles in the order LEAD, STAFF, ARTIST (docs/architecture/api.md).
export function sortRoles(roles: readonly ShowRoleName[]): ShowRoleName[] {
  return [...roles].sort((a, b) => roleOrder.indexOf(a) - roleOrder.indexOf(b));
}

// A stored show role.
export interface ParticipantRole {
  accountId: string;
  role: StoredShowRoleName;
}

// A member of the club that runs the show.
export interface ClubPerson {
  accountId: string;
  email: string;
  name: string;
  role: ClubRoleName;
}

export interface Participant {
  accountId: string;
  email: string;
  name: string;
  // The account's role in the club that runs the show. The screen shows officers as staff that cannot
  // be taken back and the members added as staff apart (S116).
  clubRole: ClubRoleName;
  roles: ShowRoleName[];
}

const names = new Intl.Collator('ko');

// One entry per member with a show role, stored or computed: every officer is staff (R55). A stored
// role always belongs to a member (R4), so the club's members cover every row. The lead comes first,
// then by real name and account (UC-05 step 4).
export function participantsOf(stored: readonly ParticipantRole[], members: readonly ClubPerson[]): Participant[] {
  const storedRoles = new Map<string, ShowRoleName[]>();
  for (const { accountId, role } of stored) storedRoles.set(accountId, [...(storedRoles.get(accountId) ?? []), role]);
  const leads = (p: Participant) => (p.roles.includes('LEAD') ? 0 : 1);
  return members
    .map(({ accountId, email, name, role }) => ({
      accountId,
      email,
      name,
      clubRole: role,
      roles: withOfficerStaff(storedRoles.get(accountId) ?? [], role),
    }))
    .filter((p) => p.roles.length > 0)
    .sort((a, b) => leads(a) - leads(b) || names.compare(a.name, b.name) || a.accountId.localeCompare(b.accountId));
}
