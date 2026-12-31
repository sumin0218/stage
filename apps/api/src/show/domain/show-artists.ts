// A show's lineup: the artist profiles assigned to it (D27, R50). No Nest, Drizzle or pg here.
//
// The lineup keeps no order of its own (decision 28). Audiences and the studio both see it by name in
// 가나다 order (D33): ICU's Korean collation puts digits first, then Hangul, then Latin letters, and
// ignores case. Two profiles with the same name go by their slug, which is unique in a club, so the order
// is total and every response lists the same lineup the same way.

export interface NamedPerformer {
  artistId: string;
  slug: string;
  name: string;
}

// sensitivity 'accent' makes letters that differ only in case equal, so the slug decides between them
// (R52). The default compares case as a last step.
const names = new Intl.Collator('ko', { sensitivity: 'accent' });

export function comparePerformers(a: NamedPerformer, b: NamedPerformer): number {
  return names.compare(a.name, b.name) || compareText(a.slug, b.slug) || compareText(a.artistId, b.artistId);
}

export function byPerformerName<T extends NamedPerformer>(performers: readonly T[]): T[] {
  return [...performers].sort(comparePerformers);
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
