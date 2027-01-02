// UC-41, D56 and D36 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the
// seeds, the campus search and department lists, the STAGE admin routes and the constraints that hold
// R62 and R63. Every test runs inside one run() that ends by throwing, so nothing is left behind, except
// the race, which commits and removes what it made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { violation } from '../../src/database/constraint.js';
import { accounts, accountSessions, campuses, departments, schoolEmailDomains, schools, stageAdmins } from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import { uuidv7 } from '../../src/database/uuid.js';

requireDatabaseUrl();
const app = await createApp(undefined, { logger: false });
await app.init();
await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
const transactions = app.get(TransactionService);
const db = () => transactions.executor();
after(() => app.close());

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}

async function rolledBack(work: () => Promise<void>) {
  await assert.rejects(
    transactions.run(async () => {
      await work();
      throw new Rollback();
    }),
    Rollback,
  );
}

const hex = () => randomBytes(5).toString('hex');
const passwordHash = await slowHash('correct horse battery');

interface Staff {
  accountId: string;
  token: string;
}

async function staff(name: string): Promise<Staff> {
  const [row] = await db().insert(accounts).values({ email: `uc41-${hex()}@example.com`, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row!.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row!.id, token };
}

async function admin(): Promise<Staff> {
  const who = await staff('운영자');
  await db().insert(stageAdmins).values({ accountId: who.accountId });
  return who;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
function call(method: Method, url: string, who: Staff | undefined, payload?: object) {
  const headers = who ? { authorization: `Bearer ${who.token}` } : undefined;
  return app.inject({ method, url, payload, headers });
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

interface Detail {
  schoolId: string;
  name: string;
  campuses: { campusId: string; campusName: string | null; name: string; region: string | null; clubCount: number; departmentCount: number }[];
  emailDomains: { domain: string; campusId: string | null }[];
}

function expectDetail(response: { statusCode: number; json: () => unknown; body: string }, status = 200): Detail {
  assert.equal(response.statusCode, status, response.body);
  return response.json() as Detail;
}

test('D56: migration 0020 seeds the schools of the public data, with the campuses it lacks added', async () => {
  const [schoolCount] = await db().select({ n: count() }).from(schools);
  const [campusCount] = await db().select({ n: count() }).from(campuses);
  assert.ok(schoolCount!.n >= 387, `${schoolCount!.n} schools`);
  assert.ok(campusCount!.n >= 422, `${campusCount!.n} campuses`);
  const khu = await db()
    .select({ campusName: campuses.name, region: campuses.region })
    .from(campuses)
    .innerJoin(schools, eq(schools.id, campuses.schoolId))
    .where(eq(schools.name, '경희대학교'))
    .orderBy(campuses.name);
  assert.deepEqual(khu, [
    { campusName: '국제캠퍼스', region: '경기도' },
    { campusName: '서울캠퍼스', region: '서울특별시' },
  ]);
  // A school with one campus has an unnamed one; Ewha's student mail is on its own domain.
  const ewha = await db()
    .select({ domain: schoolEmailDomains.domain })
    .from(schoolEmailDomains)
    .innerJoin(schools, eq(schools.id, schoolEmailDomains.schoolId))
    .where(eq(schools.name, '이화여자대학교'))
    .orderBy(schoolEmailDomains.domain);
  assert.deepEqual(ewha.map((row) => row.domain), ['ewha.ac.kr', 'ewhain.net']);
  const unnamed = await db()
    .select({ id: campuses.id })
    .from(campuses)
    .innerJoin(schools, eq(schools.id, campuses.schoolId))
    .where(and(eq(schools.name, '이화여자대학교'), isNull(campuses.name)));
  assert.equal(unnamed.length, 1);
});

test('UC-41: only a STAGE admin reaches the school routes, before any lookup', async () => {
  await rolledBack(async () => {
    const member = await staff('손수민');
    const id = uuidv7();
    const routes: [Method, string, object?][] = [
      ['GET', '/admin/schools'],
      ['POST', '/admin/schools', { name: '스테이지대학교', emailDomain: 'stage.ac.kr' }],
      ['GET', `/admin/schools/${id}`],
      ['PATCH', `/admin/schools/${id}`, { name: '스테이지대학교' }],
      ['POST', `/admin/schools/${id}/campuses`, { campusName: '서울캠퍼스' }],
      ['PATCH', `/admin/schools/${id}/campuses/${id}`, { region: '서울특별시' }],
      ['PUT', `/admin/schools/${id}/email-domains/stage.ac.kr`, { campusId: null }],
      ['DELETE', `/admin/schools/${id}/email-domains/stage.ac.kr`],
      ['GET', '/admin/campuses'],
      ['POST', `/admin/campuses/${id}/departments`, { name: '경영학과' }],
      ['PATCH', `/admin/campuses/${id}/departments/${encodeURIComponent('경영학과')}`, { name: '경영학부' }],
      ['DELETE', `/admin/campuses/${id}/departments/${encodeURIComponent('경영학과')}`],
    ];
    for (const [method, url, payload] of routes) {
      expectProblem(await call(method, url, member, payload), 403, 'FORBIDDEN');
      expectProblem(await call(method, url, undefined, payload), 401, 'UNAUTHENTICATED');
    }
  });
});

test('UC-41: an admin registers a school, adds a campus, names the first one and narrows a domain', async () => {
  await rolledBack(async () => {
    const stageAdmin = await admin();
    const name = `스테이지대학교 ${hex()}`;
    const domain = `stage-${hex()}.ac.kr`;
    // S183: a school starts with one unnamed campus and the domain typed, lowercased without @.
    const created = expectDetail(await call('POST', '/admin/schools', stageAdmin, { name: `  ${name} `, emailDomain: ` @${domain.toUpperCase()}` }), 201);
    assert.deepEqual({ ...created, schoolId: undefined, campuses: created.campuses.map((c) => ({ ...c, campusId: undefined })) }, {
      schoolId: undefined,
      name,
      campuses: [{ campusId: undefined, campusName: null, name, region: null, clubCount: 0, departmentCount: 0 }],
      emailDomains: [{ domain, campusId: null }],
    });
    const { schoolId } = created;
    const first = created.campuses[0]!.campusId;
    expectProblem(await call('POST', '/admin/schools', stageAdmin, { name, emailDomain: `other-${hex()}.ac.kr` }), 409, 'ALREADY_EXISTS');
    for (const body of [{ name, emailDomain: 'ac.kr' }, { name, emailDomain: 'https://stage.ac.kr' }, { name: ' ', emailDomain: domain }, { name }]) {
      expectProblem(await call('POST', '/admin/schools', stageAdmin, body), 400, 'VALIDATION_FAILED');
    }

    // A second campus, then the first one gets a name too (R62: one unnamed campus per school).
    const added = expectDetail(await call('POST', `/admin/schools/${schoolId}/campuses`, stageAdmin, { campusName: '국제캠퍼스', region: '경기도' }), 201);
    const second = added.campuses.find((campus) => campus.campusName === '국제캠퍼스')!;
    assert.equal(second.name, `${name} 국제캠퍼스`);
    const taken = expectProblem(await call('POST', `/admin/schools/${schoolId}/campuses`, stageAdmin, { campusName: '국제캠퍼스' }), 409, 'ALREADY_EXISTS');
    assert.equal(taken.field, 'campusName');
    const unnamedTaken = expectProblem(
      await call('PATCH', `/admin/schools/${schoolId}/campuses/${second.campusId}`, stageAdmin, { campusName: null }),
      409,
      'ALREADY_EXISTS',
    );
    assert.equal(unnamedTaken.field, 'campusName');
    const named = expectDetail(
      await call('PATCH', `/admin/schools/${schoolId}/campuses/${first}`, stageAdmin, { campusName: '서울캠퍼스', region: '서울특별시' }),
    );
    assert.deepEqual(
      named.campuses.map((campus) => [campus.name, campus.region]),
      [[`${name} 국제캠퍼스`, '경기도'], [`${name} 서울캠퍼스`, '서울특별시']],
    );
    expectProblem(await call('PATCH', `/admin/schools/${schoolId}/campuses/${first}`, stageAdmin, {}), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PATCH', `/admin/schools/${schoolId}/campuses/${first}`, stageAdmin, { region: '서울' }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PATCH', `/admin/schools/${uuidv7()}/campuses/${first}`, stageAdmin, { region: '경기도' }), 404, 'NOT_FOUND');
    expectProblem(await call('POST', `/admin/schools/${uuidv7()}/campuses`, stageAdmin, { campusName: '제2캠퍼스' }), 404, 'NOT_FOUND');

    // A domain narrowed to the second campus, then widened again, then taken off.
    const narrowed = `global.${domain}`;
    const withNarrowed = expectDetail(
      await call('PUT', `/admin/schools/${schoolId}/email-domains/${narrowed}`, stageAdmin, { campusId: second.campusId }),
    );
    assert.deepEqual(withNarrowed.emailDomains, [
      { domain: narrowed, campusId: second.campusId },
      { domain, campusId: null },
    ]);
    const widened = expectDetail(await call('PUT', `/admin/schools/${schoolId}/email-domains/${narrowed}`, stageAdmin, { campusId: null }));
    assert.deepEqual(widened.emailDomains.map((row) => row.campusId), [null, null]);
    // A campus of another school is not this school's (R62).
    const [otherCampus] = await db()
      .select({ id: campuses.id })
      .from(campuses)
      .innerJoin(schools, eq(schools.id, campuses.schoolId))
      .where(eq(schools.name, '경희대학교'))
      .limit(1);
    const stranger = expectProblem(
      await call('PUT', `/admin/schools/${schoolId}/email-domains/${narrowed}`, stageAdmin, { campusId: otherCampus!.id }),
      422,
      'REFERENCE_NOT_FOUND',
    );
    assert.equal(stranger.field, 'campusId');
    expectProblem(await call('PUT', `/admin/schools/${schoolId}/email-domains/ac.kr`, stageAdmin, { campusId: null }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PUT', `/admin/schools/${uuidv7()}/email-domains/${narrowed}`, stageAdmin, { campusId: null }), 404, 'NOT_FOUND');
    const removed = expectDetail(await call('DELETE', `/admin/schools/${schoolId}/email-domains/${narrowed.toUpperCase()}`, stageAdmin));
    assert.deepEqual(removed.emailDomains, [{ domain, campusId: null }]);
    expectProblem(await call('DELETE', `/admin/schools/${schoolId}/email-domains/${narrowed}`, stageAdmin), 404, 'NOT_FOUND');

    // A school named like another is refused; the list finds a school by any part of its name.
    const renamed = expectDetail(await call('PATCH', `/admin/schools/${schoolId}`, stageAdmin, { name: `${name} 본교` }));
    assert.equal(renamed.name, `${name} 본교`);
    expectProblem(await call('PATCH', `/admin/schools/${schoolId}`, stageAdmin, { name: '경희대학교' }), 409, 'ALREADY_EXISTS');
    expectProblem(await call('PATCH', `/admin/schools/${uuidv7()}`, stageAdmin, { name: `없는 학교 ${hex()}` }), 404, 'NOT_FOUND');
    expectProblem(await call('GET', `/admin/schools/${uuidv7()}`, stageAdmin), 404, 'NOT_FOUND');
    const found = (await call('GET', `/admin/schools?q=${encodeURIComponent(name.slice(-6))}`, stageAdmin)).json();
    assert.deepEqual(found, [{ schoolId, name: `${name} 본교`, campusCount: 2, clubCount: 0, emailDomains: [domain] }]);
    assert.deepEqual((await call('GET', '/admin/schools?q=%25_', stageAdmin)).json(), []);

    // Every campus, by school then campus name, for the school link screen (S184).
    const all = (await call('GET', '/admin/campuses', stageAdmin)).json() as { name: string }[];
    assert.ok(all.length >= 424);
    const khu = all.filter((campus) => campus.name.startsWith('경희대학교'));
    assert.deepEqual(khu.map((campus) => campus.name), ['경희대학교 국제캠퍼스', '경희대학교 서울캠퍼스']);
  });
});

async function rejects(constraint: string, work: () => Promise<unknown>) {
  await assert.rejects(transactions.savepoint(work), (error: unknown) => {
    assert.equal(violation(error)?.constraint, constraint);
    return true;
  });
}

test('R62: school names, campus names and narrowed domains hold in the database', async () => {
  await rolledBack(async () => {
    await rejects('schools_name_key', () => db().insert(schools).values({ name: '경희대학교' }));
    await rejects('schools_name_check', () => db().insert(schools).values({ name: ' 스테이지대학교' }));
    const [school] = await db().insert(schools).values({ name: `R62 ${hex()}` }).returning({ id: schools.id });
    const [other] = await db().insert(schools).values({ name: `R62 ${hex()}` }).returning({ id: schools.id });
    const [campus] = await db().insert(campuses).values({ schoolId: school!.id, name: null }).returning({ id: campuses.id });
    const [otherCampus] = await db().insert(campuses).values({ schoolId: other!.id, name: null }).returning({ id: campuses.id });
    // NULLS NOT DISTINCT: a second unnamed campus collides like a second campus of one name.
    await rejects('campuses_school_id_name_key', () => db().insert(campuses).values({ schoolId: school!.id, name: null }));
    await db().insert(campuses).values({ schoolId: school!.id, name: '제2캠퍼스' });
    await rejects('campuses_school_id_name_key', () => db().insert(campuses).values({ schoolId: school!.id, name: '제2캠퍼스' }));
    await rejects('campuses_name_check', () => db().insert(campuses).values({ schoolId: school!.id, name: '' }));
    // The same domain in two schools is allowed (kopo.ac.kr); twice in one school is not.
    await db().insert(schoolEmailDomains).values({ schoolId: school!.id, domain: 'r62.ac.kr', campusId: campus!.id });
    await db().insert(schoolEmailDomains).values({ schoolId: other!.id, domain: 'r62.ac.kr' });
    await rejects('school_email_domains_pkey', () => db().insert(schoolEmailDomains).values({ schoolId: school!.id, domain: 'r62.ac.kr' }));
    // A domain is narrowed only to a campus of its own school.
    await rejects('school_email_domains_campus_id_school_id_fkey', () =>
      db().insert(schoolEmailDomains).values({ schoolId: school!.id, domain: 'x.r62.ac.kr', campusId: otherCampus!.id }),
    );
    for (const domain of ['R62.ac.kr', '.r62.ac.kr', 'r62', 'r62..ac.kr', 'r62.ac.kr.']) {
      await rejects('school_email_domains_domain_check', () => db().insert(schoolEmailDomains).values({ schoolId: school!.id, domain }));
    }
  });
});

async function departmentNames(school: string, campus: string | null): Promise<string[]> {
  const rows = await db()
    .select({ name: departments.name })
    .from(departments)
    .innerJoin(campuses, eq(campuses.id, departments.campusId))
    .innerJoin(schools, eq(schools.id, campuses.schoolId))
    .where(and(eq(schools.name, school), campus === null ? isNull(campuses.name) : eq(campuses.name, campus)));
  return rows.map((row) => row.name);
}

async function campusId(school: string, campus: string | null): Promise<string> {
  const [row] = await db()
    .select({ id: campuses.id })
    .from(campuses)
    .innerJoin(schools, eq(schools.id, campuses.schoolId))
    .where(and(eq(schools.name, school), campus === null ? isNull(campuses.name) : eq(campuses.name, campus)));
  return row!.id;
}

test('R63: migration 0021 seeds each campus its own departments from the public data (ADR 0017)', async () => {
  const [total] = await db().select({ n: count() }).from(departments);
  assert.ok(total!.n >= 13640, `${total!.n} departments`);
  // 고려대학교(세종) rows go to 세종캠퍼스; 경희대학교 rows find their campus by the address.
  assert.ok((await departmentNames('고려대학교', '세종캠퍼스')).includes('약학과'));
  assert.ok(!(await departmentNames('고려대학교', '서울캠퍼스')).includes('약학과'));
  assert.ok((await departmentNames('경희대학교', '국제캠퍼스')).includes('국제학과'));
  assert.ok((await departmentNames('경희대학교', '서울캠퍼스')).includes('경영학과'));
  // No catch-all names, and no bracket a 20-character cut left open.
  const [odd] = await db()
    .select({ n: count() })
    .from(departments)
    .where(
      sql`${departments.name} LIKE '기타%' OR length(regexp_replace(${departments.name}, '[^(]', '', 'g')) <> length(regexp_replace(${departments.name}, '[^)]', '', 'g'))`,
    );
  assert.equal(odd!.n, 0);
});

test('D36: an account finds a campus by the words of its name and lists its departments', async () => {
  await rolledBack(async () => {
    const member = await staff('손수민');
    const search = async (query: string) => {
      const response = await call('GET', `/studio/campuses?query=${encodeURIComponent(query)}`, member);
      assert.equal(response.statusCode, 200, response.body);
      return response.json() as { campusId: string; name: string; schoolName: string }[];
    };
    assert.deepEqual((await search('경희 국제')).map((campus) => campus.name), ['경희대학교 국제캠퍼스']);
    assert.deepEqual((await search('  KYUNG  ')).map((campus) => campus.name), []);
    // Schools that start with the word come first, then the campuses named after it; at most 20.
    const seoul = await search('서울');
    assert.equal(seoul.length, 20);
    assert.ok(seoul.every((campus) => campus.name.includes('서울')));
    const firstOther = seoul.findIndex((campus) => !campus.schoolName.startsWith('서울'));
    assert.ok(firstOther === -1 || seoul.slice(firstOther).every((campus) => !campus.schoolName.startsWith('서울')));
    assert.ok(seoul[0]!.schoolName.startsWith('서울'));
    // % and _ are plain characters, not patterns.
    assert.deepEqual(await search('%'), []);
    assert.deepEqual(await search('_'), []);
    for (const url of ['/studio/campuses', '/studio/campuses?query=', '/studio/campuses?query=경희&emailDomain=khu.ac.kr']) {
      expectProblem(await call('GET', encodeURI(url), member), 400, 'VALIDATION_FAILED');
    }
    // Sign-up picks the affiliation before the account exists, so no session is needed (ADR 0018).
    const anonymous = await call('GET', '/studio/campuses?query=%EA%B2%BD%ED%9D%AC', undefined);
    assert.equal(anonymous.statusCode, 200, anonymous.body);

    const [global] = await search('경희대학교 국제');
    const listed = await call('GET', `/studio/campuses/${global!.campusId}/departments`, member);
    assert.equal(listed.statusCode, 200, listed.body);
    const names = (listed.json() as { name: string }[]).map((department) => department.name);
    assert.ok(names.includes('국제학과'));
    assert.deepEqual(names, [...names].sort(new Intl.Collator('ko').compare));
    expectProblem(await call('GET', `/studio/campuses/${uuidv7()}/departments`, member), 404, 'NOT_FOUND');
    expectProblem(await call('GET', '/studio/campuses/khu/departments', member), 400, 'VALIDATION_FAILED');
    const anonymousList = await call('GET', `/studio/campuses/${global!.campusId}/departments`, undefined);
    assert.deepEqual(anonymousList.json(), listed.json());
  });
});

test('UC-41: an admin adds, renames and removes a campus department (R63)', async () => {
  await rolledBack(async () => {
    const stageAdmin = await admin();
    const created = expectDetail(await call('POST', '/admin/schools', stageAdmin, { name: `스테이지대학교 ${hex()}`, emailDomain: `stage-${hex()}.ac.kr` }), 201);
    const campus = created.campuses[0]!.campusId;
    const base = `/admin/campuses/${campus}/departments`;
    const path = (name: string) => `${base}/${encodeURIComponent(name)}`;
    const list = async () => ((await call('GET', `/studio/campuses/${campus}/departments`, stageAdmin)).json() as { name: string }[]).map((d) => d.name);

    // Runs of spaces become one and the ends go, as the seed stores names.
    const added = await call('POST', base, stageAdmin, { name: '  실용음악과   보컬전공 ' });
    assert.equal(added.statusCode, 201, added.body);
    assert.deepEqual(added.json(), { name: '실용음악과 보컬전공' });
    assert.equal((await call('POST', base, stageAdmin, { name: '경영학과' })).statusCode, 201);
    const taken = expectProblem(await call('POST', base, stageAdmin, { name: '경영학과 ' }), 409, 'ALREADY_EXISTS');
    assert.equal(taken.field, 'name');
    for (const name of ['', '   ', '가'.repeat(61)]) expectProblem(await call('POST', base, stageAdmin, { name }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('POST', base, stageAdmin, {}), 400, 'VALIDATION_FAILED');
    expectProblem(await call('POST', `/admin/campuses/${uuidv7()}/departments`, stageAdmin, { name: '경영학과' }), 404, 'NOT_FOUND');
    const detail = expectDetail(await call('GET', `/admin/schools/${created.schoolId}`, stageAdmin));
    assert.equal(detail.campuses[0]!.departmentCount, 2);

    // A name with a slash travels as %2F in the path.
    const renamed = await call('PATCH', path('실용음악과 보컬전공'), stageAdmin, { name: '토목/환경공학부' });
    assert.equal(renamed.statusCode, 200, renamed.body);
    assert.deepEqual(renamed.json(), { name: '토목/환경공학부' });
    assert.deepEqual(await list(), ['경영학과', '토목/환경공학부']);
    expectProblem(await call('PATCH', path('토목/환경공학부'), stageAdmin, { name: '경영학과' }), 409, 'ALREADY_EXISTS');
    expectProblem(await call('PATCH', path('없는학과'), stageAdmin, { name: '새학과' }), 404, 'NOT_FOUND');
    expectProblem(await call('PATCH', `/admin/campuses/${uuidv7()}/departments/${encodeURIComponent('경영학과')}`, stageAdmin, { name: '경영학부' }), 404, 'NOT_FOUND');
    assert.equal((await call('PATCH', path('경영학과'), stageAdmin, { name: '경영학과' })).statusCode, 200);

    // An account that chose the department keeps it: the delete is refused and a rename follows into
    // the account (accounts_department_fkey, ON UPDATE CASCADE).
    await db().update(accounts).set({ campusId: campus, department: '토목/환경공학부', admissionYear: 2024 }).where(eq(accounts.id, stageAdmin.accountId));
    expectProblem(await call('DELETE', path('토목/환경공학부'), stageAdmin), 409, 'DEPARTMENT_IN_USE');
    assert.equal((await call('PATCH', path('토목/환경공학부'), stageAdmin, { name: '토목환경공학부' })).statusCode, 200);
    const [chosen] = await db().select({ department: accounts.department }).from(accounts).where(eq(accounts.id, stageAdmin.accountId));
    assert.equal(chosen!.department, '토목환경공학부');
    assert.equal((await call('PATCH', path('토목환경공학부'), stageAdmin, { name: '토목/환경공학부' })).statusCode, 200);
    await db().update(accounts).set({ campusId: null, department: null, admissionYear: null }).where(eq(accounts.id, stageAdmin.accountId));

    const removed = await call('DELETE', path('토목/환경공학부'), stageAdmin);
    assert.equal(removed.statusCode, 204, removed.body);
    assert.equal(removed.body, '');
    expectProblem(await call('DELETE', path('토목/환경공학부'), stageAdmin), 404, 'NOT_FOUND');
    assert.deepEqual(await list(), ['경영학과']);
  });
});

test('R63: department names hold once per campus in the database', async () => {
  await rolledBack(async () => {
    const campus = await campusId('경희대학교', '국제캠퍼스');
    await rejects('departments_pkey', () => db().insert(departments).values({ campusId: campus, name: '국제학과' }));
    for (const name of [' 국제학과', '국제학과 ', '', '가'.repeat(61)]) {
      await rejects('departments_name_check', () => db().insert(departments).values({ campusId: campus, name }));
    }
    await rejects('departments_campus_id_fkey', () => db().insert(departments).values({ campusId: uuidv7(), name: '국제학과' }));
    // The same name on another campus of the same school is another department.
    await db().insert(departments).values({ campusId: await campusId('경희대학교', '서울캠퍼스'), name: '국제학과' });
  });
});

test('R63: two admins adding one department to a campus at once leave one row', async (t) => {
  const made: { accounts: string[]; schools: string[] } = { accounts: [], schools: [] };
  t.after(async () => {
    const campusIds = made.schools.length
      ? (await db().select({ id: campuses.id }).from(campuses).where(inArray(campuses.schoolId, made.schools))).map((row) => row.id)
      : [];
    if (campusIds.length) await db().delete(departments).where(inArray(departments.campusId, campusIds));
    if (made.schools.length) {
      await db().delete(schoolEmailDomains).where(inArray(schoolEmailDomains.schoolId, made.schools));
      await db().delete(campuses).where(inArray(campuses.schoolId, made.schools));
      await db().delete(schools).where(inArray(schools.id, made.schools));
    }
    if (made.accounts.length) {
      await db().delete(stageAdmins).where(inArray(stageAdmins.accountId, made.accounts));
      await db().delete(accountSessions).where(inArray(accountSessions.accountId, made.accounts));
      await db().delete(accounts).where(inArray(accounts.id, made.accounts));
    }
  });
  const first = await admin();
  const second = await admin();
  made.accounts.push(first.accountId, second.accountId);
  const created = expectDetail(await call('POST', '/admin/schools', first, { name: `스테이지대학교 ${hex()}`, emailDomain: `stage-${hex()}.ac.kr` }), 201);
  made.schools.push(created.schoolId);
  const base = `/admin/campuses/${created.campuses[0]!.campusId}/departments`;
  for (let round = 0; round < 4; round++) {
    const name = `동시학과 ${round}`;
    const responses = await Promise.all([call('POST', base, first, { name }), call('POST', base, second, { name })]);
    assert.deepEqual(responses.map((r) => r.statusCode).sort(), [201, 409], `round ${round}: ${responses.map((r) => r.body).join(' ')}`);
    assert.equal(responses.find((r) => r.statusCode === 409)!.json().code, 'ALREADY_EXISTS');
  }
  const [rows] = await db()
    .select({ n: count() })
    .from(departments)
    .where(eq(departments.campusId, created.campuses[0]!.campusId));
  assert.equal(rows!.n, 4);
});
