// Who may use a show's studio route (docs/architecture/api.md, 공연별 권한). No Nest, Drizzle or pg here.
import { isOfficer, type ClubRoleName } from './club-roles.js';

export type ShowRoleName = 'LEAD' | 'STAGE_MANAGER' | 'DOOR_STAFF';
// The show values of x-stage-roles in openapi.yaml. SHOW_STAFF is any show role. OFFICER and
// PRESIDENT are club roles in the club that runs the show; OFFICER includes the president.
export type ShowAccess = 'SHOW_STAFF' | 'OFFICER' | 'PRESIDENT' | ShowRoleName;

// held are the account's roles in this show only, and clubRole its role in the club that runs this
// show, both read from the database for this request. One of the required values is enough.
export function allowsShow(
  held: readonly ShowRoleName[],
  clubRole: ClubRoleName | undefined,
  required: readonly ShowAccess[],
): boolean {
  return required.some((access) => {
    if (access === 'SHOW_STAFF') return held.length > 0;
    if (access === 'OFFICER') return isOfficer(clubRole);
    if (access === 'PRESIDENT') return clubRole === 'PRESIDENT';
    return held.includes(access);
  });
}
