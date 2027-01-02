// Builds the department seed of migration 0021 from the public data (#155, docs/adr/0017-department-list.md).
//
//   tsx scripts/department-seed.ts <standard.json> <0020_school_list.sql> > seed.sql
//
// <standard.json> is the JSON the data page of 전국대학별학과정보표준데이터 (공공데이터포털, 한국대학교육협의회,
// https://www.data.go.kr/data/15107737/standard.do) downloads: every row in one array. The campuses come
// from the school seed in migration 0020, whose ids never change. The output is one INSERT, sorted so a
// rerun on the same data gives the same rows. Each report line on stderr is a department whose campus
// the address did not settle, for a person to check.
import { readFileSync } from 'node:fs';
import { campusNames, departmentName, districtOf, placeOf } from './public-data.js';

interface Row {
  SCHL_NM: string;
  SCHL_SE_NM: string;
  SCSBJT_NM: string;
  SCSBJT_STTS_NM: string;
  SCHL_SCSBJT_PROP_NM: string;
  DEG_CRSE_CRS_NM: string;
  CTPV_NM: string;
  SGG_NM: string;
  YR: string;
  CRTR_YMD: string;
}

interface Campus {
  id: string;
  schoolId: string;
  name: string | null;
  region: string | null;
}

// Undergraduate schools only. Graduate schools are not club homes (ADR 0016).
const schoolKinds = new Set([
  '대학교', '전문대학', '산업대학', '교육대학', '사이버대학(대학)', '사이버대학(전문)', '기능대학', '방송통신대학',
  '각종학교(대학)', '각종학교(전문)', '기술대학',
]);
// Courses for students who enter after school. Courses for people at work (산업체위탁, 전공심화, 계약학과)
// repeat a regular department's name or add one nobody in a club would pick.
const courses = new Set(['일반과정', '학석사통합과정']);
const degrees = new Set(['학사', '전문학사', '학석사통합']);

const collator = new Intl.Collator('ko');

// 0020's INSERT rows: schools as (id, name), campuses as (id, school_id, name, region), each school's
// campuses with its 본교 first.
function readCampuses(sqlText: string) {
  const section = (table: string) => sqlText.split(`INSERT INTO "${table}"`)[1]!.split('INSERT INTO')[0]!;
  const text = (value: string) => (value === 'NULL' ? null : value.slice(1, -1).replaceAll("''", "'"));
  const schools = new Map<string, string>();
  for (const m of section('schools').matchAll(/^\('([0-9a-f-]{36})', ('(?:[^']|'')*')\)[,;]$/gm)) schools.set(text(m[2]!)!, m[1]!);
  const campuses = new Map<string, Campus[]>();
  for (const m of section('campuses').matchAll(/^\('([0-9a-f-]{36})', '([0-9a-f-]{36})', (NULL|'(?:[^']|'')*'), (NULL|'(?:[^']|'')*')\)[,;]$/gm)) {
    const campus = { id: m[1]!, schoolId: m[2]!, name: text(m[3]!), region: text(m[4]!) };
    campuses.set(campus.schoolId, [...(campuses.get(campus.schoolId) ?? []), campus]);
  }
  return { schools, campuses };
}

function campusFor(row: Row, suffix: string | null, school: string, campuses: Campus[], claimed: Set<string>): { campus: Campus; settled: boolean } {
  if (campuses.length === 1) return { campus: campuses[0]!, settled: true };
  if (suffix) {
    const name = suffix.endsWith('캠퍼스') ? suffix : `${suffix}캠퍼스`;
    const campus = campuses.find((c) => c.name === name);
    if (!campus) throw new Error(`no campus ${name} in ${school}`);
    return { campus, settled: true };
  }
  // A branch campus the data names apart, like 연세대학교(미래), is not where a plain row belongs.
  const open = campuses.filter((c) => !claimed.has(c.id));
  const address = `${row.CTPV_NM} ${row.SGG_NM}`;
  const override = campusNames[school]?.[districtOf(address)];
  const byName = open.find((c) => c.name === (override ?? `${placeOf(address)}캠퍼스`));
  if (byName) return { campus: byName, settled: true };
  const byRegion = open.filter((c) => c.region === row.CTPV_NM.trim());
  if (byRegion.length === 1) return { campus: byRegion[0]!, settled: true };
  // Teaching sites that are not campuses in the list (연세대학교 in 인천, 동국대학교 in 고양) go to the 본교.
  return { campus: open[0] ?? campuses[0]!, settled: false };
}

function build(rows: Row[], sqlText: string) {
  const { schools, campuses } = readCampuses(sqlText);
  const kept = rows.filter(
    (row) =>
      schoolKinds.has(row.SCHL_SE_NM) && row.SCSBJT_STTS_NM !== '폐과' && courses.has(row.SCHL_SCSBJT_PROP_NM) && degrees.has(row.DEG_CRSE_CRS_NM),
  );
  const parsed = kept.map((row) => {
    const match = row.SCHL_NM.trim().match(/^(.*?)\s*\(([^)]*)\)$/);
    return { row, school: (match ? match[1]! : row.SCHL_NM).trim(), suffix: match ? match[2]!.trim() : null };
  });
  // Campuses some rows name by a suffix, per school.
  const claimed = new Map<string, Set<string>>();
  for (const { school, suffix } of parsed) {
    const schoolId = schools.get(school);
    if (!suffix || !schoolId || suffix === '산업대') continue;
    const name = suffix.endsWith('캠퍼스') ? suffix : `${suffix}캠퍼스`;
    const campus = campuses.get(schoolId)?.find((c) => c.name === name);
    if (campus) claimed.set(schoolId, (claimed.get(schoolId) ?? new Set()).add(campus.id));
  }

  const names = new Map<string, Set<string>>(); // campus id -> department names
  const report: string[] = [];
  const skipped = new Set<string>();
  for (const { row, school, suffix } of parsed) {
    // (산업대) marks a second record of a school the data lists anyway (ADR 0016).
    if (suffix === '산업대') continue;
    const schoolId = schools.get(school);
    if (!schoolId) {
      skipped.add(row.SCHL_NM.trim()); // closed or merged before the school list
      continue;
    }
    const name = departmentName(row.SCSBJT_NM);
    if (!name) continue;
    const { campus, settled } = campusFor(row, suffix, school, campuses.get(schoolId)!, claimed.get(schoolId) ?? new Set());
    if (!settled) report.push(`${school} ${row.CTPV_NM} ${row.SGG_NM}: ${name} -> ${campus.name}`);
    names.set(campus.id, (names.get(campus.id) ?? new Set()).add(name));
  }
  return { names, report: [...new Set(report)], skipped: [...skipped].sort(collator.compare), schools, campuses };
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

function main() {
  const [dataFile, schoolSeed] = process.argv.slice(2);
  if (!dataFile || !schoolSeed) throw new Error('usage: tsx scripts/department-seed.ts <standard.json> <0020_school_list.sql>');
  const rows = JSON.parse(readFileSync(dataFile, 'utf8')) as Row[];
  const { names, report, skipped, schools, campuses } = build(rows, readFileSync(schoolSeed, 'utf8'));
  const schoolNames = new Map([...schools].map(([name, id]) => [id, name]));
  const ordered = [...campuses.values()]
    .flat()
    .filter((campus) => names.has(campus.id))
    .map((campus) => ({ campus, label: `${schoolNames.get(campus.schoolId)}${campus.name ? ` ${campus.name}` : ''}` }))
    .sort((a, b) => collator.compare(a.label, b.label));
  const total = ordered.reduce((n, { campus }) => n + names.get(campus.id)!.size, 0);
  const lines = ordered.map(({ campus, label }, index) => {
    const list = [...names.get(campus.id)!].sort(collator.compare).map(quote).join(', ');
    return `(${quote(campus.id)}, ARRAY[${list}])${index === ordered.length - 1 ? '' : ','} -- ${label}`;
  });
  const out = [
    `-- Department seed (#155): 전국대학별학과정보표준데이터, 공공데이터포털, 한국대학교육협의회, ${rows[0]?.YR ?? 'unknown'} survey, data as of ${rows[0]?.CRTR_YMD ?? 'unknown'}.`,
    `-- ${total} departments on ${ordered.length} campuses. Built by apps/api/scripts/department-seed.ts.`,
    'INSERT INTO "departments" ("campus_id", "name")',
    'SELECT "seed"."campus_id"::uuid, unnest("seed"."names") FROM (VALUES',
    ...lines,
    ') AS "seed" ("campus_id", "names");',
  ];
  process.stdout.write(out.join('\n') + '\n');
  process.stderr.write(`${total} departments, ${ordered.length} of ${[...campuses.values()].flat().length} campuses\n`);
  process.stderr.write(`schools not in the list: ${skipped.join(', ')}\n`);
  for (const line of report) process.stderr.write(`unsettled: ${line}\n`);
}

main();
