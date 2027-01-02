// Rules for the school list and the department lists (D56, R61–R63). No Nest, Drizzle or pg here.

// 시·도 as the public data names them in 2026. A campus may leave it empty when an admin does not
// know it yet; the explore filter (#137) reads it later.
export const regions = [
  '서울특별시',
  '부산광역시',
  '대구광역시',
  '인천광역시',
  '광주광역시',
  '대전광역시',
  '울산광역시',
  '세종특별자치시',
  '경기도',
  '강원특별자치도',
  '충청북도',
  '충청남도',
  '전북특별자치도',
  '전라남도',
  '경상북도',
  '경상남도',
  '제주특별자치도',
] as const;
export type Region = (typeof regions)[number];

// A campus without a name is the school's only campus as the public data lists it; one with a name is
// a branch or another campus of the school, such as 경희대학교 국제캠퍼스 (D56).
export function campusDisplayName(schoolName: string, campusName: string | null): string {
  return campusName === null ? schoolName : `${schoolName} ${campusName}`;
}

// school_email_domains_domain_check holds the same rule: lowercase labels joined by dots.
const domainPattern = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
export function isEmailDomain(value: string): boolean {
  return value.length <= 253 && domainPattern.test(value);
}

// A domain an admin may register: not a bare Korean second-level name such as ac.kr, which would let
// every school's mail through.
export function isRegistrableEmailDomain(value: string): boolean {
  if (!isEmailDomain(value)) return false;
  const labels = value.split('.');
  return !(labels.length === 2 && labels[1] === 'kr' && koreanSecondLevel.has(labels[0]!));
}

// What an admin types as a mail domain: spaces, capitals and a leading @ are dropped.
export function normalizeEmailDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^@/, '');
}

// The part after @ of an email that arrives trimmed and lowercased, or undefined if there is none.
export function emailDomainOf(email: string): string | undefined {
  const at = email.lastIndexOf('@');
  const domain = at < 1 ? '' : email.slice(at + 1);
  return isEmailDomain(domain) ? domain : undefined;
}

// R61: a registered domain covers itself and every name under it, so mail.hongik.ac.kr matches
// hongik.ac.kr. These are the registered domains that could cover the given one, longest first.
export function coveringDomains(emailDomain: string): string[] {
  const labels = emailDomain.split('.');
  return labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'));
}

export interface EmailDomainRow {
  schoolId: string;
  domain: string;
  campusId: string | null;
}

// R61: which campuses an email domain fits. rows are the registered domains among
// coveringDomains(emailDomain). For each school the longest of them decides: a domain narrowed to a
// campus gives that campus, a school-wide one gives every campus of the school (undefined here).
export function emailDomainScope(rows: readonly EmailDomainRow[]): Map<string, string | undefined> {
  const longest = new Map<string, EmailDomainRow>();
  for (const row of rows) {
    const current = longest.get(row.schoolId);
    if (!current || row.domain.length > current.domain.length) longest.set(row.schoolId, row);
  }
  return new Map([...longest].map(([schoolId, row]) => [schoolId, row.campusId ?? undefined]));
}

const names = new Intl.Collator('ko');

// Campuses by school name, the unnamed campus first, then by campus name (Korean order).
export function compareCampuses(
  a: { schoolName: string; campusName: string | null },
  b: { schoolName: string; campusName: string | null },
): number {
  return (
    names.compare(a.schoolName, b.schoolName) ||
    (a.campusName === null ? (b.campusName === null ? 0 : -1) : b.campusName === null ? 1 : names.compare(a.campusName, b.campusName))
  );
}

export function compareSchools(a: { name: string }, b: { name: string }): number {
  return names.compare(a.name, b.name);
}

// The campus search of the affiliation picker (D36): the words of the query, lowercased. A campus
// matches when every word is in its display name.
export function searchWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export const campusSearchLimit = 20;

// Campuses whose school name starts with the first word come first, the rest in compareCampuses order,
// so 서울 finds 서울대학교 before 건국대학교 서울캠퍼스.
export function compareSearchResults(firstWord: string) {
  const leads = (campus: { schoolName: string }) => campus.schoolName.toLowerCase().startsWith(firstWord);
  return (a: { schoolName: string; campusName: string | null }, b: { schoolName: string; campusName: string | null }) =>
    Number(leads(b)) - Number(leads(a)) || compareCampuses(a, b);
}

// R63: a department name as stored. Runs of spaces become one and the ends are trimmed, the way the seed
// stores the public data's names; departments_name_check holds the trimmed 1–60 characters.
export function normalizeDepartmentName(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export const departmentNameMax = 60;

export function compareDepartmentNames(a: string, b: string): number {
  return names.compare(a, b);
}

// Korean second-level names under which a school registers its own name, such as ac.kr.
const koreanSecondLevel = new Set(['ac', 'co', 'or', 'go', 're', 'ne', 'pe', 'hs', 'ms', 'es', 'sc', 'kg']);

// The domain a school owns for a homepage host: sejong.korea.ac.kr belongs to korea.ac.kr and
// www.skku.edu to skku.edu. The seed uses it as a school's first mail domain (D56).
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  const keep = labels.length >= 3 && labels.at(-1) === 'kr' && koreanSecondLevel.has(labels.at(-2)!) ? 3 : 2;
  return labels.slice(-keep).join('.');
}
