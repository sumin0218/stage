// Who may use a show's studio route (docs/architecture/api.md, 공연별 권한). No Nest, Drizzle or pg here.

export type ShowRoleName = 'LEAD' | 'STAGE_MANAGER' | 'DOOR_STAFF';
// The show values of x-stage-roles in openapi.yaml. SHOW_STAFF is any show role.
export type ShowAccess = 'SHOW_STAFF' | ShowRoleName;

// held are the account's roles in this show only, read from the database for this request.
// One of the required values is enough.
export function allowsShow(held: readonly ShowRoleName[], required: readonly ShowAccess[]): boolean {
  return required.some((access) => (access === 'SHOW_STAFF' ? held.length > 0 : held.includes(access)));
}
