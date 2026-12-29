// Artist profile rules (UC-03, D12, D15, R45). The service reads the profile and passes it in.
// No Nest, Drizzle or pg here.

// The fields only the account linked to a profile decides: its photo and bio and whether audiences
// may see them (R45). Officers keep the name, the slug and the link.
// The photo has its own routes, so a request body never carries it.
export const ownerFields = ['bio', 'photoPublicConsent', 'bioPublicConsent'] as const;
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

const names = new Intl.Collator('ko');

// Artist lists go by name, then by slug, which is unique in the club (R6).
export function compareArtists(a: { name: string; slug: string }, b: { name: string; slug: string }): number {
  return names.compare(a.name, b.name) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}
