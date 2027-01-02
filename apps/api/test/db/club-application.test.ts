// UC-30 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db).
// Most tests run inside one run() that ends by throwing, so nothing is left behind: the requests made
// with app.inject join that transaction. Races need committed rows and separate transactions: those
// tests delete what they made, outbox events included, so the outbox tests still start clean.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, newVerificationToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import {
  accounts,
  accountSessions,
  campuses,
  clubApplications,
  clubMembers,
  clubs,
  emailVerifications,
  outboxEvents,
  schoolEmailDomains,
  schools,
  stageAdmins,
} from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import { uuidv7 } from '../../src/database/uuid.js';

requireDatabaseUrl();
const app = await createApp(undefined, { logger: false });
await app.init();
await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
const transactions = app.get(TransactionService);
const db = () => transactions.executor();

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

// D56: applications choose a campus whose school owns the email's domain (R61). This run's school is
// committed before the tests with a domain of its own and removed after them, once the races below
// have deleted the clubs and applications that point at it.
const testDomain = `uc30-${hex()}.stage-test.ac.kr`;
const schoolEmail = () => `uc30-${hex()}@${testDomain}`;
const [testSchool] = await db().insert(schools).values({ name: `UC30 테스트대학교 ${hex()}` }).returning({ schoolId: schools.id, name: schools.name });
const [testCampusRow] = await db()
  .insert(campuses)
  .values({ schoolId: testSchool!.schoolId, name: null, region: '서울특별시' })
  .returning({ campusId: campuses.id });
await db().insert(schoolEmailDomains).values({ schoolId: testSchool!.schoolId, domain: testDomain });
const testCampus = {
  campusId: testCampusRow!.campusId,
  schoolId: testSchool!.schoolId,
  schoolName: testSchool!.name,
  campusName: null,
  name: testSchool!.name,
  region: '서울특별시',
};
after(async () => {
  await db().delete(schoolEmailDomains).where(eq(schoolEmailDomains.schoolId, testCampus.schoolId));
  await db().delete(campuses).where(eq(campuses.schoolId, testCampus.schoolId));
  await db().delete(schools).where(eq(schools.id, testCampus.schoolId));
  await app.close();
});

interface Staff {
  accountId: string;
  email: string;
  name: string;
  token?: string;
}

async function staff(name: string): Promise<Staff & { token: string }> {
  const email = `uc30-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row.id, email, name, token };
}

// D14: the admin:grant command writes this row; tests write it directly.
async function makeAdmin(who: Staff) {
  await db().insert(stageAdmins).values({ accountId: who.accountId });
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
function call(method: Method, url: string, who: Staff | undefined, payload?: object) {
  const headers = who?.token ? { authorization: `Bearer ${who.token}` } : undefined;
  return app.inject({ method, url, payload, headers });
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

const statuses = (responses: { statusCode: number }[]) =>
  responses.map((response) => response.statusCode).sort((a, b) => a - b);

// The code the worker would mail, read from the outbox like the inbox would show it.
async function sentCode(email: string): Promise<string> {
  const [row] = await db()
    .select({ payload: outboxEvents.payload })
    .from(outboxEvents)
    .where(and(eq(outboxEvents.kind, 'EMAIL_VERIFICATION'), sql`${outboxEvents.payload}->>'to' = ${email}`))
    .orderBy(sql`${outboxEvents.id} DESC`)
    .limit(1);
  assert.ok(row, `a verification mail to ${email}`);
  assert.equal((row.payload as { purpose: string }).purpose, 'SCHOOL');
  return (row.payload as { verificationCode: string }).verificationCode;
}

// UC-30 step 2 through the API.
async function verifySchool(who: Staff, email: string): Promise<string> {
  const started = await call('POST', '/studio/school-verifications', who, { email });
  assert.equal(started.statusCode, 202, started.body);
  const { verificationId } = started.json() as { verificationId: string };
  const confirmed = await call('POST', `/studio/school-verifications/${verificationId}/confirm`, who, {
    verificationCode: await sentCode(email.trim().toLowerCase()),
  });
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  return (confirmed.json() as { verificationToken: string }).verificationToken;
}

// A confirmed verification made directly, for the tests that need many tokens.
async function confirmedToken(email: string, purpose: 'SCHOOL' | 'ACCOUNT' = 'SCHOOL'): Promise<string> {
  const id = uuidv7();
  const token = newVerificationToken(id);
  await db().insert(emailVerifications).values({
    id,
    purpose,
    email,
    secretHash: tokenHash(token),
    verifiedAt: sql`statement_timestamp()`,
    expiresAt: sql`statement_timestamp() + interval '30 minutes'`,
  });
  return token;
}

const form = (slug: string, overrides: object = {}) => ({
  slug,
  name: '랩인',
  genre: 'HIP_HOP',
  description: '경희대 힙합 동아리',
  campusId: testCampus.campusId,
  homepageUrl: 'https://rapin.example.com',
  instagramUrl: 'https://instagram.com/rapin_khu',
  note: '회장, 2027년 1학기',
  ...overrides,
});

const apply = (who: Staff, token: string, slug: string, overrides: object = {}) =>
  call('POST', '/studio/club-applications', who, { ...form(slug, overrides), schoolVerificationToken: token });

async function filed(who: Staff, slug: string) {
  const response = await apply(who, await confirmedToken(schoolEmail()), slug);
  assert.equal(response.statusCode, 201, response.body);
  return response.json() as { applicationId: string; slug: string };
}

const applicationUrl = (id: string) => `/admin/club-applications/${id}`;

async function decisionMails(email: string) {
  const rows = await db()
    .select({ payload: outboxEvents.payload })
    .from(outboxEvents)
    .where(and(eq(outboxEvents.kind, 'CLUB_APPLICATION_DECIDED'), sql`${outboxEvents.payload}->>'to' = ${email}`));
  return rows.map((row) => row.payload);
}

async function presidents(clubId: string) {
  const rows = await db()
    .select({ accountId: clubMembers.accountId })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.role, 'PRESIDENT')));
  return rows.map((row) => row.accountId);
}

test('UC-30: an account applies with a school email, an admin approves, the applicant is the president', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const admin = await staff('운영자');
    await makeAdmin(admin);
    assert.equal((await call('GET', '/studio/me', applicant)).json().isStageAdmin, false);
    assert.equal((await call('GET', '/studio/me', admin)).json().isStageAdmin, true);

    const slug = `uc30-${hex()}`;
    const school = schoolEmail();
    const token = await verifySchool(applicant, `  ${school.toUpperCase()} `);
    const created = await apply(applicant, token, slug, { name: '  랩인  ', note: '  회장, 2027년 1학기 ' });
    assert.equal(created.statusCode, 201, created.body);
    const application = created.json();
    assert.deepEqual(Object.keys(application).sort(), [
      'applicationId', 'campus', 'clubId', 'createdAt', 'decidedAt', 'description', 'genre', 'homepageUrl', 'instagramUrl', 'name', 'note',
      'presidentPostLink', 'previousApplicationId', 'rejectReason', 'schoolEmail', 'schoolName', 'slug', 'status',
    ]);
    assert.deepEqual(
      { ...application, applicationId: undefined, createdAt: undefined },
      {
        applicationId: undefined,
        slug,
        name: '랩인',
        genre: 'HIP_HOP',
        description: '경희대 힙합 동아리',
        campus: testCampus,
        schoolName: testCampus.name,
        schoolEmail: school,
        homepageUrl: 'https://rapin.example.com',
        instagramUrl: 'https://instagram.com/rapin_khu',
        presidentPostLink: null,
        note: '회장, 2027년 1학기',
        previousApplicationId: null,
        status: 'PENDING',
        rejectReason: null,
        clubId: null,
        createdAt: undefined,
        decidedAt: null,
      },
    );
    assert.deepEqual((await call('GET', '/studio/club-applications', applicant)).json(), [application]);

    // The admin queue shows the applicant's account, which the decision mail goes to.
    const queue = (await call('GET', '/admin/club-applications', admin)).json() as { applicationId: string }[];
    const queued = queue.find((row) => row.applicationId === application.applicationId);
    assert.deepEqual(queued, {
      ...application,
      applicant: { accountId: applicant.accountId, email: applicant.email, name: '손수민' },
      decidedBy: null,
    });
    assert.deepEqual((await call('GET', applicationUrl(application.applicationId), admin)).json(), queued);

    const approved = await call('POST', `${applicationUrl(application.applicationId)}/approve`, admin);
    assert.equal(approved.statusCode, 200, approved.body);
    const decision = approved.json();
    assert.equal(decision.status, 'APPROVED');
    assert.deepEqual(decision.decidedBy, { accountId: admin.accountId, name: '운영자' });
    assert.ok(decision.clubId && decision.decidedAt);

    // D13: the club exists with the applicant as its president, and the applicant sees it at home.
    const clubId = decision.clubId as string;
    assert.deepEqual(await presidents(clubId), [applicant.accountId]);
    const home = (await call('GET', '/studio/me', applicant)).json();
    assert.deepEqual(home.clubs, [{ clubId, slug, name: '랩인', genre: 'HIP_HOP', role: 'PRESIDENT' }]);
    const club = await call('GET', `/studio/clubs/${clubId}`, applicant);
    assert.equal(club.statusCode, 200, club.body);
    assert.deepEqual({ ...(club.json() as object), createdAt: undefined }, {
      clubId,
      slug,
      name: '랩인',
      // D34: approving copies the genre too, and the club keeps it (정할 것 26).
      genre: 'HIP_HOP',
      description: '경희대 힙합 동아리',
      // D51: approving copies the two addresses to the club.
      homepageUrl: 'https://rapin.example.com',
      instagramUrl: 'https://instagram.com/rapin_khu',
      createdAt: undefined,
    });
    // ADR 0008: the school email and the note stay out of club responses.
    for (const url of [`/studio/clubs/${clubId}`, `/studio/clubs/${clubId}/members`]) {
      const body = (await call('GET', url, applicant)).body;
      assert.ok(!body.includes(school) && !body.includes('2027년 1학기'), url);
    }

    // R35, R44: the result mail was recorded with the decision.
    assert.deepEqual(await decisionMails(applicant.email), [{ to: applicant.email, clubName: '랩인', status: 'APPROVED' }]);

    const listed = ((await call('GET', '/admin/clubs', admin)).json() as { clubId: string }[]).find((row) => row.clubId === clubId) as object;
    assert.deepEqual({ ...listed, createdAt: undefined }, {
      clubId, slug, name: '랩인', genre: 'HIP_HOP', createdAt: undefined, memberCount: 1,
      president: { accountId: applicant.accountId, name: '손수민' },
      // D56: the campus comes from the application, whose school name and mail domain stay beside it.
      campus: testCampus, applicationSchoolName: testCampus.name, applicationEmailDomain: testDomain,
    });

    // R44: decided once.
    const decidedUrl = applicationUrl(application.applicationId);
    expectProblem(await call('POST', `${decidedUrl}/approve`, admin), 409, 'APPLICATION_DECIDED');
    expectProblem(await call('POST', `${decidedUrl}/reject`, admin, { reason: '늦은 반려' }), 409, 'APPLICATION_DECIDED');
    assert.equal((await decisionMails(applicant.email)).length, 1);
    const approvedList = (await call('GET', '/admin/club-applications?status=APPROVED', admin)).json() as { applicationId: string }[];
    assert.ok(approvedList.some((row) => row.applicationId === application.applicationId));
  });
});

test('UC-30 step 5: a rejection keeps its reason, mails it and frees the account and the slug', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const slug = `uc30-${hex()}`;
    const application = await filed(applicant, slug);
    const url = applicationUrl(application.applicationId);

    expectProblem(await call('POST', `${url}/reject`, admin, { reason: '   ' }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('POST', `${url}/reject`, admin, { reason: '가'.repeat(501) }), 400, 'VALIDATION_FAILED');
    const rejected = await call('POST', `${url}/reject`, admin, { reason: '  공식 계정에서 직책을 확인할 수 없습니다.  ' });
    assert.equal(rejected.statusCode, 200, rejected.body);
    assert.deepEqual(
      [rejected.json().status, rejected.json().rejectReason, rejected.json().clubId],
      ['REJECTED', '공식 계정에서 직책을 확인할 수 없습니다.', null],
    );
    assert.equal((await db().select().from(clubs).where(eq(clubs.slug, slug))).length, 0);
    assert.deepEqual(await decisionMails(applicant.email), [
      { to: applicant.email, clubName: '랩인', status: 'REJECTED', rejectReason: '공식 계정에서 직책을 확인할 수 없습니다.' },
    ]);

    // The applicant sees the reason and files again with the same slug.
    const again = await filed(applicant, slug);
    const mine = (await call('GET', '/studio/club-applications', applicant)).json() as { applicationId: string; status: string }[];
    assert.deepEqual(mine.map((row) => [row.applicationId, row.status]), [
      [again.applicationId, 'PENDING'],
      [application.applicationId, 'REJECTED'],
    ]);
  });
});

test('R61: school verification takes a listed school domain or one under it, and needs a session', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    for (const email of ['uc30@gmail.com', 'uc30@ac.kr', `uc30@${testDomain}.example.com`, `uc30@unlisted-${hex()}.ac.kr`, `uc30@x${testDomain}`]) {
      expectProblem(await call('POST', '/studio/school-verifications', applicant, { email }), 422, 'NOT_SCHOOL_EMAIL');
    }
    // A name under a registered domain is the same school's mail (mail.hongik.ac.kr under hongik.ac.kr).
    assert.equal((await call('POST', '/studio/school-verifications', applicant, { email: `uc30@mail.${testDomain}` })).statusCode, 202);
    // The seed holds the public data's schools: khu.ac.kr is 경희대학교 (D56).
    assert.equal((await call('POST', '/studio/school-verifications', applicant, { email: 'uc30@khu.ac.kr' })).statusCode, 202);
    expectProblem(await call('POST', '/studio/school-verifications', applicant, { email: 'not-an-email' }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('POST', '/studio/school-verifications', undefined, { email: schoolEmail() }), 401, 'UNAUTHENTICATED');
    expectProblem(
      await call('POST', `/studio/school-verifications/${uuidv7()}/confirm`, undefined, { verificationCode: '123456' }),
      401,
      'UNAUTHENTICATED',
    );
    expectProblem(
      await call('POST', `/studio/school-verifications/${uuidv7()}/confirm`, applicant, { verificationCode: '123456' }),
      404,
      'NOT_FOUND',
    );
    expectProblem(await call('GET', '/studio/club-applications', undefined), 401, 'UNAUTHENTICATED');
  });
});

// The refusal that keeps the token is a committed test below: here every request joins one transaction.
test('R5: a school token is used once and only for an application', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const token = await confirmedToken(schoolEmail());
    assert.equal((await apply(applicant, token, `uc30-${hex()}`)).statusCode, 201);

    const other = await staff('다른 신청자');
    expectProblem(await apply(other, token, `uc30-${hex()}`), 410, 'VERIFICATION_EXPIRED');
    expectProblem(await apply(other, await confirmedToken(schoolEmail(), 'ACCOUNT'), `uc30-${hex()}`), 410, 'VERIFICATION_EXPIRED');
    expectProblem(await apply(other, 'not-a-token', `uc30-${hex()}`), 410, 'VERIFICATION_EXPIRED');
    expectProblem(await apply(other, newVerificationToken(uuidv7()), `uc30-${hex()}`), 410, 'VERIFICATION_EXPIRED');
  });
});

test('R42 and R43: one pending application per account; a slug in use by a club or a pending one is refused', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const other = await staff('다른 신청자');
    const slug = `uc30-${hex()}`;
    await filed(applicant, slug);
    expectProblem(await apply(applicant, await confirmedToken(schoolEmail()), `uc30-${hex()}`), 409, 'APPLICATION_PENDING');
    const pendingSlug = expectProblem(await apply(other, await confirmedToken(schoolEmail()), slug), 409, 'ALREADY_EXISTS');
    assert.equal(pendingSlug.field, 'slug');
  });
});

test('malformed applications are 400 and keep the token', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const token = await confirmedToken(schoolEmail());
    const cases: [object, string][] = [
      [{ slug: 'Rap-In' }, 'slug'],
      [{ name: '   ' }, 'name'],
      [{ name: '가'.repeat(51) }, 'name'],
      [{ description: 'a'.repeat(1001) }, 'description'],
      [{ campusId: undefined }, 'campusId'],
      [{ campusId: 'campus' }, 'campusId'],
      // D34: the genre is one of the eight, in the contract's spelling.
      [{ genre: undefined }, 'genre'],
      [{ genre: 'JAZZ' }, 'genre'],
      [{ genre: 'hip_hop' }, 'genre'],
      [{ genre: '힙합' }, 'genre'],
      [{ homepageUrl: undefined }, 'homepageUrl'],
      [{ homepageUrl: 'http://rapin.example.com' }, 'homepageUrl'],
      [{ homepageUrl: 'HTTPS://rapin.example.com' }, 'homepageUrl'],
      [{ homepageUrl: 'https://' }, 'homepageUrl'],
      [{ homepageUrl: `https://rapin.example.com/${'p'.repeat(500)}` }, 'homepageUrl'],
      [{ instagramUrl: undefined }, 'instagramUrl'],
      [{ instagramUrl: 'http://instagram.com/rapin' }, 'instagramUrl'],
      // D51: the club's account page, so the screens can name it with @.
      [{ instagramUrl: 'https://instagram.com/p/C1abc' }, 'instagramUrl'],
      [{ instagramUrl: 'https://rapin.example.com' }, 'instagramUrl'],
      [{ note: '  ' }, 'note'],
      [{ presidentPostLink: 'http://instagram.com/p/rapin' }, 'presidentPostLink'],
      [{ presidentPostLink: 'instagram.com/p/rapin' }, 'presidentPostLink'],
      [{ presidentPostLink: `https://instagram.com/${'p'.repeat(500)}` }, 'presidentPostLink'],
    ];
    for (const [overrides, field] of cases) {
      const slug = 'slug' in overrides ? (overrides.slug as string) : `uc30-${hex()}`;
      const problem = expectProblem(await apply(applicant, token, slug, overrides), 400, 'VALIDATION_FAILED');
      assert.ok((problem.errors as { field: string }[]).some((error) => error.field === field), JSON.stringify(overrides));
    }
    assert.equal((await apply(applicant, token, `uc30-${hex()}`, { description: '' })).json().description, null);
  });
});

type CampusView = typeof testCampus;
const campusesFor = async (who: Staff | undefined, emailDomain: string) => {
  const response = await call('GET', `/studio/campuses?emailDomain=${encodeURIComponent(emailDomain)}`, who);
  assert.equal(response.statusCode, 200, response.body);
  return response.json() as CampusView[];
};

test('R61, D56: the form lists the campuses a school email fits, and an application names one of them', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    // UC-30 step 3: the verified domain, a name under it, capitals and spaces all find the school.
    assert.deepEqual(await campusesFor(applicant, testDomain), [testCampus]);
    assert.deepEqual(await campusesFor(applicant, `mail.${testDomain}`), [testCampus]);
    assert.deepEqual(await campusesFor(applicant, ` @${testDomain.toUpperCase()} `), [testCampus]);
    assert.deepEqual(await campusesFor(applicant, `unlisted-${hex()}.ac.kr`), []);
    expectProblem(await call('GET', '/studio/campuses?emailDomain=not%20a%20domain', applicant), 400, 'VALIDATION_FAILED');
    expectProblem(await call('GET', '/studio/campuses', applicant), 400, 'VALIDATION_FAILED');
    // The campus lists are public data and need no session (docs/adr/0018-phone-verification.md).
    assert.deepEqual(await campusesFor(undefined, testDomain), [testCampus]);
    // The seed gives 경희대학교 both campuses, each with its own hip-hop club (D56).
    const khu = await campusesFor(applicant, 'khu.ac.kr');
    assert.deepEqual(khu.map((campus) => campus.name), ['경희대학교 국제캠퍼스', '경희대학교 서울캠퍼스']);
    assert.deepEqual(khu.map((campus) => campus.region), ['경기도', '서울특별시']);

    // Another school's campus, or one the list does not have, is refused. Each request here joins the
    // test's transaction, so each gets its own token; on its own a refused request rolls back and keeps it.
    const slug = `uc30-${hex()}`;
    expectProblem(await apply(applicant, await confirmedToken(schoolEmail()), slug, { campusId: khu[0]!.campusId }), 422, 'SCHOOL_EMAIL_MISMATCH');
    const missing = expectProblem(await apply(applicant, await confirmedToken(schoolEmail()), slug, { campusId: uuidv7() }), 422, 'REFERENCE_NOT_FOUND');
    assert.equal(missing.field, 'campusId');

    // A second campus and a domain narrowed to it: that domain fits only that campus, while the
    // school-wide domain fits both, the unnamed campus first.
    const [second] = await db()
      .insert(campuses)
      .values({ schoolId: testCampus.schoolId, name: '제2캠퍼스', region: '경기도' })
      .returning({ campusId: campuses.id });
    const narrowed = `g.${testDomain}`;
    await db().insert(schoolEmailDomains).values({ schoolId: testCampus.schoolId, domain: narrowed, campusId: second!.campusId });
    const secondView = { ...testCampus, campusId: second!.campusId, campusName: '제2캠퍼스', name: `${testCampus.name} 제2캠퍼스`, region: '경기도' };
    assert.deepEqual(await campusesFor(applicant, testDomain), [testCampus, secondView]);
    assert.deepEqual(await campusesFor(applicant, narrowed), [secondView]);
    assert.deepEqual(await campusesFor(applicant, `mail.${narrowed}`), [secondView]);
    const narrowedEmail = `uc30-${hex()}@${narrowed}`;
    expectProblem(await apply(applicant, await confirmedToken(narrowedEmail), slug), 422, 'SCHOOL_EMAIL_MISMATCH');
    const filedThere = await apply(applicant, await confirmedToken(narrowedEmail), slug, { campusId: second!.campusId });
    assert.equal(filedThere.statusCode, 201, filedThere.body);
    assert.deepEqual([filedThere.json().campus, filedThere.json().schoolName], [secondView, secondView.name]);
  });
});

test('D56: approving copies the campus to the club; an admin links a club made before the list', async () => {
  await rolledBack(async () => {
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const applicant = await staff('손수민');
    const { applicationId } = await filed(applicant, `uc30-${hex()}`);
    const approved = await call('POST', `${applicationUrl(applicationId)}/approve`, admin);
    assert.equal(approved.statusCode, 200, approved.body);
    const clubId = approved.json().clubId as string;
    const view = await call('GET', `/admin/clubs/${clubId}`, admin);
    assert.equal(view.statusCode, 200, view.body);
    assert.deepEqual(
      [view.json().campus, view.json().applicationSchoolName, view.json().applicationEmailDomain],
      [testCampus, testCampus.name, testDomain],
    );
    // The school email itself stays out of the admin club view.
    assert.ok(!JSON.stringify(view.json()).includes('@'));
    const listed = (await call('GET', '/admin/clubs', admin)).json() as { clubId: string; campus: unknown }[];
    assert.deepEqual(listed.find((club) => club.clubId === clubId)?.campus, testCampus);

    // A club made before D13 has no application and no campus until an admin links it (S184).
    const [old] = await db()
      .insert(clubs)
      .values({ slug: `uc30-${hex()}`, name: '옛 동아리', genre: 'HIP_HOP' })
      .returning({ id: clubs.id });
    const before = (await call('GET', `/admin/clubs/${old!.id}`, admin)).json();
    assert.deepEqual([before.campus, before.applicationSchoolName, before.applicationEmailDomain, before.memberCount], [null, null, null, 0]);
    const linked = await call('PUT', `/admin/clubs/${old!.id}/campus`, admin, { campusId: testCampus.campusId });
    assert.equal(linked.statusCode, 200, linked.body);
    assert.deepEqual(linked.json().campus, testCampus);
    const missing = expectProblem(await call('PUT', `/admin/clubs/${old!.id}/campus`, admin, { campusId: uuidv7() }), 422, 'REFERENCE_NOT_FOUND');
    assert.equal(missing.field, 'campusId');
    expectProblem(await call('PUT', `/admin/clubs/${old!.id}/campus`, admin, { campusId: null }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PUT', `/admin/clubs/${uuidv7()}/campus`, admin, { campusId: testCampus.campusId }), 404, 'NOT_FOUND');
    expectProblem(await call('GET', `/admin/clubs/${uuidv7()}`, admin), 404, 'NOT_FOUND');
    for (const [method, url] of [['GET', `/admin/clubs/${old!.id}`], ['PUT', `/admin/clubs/${old!.id}/campus`]] as const) {
      expectProblem(await call(method, url, applicant, { campusId: testCampus.campusId }), 403, 'FORBIDDEN');
    }

    // Both clubs count for the school in the school list (S183).
    const schoolsFound = (await call('GET', `/admin/schools?q=${encodeURIComponent(testCampus.schoolName)}`, admin)).json();
    assert.deepEqual(schoolsFound, [
      { schoolId: testCampus.schoolId, name: testCampus.schoolName, campusCount: 1, clubCount: 2, emailDomains: [testDomain] },
    ]);
  });
});

test('D56: an application filed before the school list picks a campus when it is filed again', async () => {
  await rolledBack(async () => {
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const applicant = await staff('손수민');
    const email = schoolEmail();
    const [old] = await db()
      .insert(clubApplications)
      .values({
        accountId: applicant.accountId,
        slug: `uc30-${hex()}`,
        name: '랩인',
        genre: 'HIP_HOP',
        schoolName: '스테이지대',
        schoolEmail: email,
        homepageUrl: 'https://rapin.example.com',
        instagramUrl: 'https://instagram.com/rapin_khu',
        note: '회장',
        status: 'REJECTED',
        rejectReason: '학교를 확인할 수 없습니다.',
        decidedByAccountId: admin.accountId,
        decidedAt: sql`statement_timestamp()`,
      })
      .returning({ id: clubApplications.id });
    const mine = (await call('GET', '/studio/club-applications', applicant)).json() as { campus: unknown; schoolName: string }[];
    assert.deepEqual([mine[0]!.campus, mine[0]!.schoolName], [null, '스테이지대']);
    const problem = expectProblem(await reapply(applicant, old!.id, { name: '랩인 크루' }), 400, 'VALIDATION_FAILED');
    assert.deepEqual((problem.errors as { field: string }[]).map((error) => error.field), ['campusId']);
    const again = await reapply(applicant, old!.id, { campusId: testCampus.campusId });
    assert.equal(again.statusCode, 201, again.body);
    assert.deepEqual([again.json().campus, again.json().schoolName, again.json().schoolEmail], [testCampus, testCampus.name, email]);
  });
});

test('#145: the president post link is optional and is stored trimmed or as none', async () => {
  await rolledBack(async () => {
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const withLink = await apply(await staff('손수민'), await confirmedToken(schoolEmail()), `uc30-${hex()}`, {
      presidentPostLink: '  https://instagram.com/p/rapin-president  ',
    });
    assert.equal(withLink.statusCode, 201, withLink.body);
    assert.equal(withLink.json().presidentPostLink, 'https://instagram.com/p/rapin-president');
    // The admin checks the post with the official link (UC-30 step 3).
    const reviewed = (await call('GET', applicationUrl(withLink.json().applicationId), admin)).json();
    assert.equal(reviewed.presidentPostLink, 'https://instagram.com/p/rapin-president');
    const empty = await apply(await staff('나래'), await confirmedToken(schoolEmail()), `uc30-${hex()}`, { presidentPostLink: '' });
    assert.equal(empty.statusCode, 201, empty.body);
    assert.equal(empty.json().presidentPostLink, null);
  });
});

const reapply = (who: Staff | undefined, applicationId: string, payload: object = {}) =>
  call('POST', `/studio/club-applications/${applicationId}/reapply`, who, payload);

async function rejectedApplication(applicant: Staff, admin: Staff, slug: string, overrides: object = {}) {
  const school = schoolEmail();
  const response = await apply(applicant, await confirmedToken(school), slug, overrides);
  assert.equal(response.statusCode, 201, response.body);
  const { applicationId } = response.json() as { applicationId: string };
  const rejected = await call('POST', `${applicationUrl(applicationId)}/reject`, admin, { reason: '회장임을 확인할 수 없습니다.' });
  assert.equal(rejected.statusCode, 200, rejected.body);
  return { applicationId, school, rejected: rejected.json() as Record<string, unknown> };
}

test('R54: the applicant fixes a rejected application and files it again', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const slug = `uc30-${hex()}`;
    const first = await rejectedApplication(applicant, admin, slug, { presidentPostLink: 'https://instagram.com/p/old' });

    // Without a token the verified school email stays (정할 것 10); only the fields sent change.
    const again = await reapply(applicant, first.applicationId, { name: '  랩인 크루 ', genre: 'DANCE', presidentPostLink: null });
    assert.equal(again.statusCode, 201, again.body);
    const second = again.json();
    assert.notEqual(second.applicationId, first.applicationId);
    assert.deepEqual({ ...second, applicationId: undefined, createdAt: undefined }, {
      applicationId: undefined,
      slug,
      name: '랩인 크루',
      genre: 'DANCE',
      description: '경희대 힙합 동아리',
      campus: testCampus,
      schoolName: testCampus.name,
      schoolEmail: first.school,
      homepageUrl: 'https://rapin.example.com',
      instagramUrl: 'https://instagram.com/rapin_khu',
      presidentPostLink: null,
      note: '회장, 2027년 1학기',
      previousApplicationId: first.applicationId,
      status: 'PENDING',
      rejectReason: null,
      clubId: null,
      createdAt: undefined,
      decidedAt: null,
    });

    // The rejected application stays as it was, with its reason.
    const mine = (await call('GET', '/studio/club-applications', applicant)).json() as Record<string, unknown>[];
    assert.deepEqual(mine.map((row) => [row.applicationId, row.status]), [
      [second.applicationId, 'PENDING'],
      [first.applicationId, 'REJECTED'],
    ]);
    const rejectedView = { ...first.rejected };
    delete rejectedView.applicant;
    delete rejectedView.decidedBy;
    assert.deepEqual(mine[1], rejectedView);
    assert.equal(mine[1].presidentPostLink, 'https://instagram.com/p/old');

    // The admin sees which application this one fixes.
    const reviewed = (await call('GET', applicationUrl(second.applicationId), admin)).json();
    assert.deepEqual(reviewed, { ...second, applicant: { accountId: applicant.accountId, email: applicant.email, name: '손수민' }, decidedBy: null });

    // A changed school email needs its own verification; empty strings clear the optional fields.
    const rejectedAgain = await call('POST', `${applicationUrl(second.applicationId)}/reject`, admin, { reason: '학교를 확인할 수 없습니다.' });
    assert.equal(rejectedAgain.statusCode, 200, rejectedAgain.body);
    const newSchool = schoolEmail();
    const third = await reapply(applicant, second.applicationId, {
      schoolVerificationToken: await verifySchool(applicant, newSchool),
      description: '',
      presidentPostLink: 'https://instagram.com/p/new',
      slug: `uc30-${hex()}`,
    });
    assert.equal(third.statusCode, 201, third.body);
    assert.deepEqual(
      [third.json().schoolEmail, third.json().description, third.json().presidentPostLink, third.json().previousApplicationId, third.json().name],
      [newSchool, null, 'https://instagram.com/p/new', second.applicationId, '랩인 크루'],
    );
    assert.equal(third.json().genre, 'DANCE');

    // An approval of the fixed application makes the club as usual (D13).
    const approved = await call('POST', `${applicationUrl(third.json().applicationId)}/approve`, admin);
    assert.equal(approved.statusCode, 200, approved.body);
    const clubId = approved.json().clubId as string;
    assert.deepEqual(await presidents(clubId), [applicant.accountId]);
    // D34: the club gets the genre of the application that was approved, not of the first one.
    assert.equal((await call('GET', `/studio/clubs/${clubId}`, applicant)).json().genre, 'DANCE');
    // Q10: the post link stays out of club responses, like the school email.
    for (const url of [`/studio/clubs/${clubId}`, `/studio/clubs/${clubId}/members`, '/studio/me']) {
      const body = (await call('GET', url, applicant)).body;
      assert.ok(!body.includes('instagram.com/p/new') && !body.includes(newSchool), url);
    }
  });
});

test('D51: an application filed with one official link before migration 0014 needs the missing address to be filed again', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const first = await rejectedApplication(applicant, admin, `uc30-${hex()}`);
    // Migration 0014 moved an instagram.com link to instagramUrl and left homepageUrl empty.
    await db().update(clubApplications).set({ homepageUrl: null }).where(eq(clubApplications.id, first.applicationId));
    const mine = (await call('GET', '/studio/club-applications', applicant)).json() as Record<string, unknown>[];
    assert.deepEqual([mine[0].homepageUrl, mine[0].instagramUrl], [null, 'https://instagram.com/rapin_khu']);

    const missing = expectProblem(await reapply(applicant, first.applicationId, { name: '랩인 크루' }), 400, 'VALIDATION_FAILED');
    assert.deepEqual((missing.errors as { field: string }[]).map((error) => error.field), ['homepageUrl']);
    const rows = await db().select({ id: clubApplications.id }).from(clubApplications).where(eq(clubApplications.accountId, applicant.accountId));
    assert.deepEqual(rows.map((row) => row.id), [first.applicationId]);

    const again = await reapply(applicant, first.applicationId, { homepageUrl: 'https://rapin.example.com' });
    assert.equal(again.statusCode, 201, again.body);
    assert.deepEqual([again.json().homepageUrl, again.json().instagramUrl], ['https://rapin.example.com', 'https://instagram.com/rapin_khu']);
  });
});

test('R54: only your own rejected application is filed again, and the refusals change nothing', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const other = await staff('다른 신청자');
    const admin = await staff('운영자');
    await makeAdmin(admin);

    // Another account's application is not there for this account.
    const theirs = await rejectedApplication(other, admin, `uc30-${hex()}`);
    expectProblem(await reapply(applicant, theirs.applicationId), 404, 'NOT_FOUND');
    expectProblem(await reapply(applicant, uuidv7()), 404, 'NOT_FOUND');
    expectProblem(await reapply(applicant, 'not-a-uuid'), 400, 'VALIDATION_FAILED');
    expectProblem(await reapply(undefined, theirs.applicationId), 401, 'UNAUTHENTICATED');

    // A pending application is decided first; an approved one made its club.
    const pending = await filed(applicant, `uc30-${hex()}`);
    expectProblem(await reapply(applicant, pending.applicationId), 409, 'APPLICATION_PENDING');
    assert.equal((await call('POST', `${applicationUrl(pending.applicationId)}/approve`, admin)).statusCode, 200);
    expectProblem(await reapply(applicant, pending.applicationId), 409, 'APPLICATION_NOT_REJECTED');

    // R42: a rejected application is not filed again while another one waits.
    const rejected = await rejectedApplication(applicant, admin, `uc30-${hex()}`);
    await filed(applicant, `uc30-${hex()}`);
    expectProblem(await reapply(applicant, rejected.applicationId, { slug: `uc30-${hex()}` }), 409, 'APPLICATION_PENDING');

    // R43: a slug a pending application holds is refused; R5: a bad token is refused.
    const waiting = await filed(other, `uc30-${hex()}`);
    const late = await staff('늦은 신청자');
    const lateRejected = await rejectedApplication(late, admin, `uc30-${hex()}`);
    const taken = expectProblem(await reapply(late, lateRejected.applicationId, { slug: waiting.slug }), 409, 'ALREADY_EXISTS');
    assert.equal(taken.field, 'slug');
    expectProblem(await reapply(late, lateRejected.applicationId, { schoolVerificationToken: 'not-a-token' }), 410, 'VERIFICATION_EXPIRED');
    expectProblem(
      await reapply(late, lateRejected.applicationId, { schoolVerificationToken: await confirmedToken(schoolEmail(), 'ACCOUNT') }),
      410,
      'VERIFICATION_EXPIRED',
    );

    const cases: [object, string][] = [
      [{ slug: 'Rap-In' }, 'slug'],
      [{ name: '  ' }, 'name'],
      [{ name: null }, 'name'],
      [{ campusId: null }, 'campusId'],
      [{ campusId: 'campus' }, 'campusId'],
      [{ genre: null }, 'genre'],
      [{ genre: 'JAZZ' }, 'genre'],
      [{ homepageUrl: null }, 'homepageUrl'],
      [{ homepageUrl: 'http://rapin.example.com' }, 'homepageUrl'],
      [{ instagramUrl: null }, 'instagramUrl'],
      [{ instagramUrl: 'https://instagram.com/p/C1abc' }, 'instagramUrl'],
      [{ presidentPostLink: 'http://instagram.com/p/rapin' }, 'presidentPostLink'],
      [{ note: null }, 'note'],
      [{ description: 'a'.repeat(1001) }, 'description'],
    ];
    for (const [payload, field] of cases) {
      const problem = expectProblem(await reapply(late, lateRejected.applicationId, payload), 400, 'VALIDATION_FAILED');
      assert.ok((problem.errors as { field: string }[]).some((error) => error.field === field), JSON.stringify(payload));
    }
    const lateRows = await db().select().from(clubApplications).where(eq(clubApplications.accountId, late.accountId));
    assert.deepEqual(lateRows.map((row) => [row.id, row.status]), [[lateRejected.applicationId, 'REJECTED']]);
  });
});

test('D14: the admin API is for STAGE admins only, and an admin gets no club rights', async () => {
  await rolledBack(async () => {
    const president = await staff('대표');
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const [club] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc30-${hex()}`, name: '랩인' }).returning({ id: clubs.id });
    await db().insert(clubMembers).values({ clubId: club.id, accountId: president.accountId, role: 'PRESIDENT' });
    const application = await filed(await staff('신청자'), `uc30-${hex()}`);

    // A club role does not open the admin API, and the target is not looked up first.
    const routes: [Method, string, object?][] = [
      ['GET', '/admin/club-applications'],
      ['GET', applicationUrl(application.applicationId)],
      ['GET', applicationUrl(uuidv7())],
      ['POST', `${applicationUrl(application.applicationId)}/approve`],
      ['POST', `${applicationUrl(uuidv7())}/approve`],
      ['POST', `${applicationUrl(application.applicationId)}/reject`, { reason: '이유' }],
      ['GET', '/admin/clubs'],
    ];
    for (const [method, url, payload] of routes) {
      expectProblem(await call(method, url, president, payload), 403, 'FORBIDDEN');
      expectProblem(await call(method, url, undefined, payload), 401, 'UNAUTHENTICATED');
    }
    const [row] = await db().select().from(clubApplications).where(eq(clubApplications.id, application.applicationId));
    assert.equal(row.status, 'PENDING');

    expectProblem(await call('GET', applicationUrl(uuidv7()), admin), 404, 'NOT_FOUND');
    expectProblem(await call('POST', `${applicationUrl(uuidv7())}/approve`, admin), 404, 'NOT_FOUND');
    expectProblem(await call('GET', applicationUrl('not-a-uuid'), admin), 400, 'VALIDATION_FAILED');
    expectProblem(await call('GET', '/admin/club-applications?status=OPEN', admin), 400, 'VALIDATION_FAILED');
    // A STAGE admin is not a member of the club.
    expectProblem(await call('GET', `/studio/clubs/${club.id}/members`, admin), 403, 'FORBIDDEN');
  });
});

test('R43: approving a slug that a club took meanwhile changes nothing', async () => {
  await rolledBack(async () => {
    const applicant = await staff('손수민');
    const admin = await staff('운영자');
    await makeAdmin(admin);
    const slug = `uc30-${hex()}`;
    const application = await filed(applicant, slug);
    // Clubs made before applications existed have no application row (D13).
    await db().insert(clubs).values({ genre: 'HIP_HOP', slug, name: '먼저 생긴 동아리' });
    const refused = expectProblem(await call('POST', `${applicationUrl(application.applicationId)}/approve`, admin), 409, 'ALREADY_EXISTS');
    assert.equal(refused.field, 'slug');
    const [row] = await db().select().from(clubApplications).where(eq(clubApplications.id, application.applicationId));
    assert.equal(row.status, 'PENDING');
    assert.deepEqual(await decisionMails(applicant.email), []);
  });
});

// The races below commit, so they make their own rows and delete them afterwards.
const made = { accounts: [] as Staff[], schoolEmails: [] as string[] };

async function committedStaff(name: string) {
  const who = await staff(name);
  made.accounts.push(who);
  return who;
}

async function committedToken() {
  const email = schoolEmail();
  made.schoolEmails.push(email);
  return confirmedToken(email);
}

// Registered with t.after in each race test, so it runs before the app closes.
async function removeCommitted() {
  const people = made.accounts.splice(0);
  const emails = [...people.map((who) => who.email), ...made.schoolEmails.splice(0)];
  const accountIds = people.map((who) => who.accountId);
  if (emails.length > 0) {
    await db().delete(outboxEvents).where(inArray(sql`${outboxEvents.payload}->>'to'`, emails));
    await db().delete(emailVerifications).where(inArray(emailVerifications.email, emails));
  }
  if (accountIds.length === 0) return;
  await db().delete(clubApplications).where(inArray(clubApplications.accountId, accountIds));
  const raceClubs = (await db().select({ id: clubs.id }).from(clubs).where(like(clubs.slug, 'uc30-race-%'))).map((row) => row.id);
  if (raceClubs.length > 0) {
    await db().delete(clubMembers).where(inArray(clubMembers.clubId, raceClubs));
    await db().delete(clubs).where(inArray(clubs.id, raceClubs));
  }
  await db().delete(stageAdmins).where(inArray(stageAdmins.accountId, accountIds));
  await db().delete(accountSessions).where(inArray(accountSessions.accountId, accountIds));
  await db().delete(accounts).where(inArray(accounts.id, accountIds));
}

test('R5: a refused application rolls back and leaves the school token usable', async (t) => {
  t.after(removeCommitted);
  const owner = await committedStaff('기존 대표');
  const applicant = await committedStaff('손수민');
  const taken = `uc30-race-${hex()}`;
  const [club] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: taken, name: '기존 동아리' }).returning({ id: clubs.id });
  await db().insert(clubMembers).values({ clubId: club.id, accountId: owner.accountId, role: 'PRESIDENT' });
  const token = await committedToken();
  expectProblem(await apply(applicant, token, taken), 409, 'ALREADY_EXISTS');
  assert.deepEqual(await db().select().from(clubApplications).where(eq(clubApplications.accountId, applicant.accountId)), []);
  assert.equal((await apply(applicant, token, `uc30-race-${hex()}`)).statusCode, 201);
  expectProblem(await apply(owner, token, `uc30-race-${hex()}`), 410, 'VERIFICATION_EXPIRED');
});

test('R44: approving and rejecting one application at once leave one decision, one club at most and one mail', async (t) => {
  t.after(removeCommitted);
  const first = await committedStaff('관리자 1');
  const second = await committedStaff('관리자 2');
  await makeAdmin(first);
  await makeAdmin(second);
  for (let round = 0; round < 6; round++) {
    const applicant = await committedStaff(`신청자 ${round}`);
    const slug = `uc30-race-${hex()}`;
    const response = await apply(applicant, await committedToken(), slug);
    assert.equal(response.statusCode, 201, response.body);
    const url = applicationUrl(response.json().applicationId);
    const [a, b] = round % 2 === 0 ? [first, second] : [second, first];
    const responses = await Promise.all([
      call('POST', `${url}/approve`, a),
      call('POST', `${url}/reject`, b, { reason: '동시에 반려' }),
    ]);
    assert.deepEqual(statuses(responses), [200, 409], `round ${round}: ${responses.map((r) => r.body).join(' ')}`);
    const loser = responses.find((r) => r.statusCode === 409)!;
    assert.equal(loser.json().code, 'APPLICATION_DECIDED');

    const [row] = await db().select().from(clubApplications).where(eq(clubApplications.id, response.json().applicationId));
    const madeClubs = await db().select({ id: clubs.id }).from(clubs).where(eq(clubs.slug, slug));
    const mails = await decisionMails(applicant.email);
    assert.equal(mails.length, 1, `round ${round}`);
    assert.equal((mails[0] as { status: string }).status, row.status);
    if (row.status === 'APPROVED') {
      assert.deepEqual(madeClubs.map((club) => club.id), [row.clubId]);
      assert.deepEqual(await presidents(row.clubId!), [applicant.accountId]);
    } else {
      assert.deepEqual(madeClubs, []);
    }
  }
});

test('R43: two accounts asking for one slug at once leave one pending application', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 4; round++) {
    const a = await committedStaff('가람');
    const b = await committedStaff('나래');
    const slug = `uc30-race-${hex()}`;
    const responses = await Promise.all([apply(a, await committedToken(), slug), apply(b, await committedToken(), slug)]);
    assert.deepEqual(statuses(responses), [201, 409], `round ${round}`);
    assert.equal(responses.find((r) => r.statusCode === 409)!.json().code, 'ALREADY_EXISTS');
    const pending = await db()
      .select()
      .from(clubApplications)
      .where(and(eq(clubApplications.slug, slug), eq(clubApplications.status, 'PENDING')));
    assert.equal(pending.length, 1);
  }
});

test('R42: one account applying twice at once leaves one pending application', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 4; round++) {
    const applicant = await committedStaff('손수민');
    const responses = await Promise.all([
      apply(applicant, await committedToken(), `uc30-race-${hex()}`),
      apply(applicant, await committedToken(), `uc30-race-${hex()}`),
    ]);
    assert.deepEqual(statuses(responses), [201, 409], `round ${round}`);
    assert.equal(responses.find((r) => r.statusCode === 409)!.json().code, 'APPLICATION_PENDING');
    const rows = await db().select().from(clubApplications).where(eq(clubApplications.accountId, applicant.accountId));
    assert.equal(rows.length, 1);
  }
});

test('R43: an application racing the approval of the same slug is refused either way', async (t) => {
  t.after(removeCommitted);
  const admin = await committedStaff('관리자');
  await makeAdmin(admin);
  for (let round = 0; round < 6; round++) {
    const first = await committedStaff('먼저 낸 사람');
    const late = await committedStaff('늦게 낸 사람');
    const slug = `uc30-race-${hex()}`;
    const filedFirst = await apply(first, await committedToken(), slug);
    assert.equal(filedFirst.statusCode, 201, filedFirst.body);
    const lateToken = await committedToken();
    const [approved, applied] = await Promise.all([
      call('POST', `${applicationUrl(filedFirst.json().applicationId)}/approve`, admin),
      apply(late, lateToken, slug),
    ]);
    assert.equal(approved.statusCode, 200, `round ${round}: ${approved.body}`);
    expectProblem(applied, 409, 'ALREADY_EXISTS');
    const holders = await db()
      .select({ id: clubApplications.id })
      .from(clubApplications)
      .where(and(eq(clubApplications.slug, slug), or(eq(clubApplications.status, 'PENDING'), eq(clubApplications.status, 'APPROVED'))));
    assert.equal(holders.length, 1, `round ${round}`);
  }
});

// Files an application and rejects it, both committed.
async function committedRejection(applicant: Staff, admin: Staff, slug: string) {
  const response = await apply(applicant, await committedToken(), slug);
  assert.equal(response.statusCode, 201, response.body);
  const { applicationId } = response.json() as { applicationId: string };
  const rejected = await call('POST', `${applicationUrl(applicationId)}/reject`, admin, { reason: '동시에 다시 신청' });
  assert.equal(rejected.statusCode, 200, rejected.body);
  return applicationId;
}

test('R54, R5: a refused filing again rolls back, keeps the rejected application and leaves the new token usable', async (t) => {
  t.after(removeCommitted);
  const admin = await committedStaff('관리자');
  await makeAdmin(admin);
  const applicant = await committedStaff('손수민');
  const slug = `uc30-race-${hex()}`;
  const rejectedId = await committedRejection(applicant, admin, slug);
  const [before] = await db().select().from(clubApplications).where(eq(clubApplications.id, rejectedId));
  // A club took the slug after the rejection: the insert goes in, then the slug check undoes it (R43).
  await db().insert(clubs).values({ genre: 'HIP_HOP', slug, name: '먼저 생긴 동아리' });
  const token = await committedToken();
  expectProblem(await reapply(applicant, rejectedId, { schoolVerificationToken: token }), 409, 'ALREADY_EXISTS');
  const rows = await db().select().from(clubApplications).where(eq(clubApplications.accountId, applicant.accountId));
  assert.deepEqual(rows, [before]);

  const filedAgain = await reapply(applicant, rejectedId, { schoolVerificationToken: token, slug: `uc30-race-${hex()}` });
  assert.equal(filedAgain.statusCode, 201, filedAgain.body);
  assert.equal(filedAgain.json().schoolEmail, made.schoolEmails.at(-1));
  const other = await committedStaff('다른 신청자');
  expectProblem(await apply(other, token, `uc30-race-${hex()}`), 410, 'VERIFICATION_EXPIRED');
});

test('R42, R54: filing one rejected application again twice at once leaves one pending application', async (t) => {
  t.after(removeCommitted);
  const admin = await committedStaff('관리자');
  await makeAdmin(admin);
  for (let round = 0; round < 4; round++) {
    const applicant = await committedStaff('손수민');
    const rejectedId = await committedRejection(applicant, admin, `uc30-race-${hex()}`);
    const responses = await Promise.all([
      reapply(applicant, rejectedId, { name: '랩인 1' }),
      reapply(applicant, rejectedId, { name: '랩인 2', slug: `uc30-race-${hex()}` }),
    ]);
    assert.deepEqual(statuses(responses), [201, 409], `round ${round}: ${responses.map((r) => r.body).join(' ')}`);
    assert.equal(responses.find((r) => r.statusCode === 409)!.json().code, 'APPLICATION_PENDING');
    const rows = await db().select().from(clubApplications).where(eq(clubApplications.accountId, applicant.accountId));
    assert.deepEqual(
      rows.map((row) => [row.status, row.previousApplicationId]).sort(),
      [['PENDING', rejectedId], ['REJECTED', null]],
    );
  }
});
