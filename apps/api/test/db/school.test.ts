// UC-41 and D56 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the seed,
// the STAGE admin school routes and the constraints that hold R62. Every test runs inside one run()
// that ends by throwing, so nothing is left behind.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { violation } from '../../src/database/constraint.js';
import { accounts, accountSessions, campuses, schoolEmailDomains, schools, stageAdmins } from '../../src/database/schema.js';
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
  campuses: { campusId: string; campusName: string | null; name: string; region: string | null; clubCount: number }[];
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
      campuses: [{ campusId: undefined, campusName: null, name, region: null, clubCount: 0 }],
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
