// Builds the school seed of migration 0020 from the public data (D56, docs/adr/0016-school-list.md).
//
//   tsx scripts/school-seed.ts <standard.json> > seed.sql
//
// <standard.json> is the JSON the data page of 전국대학및전문대학정보표준데이터 (공공데이터포털, 한국대학교육협의회,
// https://www.data.go.kr/data/15107736/standard.do) downloads. Its rows carry the Korean field codes
// below. The output is INSERT statements for schools, campuses and school_email_domains, sorted so a
// rerun on the same data gives the same rows apart from the generated ids.
import { readFileSync } from 'node:fs';
import { uuidv7 } from '../src/database/uuid.js';
import { registrableDomain, regions, type Region } from '../src/school/domain/school.js';

interface Row {
  SCHL_NM: string;
  MAINBRANCH_NM: string;
  UNIV_SE_NM: string;
  CTPV_NM: string;
  LCTN_ROAD_NM_ADDR: string;
  HMPG_ADDR: string;
  CRTR_YMD: string;
}

// Student mail domains that differ from the homepage, each checked on the school's own pages.
const extraDomains: Record<string, string[]> = {
  // Students get @ewhain.net (ewha.ac.kr/ewhaen/life/mail01.do).
  이화여자대학교: ['ewhain.net'],
  // The portal and the department sites are under jnu.ac.kr; the public data lists chonnam.ac.kr.
  전남대학교: ['jnu.ac.kr'],
};

// Rows that name a school the data also lists under its current name.
const formerNames = new Set(['제주산업정보대학']); // merged into 제주국제대학교 in 2012

// Campuses the data lists as one 본교 row: the name for that row, and the campuses to add. The user's
// example was 경희대학교, whose Seoul and Global campuses each have their own hip-hop club (D56).
const moreCampuses: Record<string, { first: string; add: { name: string; region: Region }[] }> = {
  경희대학교: { first: '서울캠퍼스', add: [{ name: '국제캠퍼스', region: '경기도' }] },
  성균관대학교: { first: '인문사회과학캠퍼스', add: [{ name: '자연과학캠퍼스', region: '경기도' }] },
  한국외국어대학교: { first: '서울캠퍼스', add: [{ name: '글로벌캠퍼스', region: '경기도' }] },
};

// Campus names for schools whose campuses share a city, by the district in the address.
const campusNames: Record<string, Record<string, string>> = {
  가톨릭대학교: { 부천시: '성심교정', 서초구: '성의교정', 종로구: '성신교정' },
};

const collator = new Intl.Collator('ko');

function hostOf(homepage: string): string {
  return homepage.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0]!.replace(/:\d+$/, '');
}

// The place a campus is known by: the city or county in a province, the county or the city itself
// in a metropolitan city. 충청남도 천안시 동남구 … is 천안, 인천광역시 강화군 … is 강화.
function placeOf(address: string): string {
  const [first = '', second = ''] = address.split(/\s+/);
  if (/도$/.test(first) || /군$/.test(second)) return second.replace(/(특례시|시|군)$/, '');
  return first.replace(/(특별시|광역시|특별자치시)$/, '');
}

function districtOf(address: string): string {
  return address.split(/\s+/)[1] ?? '';
}

interface Campus {
  suffix: string | null;
  address: string;
  region: Region;
  main: boolean;
}

function build(rows: Row[]) {
  const schools = new Map<string, { campuses: Campus[]; domains: Set<string> }>();
  for (const row of rows) {
    // Graduate schools are not club homes. A row without a homepage is a school that closed or merged.
    if (row.UNIV_SE_NM !== '대학' && row.UNIV_SE_NM !== '전문대학') continue;
    const host = hostOf(row.HMPG_ADDR);
    if (!host) continue;
    const match = row.SCHL_NM.trim().match(/^(.*?)\s*\(([^)]*)\)$/);
    // (산업대) marks a second record of a school the data lists anyway, once under an older name.
    if (match?.[2] === '산업대' || formerNames.has(row.SCHL_NM.trim())) continue;
    const name = (match ? match[1]! : row.SCHL_NM).trim();
    const suffix = match ? match[2]!.trim() : null;
    const region = regions.find((value) => value === row.CTPV_NM.trim());
    if (!region) throw new Error(`unknown region ${row.CTPV_NM} for ${row.SCHL_NM}`);
    const school = schools.get(name) ?? { campuses: [], domains: new Set<string>() };
    schools.set(name, school);
    school.domains.add(registrableDomain(host));
    const address = row.LCTN_ROAD_NM_ADDR.trim();
    if (school.campuses.some((campus) => campus.suffix === suffix && campus.address === address)) continue;
    school.campuses.push({ suffix, address, region, main: row.MAINBRANCH_NM === '본교' });
  }
  for (const [name, domains] of Object.entries(extraDomains)) {
    const school = schools.get(name);
    if (!school) throw new Error(`no school ${name} for its extra domains`);
    for (const domain of domains) school.domains.add(domain);
  }

  return [...schools.entries()]
    .sort(([a], [b]) => collator.compare(a, b))
    .map(([name, school]) => {
      const campuses = school.campuses.sort((a, b) => Number(b.main) - Number(a.main) || collator.compare(a.address, b.address));
      const more = moreCampuses[name];
      if (more && campuses.length !== 1) throw new Error(`${name} has ${campuses.length} campuses in the data now`);
      const named: { name: string | null; region: Region }[] = campuses.map((campus) => {
        if (more) return { ...campus, name: more.first };
        if (campuses.length === 1) return { ...campus, name: null };
        const override = campusNames[name]?.[districtOf(campus.address)];
        if (override) return { ...campus, name: override };
        if (campus.suffix) return { ...campus, name: campus.suffix.endsWith('캠퍼스') ? campus.suffix : `${campus.suffix}캠퍼스` };
        return { ...campus, name: `${placeOf(campus.address)}캠퍼스` };
      });
      if (more) named.push(...more.add);
      const names = named.map((campus) => campus.name);
      if (new Set(names).size !== names.length) throw new Error(`campus names repeat in ${name}: ${names.join(', ')}`);
      return { name, campuses: named, domains: [...school.domains].sort() };
    });
}

const quote = (value: string | null) => (value === null ? 'NULL' : `'${value.replaceAll("'", "''")}'`);

function main() {
  const file = process.argv[2];
  if (!file) throw new Error('usage: tsx scripts/school-seed.ts <standard.json>');
  const rows = JSON.parse(readFileSync(file, 'utf8')) as Row[];
  const asOf = rows[0]?.CRTR_YMD ?? 'unknown';
  const schools = build(rows).map((school) => ({
    ...school,
    id: uuidv7(),
    campuses: school.campuses.map((campus) => ({ ...campus, id: uuidv7() })),
  }));
  const lines = (values: string[]) => values.join(',\n') + ';';
  const out = [
    `-- School seed (D56): 전국대학및전문대학정보표준데이터, 공공데이터포털, 한국대학교육협의회, data as of ${asOf}.`,
    `-- ${schools.length} schools, ${schools.reduce((n, s) => n + s.campuses.length, 0)} campuses. Built by apps/api/scripts/school-seed.ts.`,
    'INSERT INTO "schools" ("id", "name") VALUES',
    lines(schools.map((school) => `(${quote(school.id)}, ${quote(school.name)})`)),
    'INSERT INTO "campuses" ("id", "school_id", "name", "region") VALUES',
    lines(schools.flatMap((school) => school.campuses.map((c) => `(${quote(c.id)}, ${quote(school.id)}, ${quote(c.name)}, ${quote(c.region)})`))),
    'INSERT INTO "school_email_domains" ("school_id", "domain") VALUES',
    lines(schools.flatMap((school) => school.domains.map((domain) => `(${quote(school.id)}, ${quote(domain)})`))),
  ];
  process.stdout.write(out.join('\n') + '\n');
}

main();
