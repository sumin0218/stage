// Who may use a show's studio route (docs/architecture/api.md, 공연별 권한) and how show participants
// are listed (UC-05). No Nest, Drizzle or pg here.
import { isOfficer, type ClubRoleName } from './club-roles.js';

// LEAD 공연 대표, STAFF 스태프, ARTIST 아티스트 (D10).
export type ShowRoleName = 'LEAD' | 'STAFF' | 'ARTIST';
// The roles officers give and take back. The lead changes only by a lead change (R3).
export type ParticipantRoleName = Exclude<ShowRoleName, 'LEAD'>;
// The show values of x-stage-roles in openapi.yaml. SHOW_PARTICIPANT is any show role. OFFICER and
// PRESIDENT are club roles in the club that runs the show; OFFICER includes the president.
export type ShowAccess = 'SHOW_PARTICIPANT' | 'OFFICER' | 'PRESIDENT' | ShowRoleName;

// held are the account's roles in this show only, and clubRole its role in the club that runs this
// show, both read from the database for this request. One of the required values is enough.
export function allowsShow(
  held: readonly ShowRoleName[],
  clubRole: ClubRoleName | undefined,
  required: readonly ShowAccess[],
): boolean {
  return heldAccess(held, clubRole, required).length > 0;
}

// The required values the account holds, in the order given. A route that lets several roles do
// different things, such as the cue sheet (UC-06), looks at which ones.
export function heldAccess(
  held: readonly ShowRoleName[],
  clubRole: ClubRoleName | undefined,
  required: readonly ShowAccess[],
): ShowAccess[] {
  return required.filter((access) => {
    if (access === 'SHOW_PARTICIPANT') return held.length > 0;
    if (access === 'OFFICER') return isOfficer(clubRole);
    if (access === 'PRESIDENT') return clubRole === 'PRESIDENT';
    return held.includes(access);
  });
}

const roleOrder: readonly ShowRoleName[] = ['LEAD', 'STAFF', 'ARTIST'];

// Decision 18: a member whose linked artist profile is in the show's lineup holds the artist role
// there. show reads the lineup on every request and passes it in; the role is never stored for it, so
// assigning, removing and linking take effect at once. A stored ARTIST role (show_participants) still
// counts until #153 takes those rows away.
export function withLineupRole(stored: readonly ShowRoleName[], inLineup: boolean): ShowRoleName[] {
  return sortRoles(inLineup && !stored.includes('ARTIST') ? [...stored, 'ARTIST'] : stored);
}

// One account's roles in the order LEAD, STAFF, ARTIST (docs/architecture/api.md).
export function sortRoles(roles: readonly ShowRoleName[]): ShowRoleName[] {
  return [...roles].sort((a, b) => roleOrder.indexOf(a) - roleOrder.indexOf(b));
}

export interface ParticipantRole {
  accountId: string;
  email: string;
  name: string;
  role: ShowRoleName;
}

export interface Participant {
  accountId: string;
  email: string;
  name: string;
  roles: ShowRoleName[];
}

const names = new Intl.Collator('ko');

// One entry per account: the lead first, then by real name and account (UC-05 step 4).
export function participantsOf(rows: readonly ParticipantRole[]): Participant[] {
  const byAccount = new Map<string, Participant>();
  for (const { accountId, email, name, role } of rows) {
    const participant = byAccount.get(accountId) ?? { accountId, email, name, roles: [] };
    participant.roles.push(role);
    byAccount.set(accountId, participant);
  }
  const leads = (p: Participant) => (p.roles.includes('LEAD') ? 0 : 1);
  return [...byAccount.values()]
    .map((p) => ({ ...p, roles: sortRoles(p.roles) }))
    .sort((a, b) => leads(a) - leads(b) || names.compare(a.name, b.name) || a.accountId.localeCompare(b.accountId));
}
