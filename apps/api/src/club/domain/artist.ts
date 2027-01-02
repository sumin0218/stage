// Artist profile rules (UC-03, D12, D15, R45). The service reads the profile and passes it in.
// No Nest, Drizzle or pg here.

// The fields only the account linked to a profile decides: its photo, bio and Instagram handle and
// whether audiences may see them (R45, decisions 12 and 20). Officers keep the name, the slug, the
// tagline and the link. The photo has its own routes, so a request body never carries it.
export const ownerFields = ['bio', 'profilePublicConsent', 'instagramHandle', 'instagramPublicConsent'] as const;
export type OwnerField = (typeof ownerFields)[number] | 'photo';

// R45: a profile linked to another account after this change takes none of its owner's fields from an
// officer. The linked account itself may set them, here or on its own page (UC-31). An unlinked
// guest profile is the officers' to fill in. linkedAfter is the account the profile is linked to once
// the request is applied: the new one when the request sets it, otherwise the current one.
export function ownerFieldsRefusal(
  linkedAfter: string | null,
  actorId: string,
  sent: readonly OwnerField[],
): 'ARTIST_LINKED' | undefined {
  return linkedAfter !== null && linkedAfter !== actorId && sent.length > 0 ? 'ARTIST_LINKED' : undefined;
}

// The owner fields a request carries. A field sent as null or false counts: it still changes a choice.
export function ownerFieldsIn(request: Partial<Record<OwnerField, unknown>>): OwnerField[] {
  return ownerFields.filter((field) => request[field] !== undefined);
}

// Decision 20: Instagram account names are letters, digits, periods and underscores, 30 at most, and
// case does not matter (artists_instagram_handle_check).
export const instagramHandlePattern = /^[a-z0-9._]{1,30}$/;

// The handle as stored: spaces around it and one leading @ go, letters go lowercase. Empty is none.
// The result may still break the pattern; the caller checks it.
export function instagramHandleOf(input: string): string | null {
  const handle = input.trim().replace(/^@/, '').toLowerCase();
  return handle === '' ? null : handle;
}

// D44, D52: where an artist without an account comes from. OTHER_SCHOOL names the school.
export const guestTypes = ['OTHER_SCHOOL', 'EXTERNAL'] as const;
export type GuestType = (typeof guestTypes)[number];

export interface GuestFields {
  guestType: GuestType | null;
  schoolName: string | null;
}

// What a create or update request carries for them. undefined is not sent; schoolName null clears it.
export interface GuestRequest {
  guestType?: GuestType;
  schoolName?: string | null;
}

export interface GuestFieldError {
  field: 'guestType' | 'schoolName';
  message: string;
}

// R59: the guest type and school name a profile has once the request is applied, or why not.
// before is the stored profile, or null for a new one. linkedAfter tells whether the profile is linked
// to an account after the request. Linking clears both values. A new unlinked profile without a type is
// EXTERNAL; a profile that loses its link keeps no type until officers set one. Changing the type away
// from OTHER_SCHOOL clears the school name, which only OTHER_SCHOOL has and always has.
export function guestFieldsAfter(
  before: GuestFields | null,
  linkedAfter: boolean,
  sent: GuestRequest,
): { fields: GuestFields } | { errors: GuestFieldError[] } {
  const errors: GuestFieldError[] = [];
  if (linkedAfter) {
    if (sent.guestType !== undefined) {
      errors.push({ field: 'guestType', message: '계정에 연결한 아티스트에는 소속을 두지 않습니다.' });
    }
    if (sent.schoolName != null) {
      errors.push({ field: 'schoolName', message: '계정에 연결한 아티스트에는 학교 이름을 두지 않습니다.' });
    }
    return errors.length > 0 ? { errors } : { fields: { guestType: null, schoolName: null } };
  }
  const guestType = sent.guestType ?? (before === null ? 'EXTERNAL' : before.guestType);
  const schoolName =
    sent.schoolName !== undefined ? sent.schoolName : guestType === 'OTHER_SCHOOL' ? (before?.schoolName ?? null) : null;
  if (guestType === 'OTHER_SCHOOL' && schoolName === null) {
    errors.push({ field: 'schoolName', message: '다른 대학 아티스트는 학교 이름을 적어 주세요.' });
  }
  if (guestType !== 'OTHER_SCHOOL' && schoolName !== null) {
    errors.push({ field: 'schoolName', message: '학교 이름은 다른 대학 아티스트에만 적습니다.' });
  }
  return errors.length > 0 ? { errors } : { fields: { guestType, schoolName } };
}

const names = new Intl.Collator('ko');

// Artist lists go by name, then by slug, which is unique in the club (R6).
export function compareArtists(a: { name: string; slug: string }, b: { name: string; slug: string }): number {
  return names.compare(a.name, b.name) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}
