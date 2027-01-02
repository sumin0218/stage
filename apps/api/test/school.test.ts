// D56, D36, R61–R63 without a database: school email domains, the campus a domain fits, names and order,
// the campus search and department names, and how the seeds read the public data.
// test/db/school.test.ts covers the routes and constraints against PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  campusDisplayName,
  compareCampuses,
  coveringDomains,
  emailDomainOf,
  emailDomainScope,
  isEmailDomain,
  isRegistrableEmailDomain,
  compareSearchResults,
  normalizeDepartmentName,
  normalizeEmailDomain,
  registrableDomain,
  searchWords,
} from '../src/school/domain/school.js';
import { departmentName, placeOf } from '../scripts/public-data.js';

test('D56: a campus without a name reads as its school; one with a name follows the school name', () => {
  assert.equal(campusDisplayName('스테이지대학교', null), '스테이지대학교');
  assert.equal(campusDisplayName('경희대학교', '국제캠퍼스'), '경희대학교 국제캠퍼스');
});

test('mail domains are lowercase labels joined by dots, and an admin may type capitals or a leading @', () => {
  for (const domain of ['khu.ac.kr', 'mail.hongik.ac.kr', 'ewhain.net', 'skku.edu', 'stage-test.ac.kr']) {
    assert.equal(isEmailDomain(domain), true, domain);
  }
  for (const domain of ['', 'kr', 'KHU.ac.kr', '-khu.ac.kr', 'khu-.ac.kr', 'khu..ac.kr', 'khu.ac.kr.', 'https://khu.ac.kr', 'a@khu.ac.kr', `${'a'.repeat(64)}.kr`]) {
    assert.equal(isEmailDomain(domain), false, domain);
  }
  assert.equal(normalizeEmailDomain('  @KHU.ac.KR '), 'khu.ac.kr');
});

test('a bare Korean second-level name is never registered, or every school would match', () => {
  for (const domain of ['ac.kr', 'co.kr', 'or.kr']) assert.equal(isRegistrableEmailDomain(domain), false, domain);
  for (const domain of ['khu.ac.kr', 'ewhain.net', 'skku.edu', 'kau.kr']) assert.equal(isRegistrableEmailDomain(domain), true, domain);
});

test('the domain of a school email is the part after the last @', () => {
  assert.equal(emailDomainOf('student@khu.ac.kr'), 'khu.ac.kr');
  assert.equal(emailDomainOf('a.b@mail.snu.ac.kr'), 'mail.snu.ac.kr');
  assert.equal(emailDomainOf('@khu.ac.kr'), undefined);
  assert.equal(emailDomainOf('student'), undefined);
  assert.equal(emailDomainOf('student@localhost'), undefined);
});

test('R61: a registered domain covers the names under it; the lookup tries each, longest first', () => {
  assert.deepEqual(coveringDomains('mail.hongik.ac.kr'), ['mail.hongik.ac.kr', 'hongik.ac.kr', 'ac.kr']);
  assert.deepEqual(coveringDomains('ewhain.net'), ['ewhain.net']);
  // khu.ac.kr.example.com is not under khu.ac.kr.
  assert.ok(!coveringDomains('khu.ac.kr.example.com').includes('khu.ac.kr'));
});

test('R61: per school the longest registered domain decides; a narrowed one gives its campus', () => {
  const scope = emailDomainScope([
    { schoolId: 'khu', domain: 'khu.ac.kr', campusId: null },
    { schoolId: 'khu', domain: 'global.khu.ac.kr', campusId: 'khu-global' },
    { schoolId: 'kopo-a', domain: 'kopo.ac.kr', campusId: null },
    { schoolId: 'kopo-b', domain: 'kopo.ac.kr', campusId: 'kopo-b-1' },
  ]);
  assert.deepEqual(
    [...scope].sort(([a], [b]) => a.localeCompare(b)),
    [
      ['khu', 'khu-global'],
      ['kopo-a', undefined],
      ['kopo-b', 'kopo-b-1'],
    ],
  );
  assert.equal(emailDomainScope([]).size, 0);
});

test('campuses sort by school, the unnamed campus first, then by campus name in Korean order', () => {
  const campus = (schoolName: string, campusName: string | null) => ({ schoolName, campusName });
  const sorted = [campus('한양대학교', 'ERICA캠퍼스'), campus('경희대학교', '국제캠퍼스'), campus('한양대학교', null), campus('경희대학교', '서울캠퍼스'), campus('가천대학교', null)]
    .sort(compareCampuses)
    .map((c) => campusDisplayName(c.schoolName, c.campusName));
  assert.deepEqual(sorted, ['가천대학교', '경희대학교 국제캠퍼스', '경희대학교 서울캠퍼스', '한양대학교', '한양대학교 ERICA캠퍼스']);
});

test('the seed takes the domain a school owns from its homepage host', () => {
  assert.equal(registrableDomain('sejong.korea.ac.kr'), 'korea.ac.kr');
  assert.equal(registrableDomain('www.khu.ac.kr'), 'khu.ac.kr');
  assert.equal(registrableDomain('www.skku.edu'), 'skku.edu');
  assert.equal(registrableDomain('WWW.Ewha.AC.KR.'), 'ewha.ac.kr');
  assert.equal(registrableDomain('www.kau.kr'), 'kau.kr');
});

test('D36: the campus search takes lowercased words and puts schools that start with the first one first', () => {
  assert.deepEqual(searchWords('  경희   국제 '), ['경희', '국제']);
  assert.deepEqual(searchWords('KAIST'), ['kaist']);
  assert.deepEqual(searchWords('   '), []);
  const found = [
    { schoolName: '건국대학교', campusName: '서울캠퍼스' },
    { schoolName: '서울대학교', campusName: null },
    { schoolName: '동국대학교', campusName: '서울캠퍼스' },
    { schoolName: '서울과학기술대학교', campusName: null },
  ].sort(compareSearchResults('서울'));
  assert.deepEqual(
    found.map((campus) => campus.campusName ? `${campus.schoolName} ${campus.campusName}` : campus.schoolName),
    ['서울과학기술대학교', '서울대학교', '건국대학교 서울캠퍼스', '동국대학교 서울캠퍼스'],
  );
});

test('R63: a department name keeps one space between words and none at the ends', () => {
  assert.equal(normalizeDepartmentName('  디자인학부   시각디자인전공 '), '디자인학부 시각디자인전공');
  assert.equal(normalizeDepartmentName('경영학과'), '경영학과');
  assert.equal(normalizeDepartmentName(' \t '), '');
});

test('ADR 0017: the seed drops catch-all names and the open bracket a 20-character cut leaves', () => {
  assert.equal(departmentName('기타(소속학과없음)'), null);
  assert.equal(departmentName('기타모집단위(서울)'), null);
  assert.equal(departmentName('디지털콘텐츠학부(실감형콘텐츠전공, 영'), '디지털콘텐츠학부');
  assert.equal(departmentName('아트미디어계열(방송영상미디어과)(3년'), '아트미디어계열(방송영상미디어과)');
  assert.equal(departmentName('[외국인유학생]한국어통번역전공(관광무'), '[외국인유학생]한국어통번역전공');
  assert.equal(departmentName('공연예술학부(실용음악전공)'), '공연예술학부(실용음악전공)');
  assert.equal(departmentName('(공과대학)광역'), '(공과대학)광역');
  assert.equal(departmentName(' 스포츠과학부  태권도학과 '), '스포츠과학부 태권도학과');
  assert.equal(departmentName('(미완성'), null);
});

test('D56: the seeds name a campus after the city or county in its address', () => {
  assert.equal(placeOf('충청남도 천안시 동남구 단대로 119'), '천안');
  assert.equal(placeOf('인천광역시 강화군 불은면'), '강화');
  assert.equal(placeOf('서울특별시 동대문구'), '서울');
  assert.equal(placeOf('세종특별자치시 없음'), '세종');
  assert.equal(placeOf('경기도 용인시'), '용인');
});
