// UC-02 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db). Clubs are made
// by approving an application (UC-30, club-application.test.ts); here they are inserted directly.
// Most tests run inside one run() that ends by throwing, so nothing is left behind. Races need
// committed rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import {
  accounts,
  accountSessions,
  artists,
  campuses,
  clubMembers,
  clubs,
  departments,
  schools,
  shows,
  showParticipants,
} from '../../src/database/schema.js';
import { MembershipRepository } from '../../src/auth/membership.repository.js';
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
  email: string;
  name: string;
  token: string;
}

// An account with an open session. Sign-up and login are UC-01's tests; here the rows are made directly.
async function staff(name: string): Promise<Staff> {
  const email = `uc02-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row.id, email, name, token };
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

const clubUrl = (clubId: string) => `/studio/clubs/${clubId}`;
const membersUrl = (clubId: string) => `/studio/clubs/${clubId}/members`;
const memberUrl = (clubId: string, accountId: string) => `/studio/clubs/${clubId}/members/${accountId}`;
const handOverUrl = (clubId: string, accountId: string) => `${memberUrl(clubId, accountId)}/hand-over`;
const leaveUrl = (clubId: string) => `/studio/me/clubs/${clubId}`;

// A club with owner as its president, as an approved application leaves it (D13).
async function createClub(owner: Staff, name = '랩인', slug = `rap-in-${hex()}`) {
  const [row] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug, name }).returning({ clubId: clubs.id, slug: clubs.slug, name: clubs.name });
  await db().insert(clubMembers).values({ clubId: row.clubId, accountId: owner.accountId, role: 'PRESIDENT' });
  return row;
}

async function addMember(clubId: string, officer: Staff, member: Staff) {
  const response = await call('POST', membersUrl(clubId), officer, { email: member.email });
  assert.equal(response.statusCode, 201, response.body);
}

// The president names an officer (R38).
async function promote(clubId: string, president: Staff, who: Staff) {
  const response = await call('PATCH', memberUrl(clubId, who.accountId), president, { role: 'OFFICER' });
  assert.equal(response.statusCode, 200, response.body);
}

async function show(clubId: string, slug = `show-${hex()}`) {
  const [row] = await db().insert(shows).values({ clubId, slug, name: slug, ticketingMode: 'NONE' }).returning({ id: shows.id });
  return row.id;
}

async function grant(showId: string, clubId: string, who: Staff, ...roles: ('LEAD' | 'STAFF')[]) {
  await db().insert(showParticipants).values(roles.map((role) => ({ showId, clubId, accountId: who.accountId, role })));
}

async function rolesOf(who: Staff) {
  const rows = await db()
    .select({ showId: showParticipants.showId, role: showParticipants.role })
    .from(showParticipants)
    .where(eq(showParticipants.accountId, who.accountId));
  return rows.map((row) => `${row.showId}:${row.role}`).sort();
}

// accountId → role, for the members of one club.
async function rolesInClub(clubId: string) {
  const rows = await db()
    .select({ accountId: clubMembers.accountId, role: clubMembers.role })
    .from(clubMembers)
    .where(eq(clubMembers.clubId, clubId));
  return Object.fromEntries(rows.map((row) => [row.accountId, row.role]));
}

async function presidents(clubId: string) {
  const rows = await db()
    .select({ accountId: clubMembers.accountId })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.role, 'PRESIDENT')));
  return rows.map((row) => row.accountId).sort();
}

interface Member {
  accountId: string;
  name: string;
  email?: string;
  photoUrl: string | null;
  school: Record<string, unknown> | null;
  role: string;
}

interface MemberList {
  items: Member[];
  total: number;
  memberCount: number;
  page: number | null;
  pageSize: number;
}

async function memberList(clubId: string, who: Staff, query = '') {
  const response = await call('GET', `${membersUrl(clubId)}${query}`, who);
  assert.equal(response.statusCode, 200, response.body);
  return response.json() as MemberList;
}

// 경희대학교 국제캠퍼스 and one of its seeded departments (0021).
async function seededAffiliation() {
  const [row] = await db()
    .select({ campusId: campuses.id })
    .from(campuses)
    .innerJoin(schools, eq(schools.id, campuses.schoolId))
    .innerJoin(departments, and(eq(departments.campusId, campuses.id), eq(departments.name, '국제학과')))
    .where(and(eq(schools.name, '경희대학교'), eq(campuses.name, '국제캠퍼스')));
  assert.ok(row, 'run the 0021 seed');
  return row.campusId;
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

test('UC-02: the president reads the club and its members; no route makes a club any more (D13)', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const slug = `rap-in-${hex()}`;
    const made = await createClub(owner, '랩인', slug);
    const read = await call('GET', clubUrl(made.clubId), owner);
    assert.equal(read.statusCode, 200, read.body);
    const club = read.json();
    assert.deepEqual(Object.keys(club).sort(), ['clubId', 'createdAt', 'description', 'genre', 'homepageUrl', 'instagramUrl', 'name', 'slug']);
    assert.deepEqual({ ...club, createdAt: undefined }, { clubId: made.clubId, slug, name: '랩인', genre: 'HIP_HOP', description: null, homepageUrl: null, instagramUrl: null, createdAt: undefined });

    const members = await memberList(club.clubId, owner);
    assert.deepEqual(Object.keys(members).sort(), ['items', 'memberCount', 'page', 'pageSize', 'total']);
    assert.deepEqual({ ...members, items: undefined }, { items: undefined, total: 1, memberCount: 1, page: null, pageSize: 10 });
    const [me] = members.items;
    assert.deepEqual(Object.keys(me!).sort(), ['accountId', 'createdAt', 'email', 'name', 'photoUrl', 'role', 'school']);
    assert.deepEqual({ ...me, createdAt: undefined }, {
      accountId: owner.accountId, email: owner.email, name: '손수민', photoUrl: null, school: null, role: 'PRESIDENT', createdAt: undefined,
    });

    const home = await call('GET', '/studio/me', owner);
    assert.deepEqual(home.json().clubs, [{ clubId: club.clubId, slug, name: '랩인', genre: 'HIP_HOP', role: 'PRESIDENT' }]);
    assert.equal(home.json().isStageAdmin, false);

    expectProblem(await call('POST', '/studio/clubs', owner, { slug: `${slug}-2`, name: '랩인 2' }), 404, 'NOT_FOUND');
  });
});

test('club info and members are for members only; an unknown club is 404', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const outsider = await staff('바깥');
    const club = await createClub(owner);
    for (const url of [clubUrl(club.clubId), membersUrl(club.clubId)]) {
      expectProblem(await call('GET', url, outsider), 403, 'FORBIDDEN');
      expectProblem(await call('GET', url.replace(club.clubId, uuidv7()), owner), 404, 'NOT_FOUND');
    }
    const malformed = expectProblem(await call('GET', clubUrl('not-a-uuid'), owner), 400, 'VALIDATION_FAILED');
    assert.equal((malformed.errors as { field: string }[])[0].field, 'clubId');
  });
});

test('UC-02 step 2: an officer adds an account by email as a member; a member again is 409, no account is 422', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const narae = await staff('나래');
    const garam = await staff('가람');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, narae);
    await promote(club.clubId, owner, narae);

    // A role in the request is not a way around the president: the field is dropped and the
    // account joins as a member.
    const added = await call('POST', membersUrl(club.clubId), narae, { email: `  ${garam.email.toUpperCase()} `, role: 'OFFICER' });
    assert.equal(added.statusCode, 201, added.body);
    const member = added.json();
    assert.deepEqual(Object.keys(member).sort(), ['accountId', 'createdAt', 'email', 'name', 'photoUrl', 'role', 'school']);
    assert.equal(member.accountId, garam.accountId);
    assert.equal(member.email, garam.email);
    assert.equal(member.role, 'MEMBER');
    assert.equal((await rolesInClub(club.clubId))[garam.accountId], 'MEMBER');

    const again = await call('POST', membersUrl(club.clubId), narae, { email: garam.email });
    assert.equal(expectProblem(again, 409, 'ALREADY_EXISTS').field, 'email');
    expectProblem(
      await call('POST', membersUrl(club.clubId), narae, { email: `nobody-${hex()}@example.com` }),
      422,
      'ACCOUNT_NOT_FOUND',
    );
    const invalid = expectProblem(await call('POST', membersUrl(club.clubId), narae, { email: 'not-an-email' }), 400, 'VALIDATION_FAILED');
    assert.equal((invalid.errors as { field: string }[])[0].field, 'email');
    expectProblem(await call('POST', membersUrl(uuidv7()), narae, { email: garam.email }), 404, 'NOT_FOUND');

    // The new member sees the club on the studio home.
    assert.equal((await call('GET', '/studio/me', garam)).json().clubs[0].role, 'MEMBER');
  });
});

test('members read the list without emails; officers and the president read emails too (ADR 0007)', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const narae = await staff('나래');
    const garam = await staff('가람');
    const haneul = await staff('하늘');
    const club = await createClub(owner);
    for (const who of [narae, garam, haneul]) await addMember(club.clubId, owner, who);
    await promote(club.clubId, owner, narae);
    const emails = new Map([owner, narae, garam, haneul].map((who) => [who.accountId, who.email]));

    const asMember = await call('GET', membersUrl(club.clubId), garam);
    assert.equal(asMember.statusCode, 200, asMember.body);
    const list = (asMember.json() as MemberList).items;
    // D43: the viewer first, then the president, officers and members, each by name.
    assert.deepEqual(list.map((m) => `${m.role} ${m.name}`), ['MEMBER 가람', 'PRESIDENT 손수민', 'OFFICER 나래', 'MEMBER 하늘']);
    const asHaneul = (await memberList(club.clubId, haneul)).items;
    assert.deepEqual(asHaneul.map((m) => m.name), ['하늘', '손수민', '나래', '가람']);
    for (const m of list) assert.deepEqual(Object.keys(m).sort(), ['accountId', 'createdAt', 'name', 'photoUrl', 'role', 'school']);
    assert.ok(!asMember.body.includes('@'), 'no email in the member view');

    for (const officer of [owner, narae]) {
      const full = (await memberList(club.clubId, officer)).items;
      assert.deepEqual(full.map((m) => m.email), full.map((m) => emails.get(m.accountId)));
    }

    // Taken back to member, the officer stops reading emails on its next request.
    assert.equal((await call('PATCH', memberUrl(club.clubId, narae.accountId), owner, { role: 'MEMBER' })).statusCode, 200);
    assert.ok(!(await call('GET', membersUrl(club.clubId), narae)).body.includes('@'));
  });
});

test('D28: the member list narrows by name and role in the D43 order and splits into pages of ten; without a page it is whole', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const club = await createClub(owner);
    // 24 more members: 가람01–가람12, 나래01–나래10, and two with Latin names.
    const names = [
      ...Array.from({ length: 12 }, (_, i) => `가람${String(i + 1).padStart(2, '0')}`),
      ...Array.from({ length: 10 }, (_, i) => `나래${String(i + 1).padStart(2, '0')}`),
      'Kim Sohee',
      'kimchi',
    ];
    const joined: Staff[] = [];
    for (const name of names) {
      const who = await staff(name);
      await addMember(club.clubId, owner, who);
      joined.push(who);
    }
    for (const who of [joined[2]!, joined[13]!]) await promote(club.clubId, owner, who);
    const viewer = joined[20]!; // 나래09, a member

    const whole = await memberList(club.clubId, viewer);
    assert.deepEqual({ ...whole, items: undefined }, { items: undefined, total: 25, memberCount: 25, page: null, pageSize: 10 });
    const order = whole.items.map((m) => m.name);
    assert.deepEqual(order.slice(0, 4), ['나래09', '손수민', '가람03', '나래02']);

    const pages = [1, 2, 3].map((page) => memberList(club.clubId, viewer, `?page=${page}`));
    const [first, second, third] = await Promise.all(pages);
    assert.deepEqual([first!.items.length, second!.items.length, third!.items.length], [10, 10, 5]);
    assert.deepEqual([...first!.items, ...second!.items, ...third!.items].map((m) => m.name), order);
    assert.deepEqual([first!.page, first!.total, first!.memberCount, first!.pageSize], [1, 25, 25, 10]);
    const past = await memberList(club.clubId, viewer, '?page=4');
    assert.deepEqual({ ...past, items: past.items.length }, { items: 0, total: 25, memberCount: 25, page: 4, pageSize: 10 });

    // A part of the name, with the spaces around it and case ignored; the order stays.
    const garam = await memberList(club.clubId, viewer, `?query=${encodeURIComponent('  가람 ')}`);
    assert.equal(garam.total, 12);
    assert.deepEqual(garam.items.map((m) => m.name), order.filter((name) => name.startsWith('가람')));
    const kim = await memberList(club.clubId, viewer, '?query=KIM');
    assert.deepEqual(kim.items.map((m) => m.name).sort(), ['Kim Sohee', 'kimchi']);
    assert.equal((await memberList(club.clubId, viewer, '?query=%20%20')).total, 25);
    assert.deepEqual((await memberList(club.clubId, viewer, '?query=없는이름')).items, []);

    const officers = await memberList(club.clubId, viewer, '?role=OFFICER');
    assert.deepEqual(officers.items.map((m) => m.name), ['가람03', '나래02']);
    assert.deepEqual([officers.total, officers.memberCount], [2, 25]);
    assert.deepEqual((await memberList(club.clubId, viewer, '?role=PRESIDENT')).items.map((m) => m.name), ['손수민']);
    const plainMembers = await memberList(club.clubId, viewer, '?role=MEMBER&query=가람&page=2');
    assert.deepEqual([plainMembers.total, plainMembers.page], [11, 2]);
    assert.deepEqual(plainMembers.items.map((m) => m.name), ['가람12']);

    for (const [query, field] of [
      ['?page=0', 'page'],
      ['?page=1.5', 'page'],
      ['?page=abc', 'page'],
      ['?role=LEAD', 'role'],
      [`?query=${encodeURIComponent('가'.repeat(51))}`, 'query'],
    ] as const) {
      const refused = expectProblem(await call('GET', `${membersUrl(club.clubId)}${query}`, viewer), 400, 'VALIDATION_FAILED');
      assert.equal((refused.errors as { field: string }[])[0]!.field, field, query);
    }
  });
});

test('R51: members read photos and 학교 소속 but no phone or birth date; another club and its officers get 403', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const narae = await staff('나래');
    const outsider = await staff('바깥');
    const club = await createClub(owner);
    const other = await createClub(outsider, '다른 동아리');
    await addMember(club.clubId, owner, narae);
    const campusId = await seededAffiliation();
    const phone = `010${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
    await db()
      .update(accounts)
      .set({ campusId, department: '국제학과', admissionYear: 2024, phone, birthDate: '2001-02-03' })
      .where(eq(accounts.id, narae.accountId));

    const response = await call('GET', membersUrl(club.clubId), owner);
    assert.equal(response.statusCode, 200, response.body);
    const items = (response.json() as MemberList).items;
    assert.deepEqual(items.map((m) => [m.name, m.school]), [
      ['손수민', null],
      ['나래', { campusId, schoolName: '경희대학교', campusName: '국제캠퍼스', name: '경희대학교 국제캠퍼스', department: '국제학과', admissionYear: 2024 }],
    ]);
    for (const hidden of [phone, '2001-02-03', 'phone', 'birthDate']) assert.ok(!response.body.includes(hidden), hidden);

    // The add, role and hand-over answers carry the same 소속.
    const promoted = await call('PATCH', memberUrl(club.clubId, narae.accountId), owner, { role: 'OFFICER' });
    assert.equal((promoted.json() as Member).school?.department, '국제학과');
    assert.ok(!promoted.body.includes(phone));

    // The president of another club is no member here (R51).
    expectProblem(await call('GET', membersUrl(club.clubId), outsider), 403, 'FORBIDDEN');
    expectProblem(await call('GET', `${membersUrl(club.clubId)}?page=1`, outsider), 403, 'FORBIDDEN');
    assert.deepEqual((await memberList(other.clubId, outsider)).items.map((m) => m.name), ['바깥']);
  });
});

test('officers add and expel members; only the president names officers and hands over; roles are read on every request', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const narae = await staff('나래');
    const garam = await staff('가람');
    const daon = await staff('다온');
    const outsider = await staff('바깥');
    const club = await createClub(owner);
    for (const who of [narae, garam, daon]) await addMember(club.clubId, owner, who);
    await promote(club.clubId, owner, narae);

    for (const who of [garam, outsider]) {
      expectProblem(await call('POST', membersUrl(club.clubId), who, { email: outsider.email }), 403, 'FORBIDDEN');
      expectProblem(await call('PATCH', memberUrl(club.clubId, daon.accountId), who, { role: 'OFFICER' }), 403, 'FORBIDDEN');
      expectProblem(await call('POST', handOverUrl(club.clubId, narae.accountId), who), 403, 'FORBIDDEN');
      expectProblem(await call('DELETE', memberUrl(club.clubId, daon.accountId), who), 403, 'FORBIDDEN');
    }

    // An officer adds and expels members but neither names officers nor hands over.
    expectProblem(await call('PATCH', memberUrl(club.clubId, daon.accountId), narae, { role: 'OFFICER' }), 403, 'FORBIDDEN');
    expectProblem(await call('POST', handOverUrl(club.clubId, owner.accountId), narae), 403, 'FORBIDDEN');
    assert.equal((await call('POST', membersUrl(club.clubId), narae, { email: outsider.email })).statusCode, 201);
    assert.equal((await call('DELETE', memberUrl(club.clubId, outsider.accountId), narae)).statusCode, 204);

    // Named an officer, the same session may now add members; taken back, it may not expel.
    await promote(club.clubId, owner, garam);
    assert.equal((await call('POST', membersUrl(club.clubId), garam, { email: outsider.email })).statusCode, 201);
    assert.equal((await call('PATCH', memberUrl(club.clubId, garam.accountId), owner, { role: 'MEMBER' })).statusCode, 200);
    expectProblem(await call('DELETE', memberUrl(club.clubId, outsider.accountId), garam), 403, 'FORBIDDEN');

    // Expelled, it loses even the member routes.
    assert.equal((await call('DELETE', memberUrl(club.clubId, garam.accountId), narae)).statusCode, 204);
    expectProblem(await call('GET', clubUrl(club.clubId), garam), 403, 'FORBIDDEN');
  });
});

test('R2, R39: the president is never taken back or expelled; an officer is taken back before it is expelled', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const narae = await staff('나래');
    const garam = await staff('가람');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, narae);
    await addMember(club.clubId, owner, garam);
    await promote(club.clubId, owner, narae);
    const before = await rolesInClub(club.clubId);

    for (const role of ['OFFICER', 'MEMBER']) {
      expectProblem(await call('PATCH', memberUrl(club.clubId, owner.accountId), owner, { role }), 409, 'TARGET_IS_PRESIDENT');
    }
    for (const who of [owner, narae]) {
      expectProblem(await call('DELETE', memberUrl(club.clubId, owner.accountId), who), 409, 'TARGET_IS_PRESIDENT');
    }
    for (const who of [owner, narae]) {
      expectProblem(await call('DELETE', memberUrl(club.clubId, narae.accountId), who), 409, 'TARGET_IS_OFFICER');
    }
    assert.deepEqual(await rolesInClub(club.clubId), before);

    // Unknown members are 404; asking for the role a member already has changes nothing.
    expectProblem(await call('PATCH', memberUrl(club.clubId, uuidv7()), owner, { role: 'OFFICER' }), 404, 'NOT_FOUND');
    expectProblem(await call('DELETE', memberUrl(club.clubId, uuidv7()), owner), 404, 'NOT_FOUND');
    const same = await call('PATCH', memberUrl(club.clubId, narae.accountId), owner, { role: 'OFFICER' });
    assert.equal(same.statusCode, 200, same.body);
    assert.equal(same.json().role, 'OFFICER');
    // PRESIDENT is not a role to set: it moves only by a hand-over.
    for (const role of ['PRESIDENT', 'ADMIN']) {
      const invalid = await call('PATCH', memberUrl(club.clubId, garam.accountId), owner, { role });
      assert.equal((expectProblem(invalid, 400, 'VALIDATION_FAILED').errors as { field: string }[])[0].field, 'role');
    }

    // Taken back first, the officer can then be expelled.
    assert.equal((await call('PATCH', memberUrl(club.clubId, narae.accountId), owner, { role: 'MEMBER' })).statusCode, 200);
    assert.equal((await call('DELETE', memberUrl(club.clubId, narae.accountId), owner)).statusCode, 204);
    assert.deepEqual(await rolesInClub(club.clubId), { [owner.accountId]: 'PRESIDENT', [garam.accountId]: 'MEMBER' });
  });
});

test('R38: the president hands over to an officer only and becomes an officer', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const narae = await staff('나래');
    const garam = await staff('가람');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, narae);
    await addMember(club.clubId, owner, garam);
    await promote(club.clubId, owner, narae);

    expectProblem(await call('POST', handOverUrl(club.clubId, garam.accountId), owner), 409, 'TARGET_NOT_OFFICER');
    expectProblem(await call('POST', handOverUrl(club.clubId, owner.accountId), owner), 409, 'TARGET_NOT_OFFICER');
    expectProblem(await call('POST', handOverUrl(club.clubId, uuidv7()), owner), 404, 'NOT_FOUND');
    expectProblem(await call('POST', handOverUrl(uuidv7(), narae.accountId), owner), 404, 'NOT_FOUND');
    assert.deepEqual(await presidents(club.clubId), [owner.accountId]);

    const handed = await call('POST', handOverUrl(club.clubId, narae.accountId), owner);
    assert.equal(handed.statusCode, 200, handed.body);
    const president = handed.json();
    assert.deepEqual(Object.keys(president).sort(), ['accountId', 'createdAt', 'email', 'name', 'photoUrl', 'role', 'school']);
    assert.equal(president.accountId, narae.accountId);
    assert.equal(president.role, 'PRESIDENT');
    assert.deepEqual(await rolesInClub(club.clubId), {
      [owner.accountId]: 'OFFICER', [narae.accountId]: 'PRESIDENT', [garam.accountId]: 'MEMBER',
    });

    // The previous president is an officer now: it still adds members but no longer names officers.
    expectProblem(await call('PATCH', memberUrl(club.clubId, garam.accountId), owner, { role: 'OFFICER' }), 403, 'FORBIDDEN');
    expectProblem(await call('POST', handOverUrl(club.clubId, narae.accountId), owner), 403, 'FORBIDDEN');
    assert.equal((await call('GET', '/studio/me', owner)).json().clubs[0].role, 'OFFICER');
    await promote(club.clubId, narae, garam);
    // The new term's president may hand it on again.
    assert.equal((await call('POST', handOverUrl(club.clubId, garam.accountId), narae)).statusCode, 200);
    assert.deepEqual(await presidents(club.clubId), [garam.accountId]);
  });
});

test('R4: expelling a member takes back its roles in this club\'s shows only and keeps the account', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const member = await staff('가람');
    const club = await createClub(owner, '랩인');
    const otherClub = await createClub(member, '밴드부');
    await addMember(club.clubId, owner, member);

    const spring = await show(club.clubId);
    const winter = await show(club.clubId);
    const elsewhere = await show(otherClub.clubId);
    await grant(spring, club.clubId, owner, 'LEAD');
    await grant(spring, club.clubId, member, 'STAFF');
    await grant(winter, club.clubId, owner, 'LEAD', 'STAFF');
    await grant(winter, club.clubId, member, 'STAFF');
    await grant(elsewhere, otherClub.clubId, member, 'LEAD');

    const removed = await call('DELETE', memberUrl(club.clubId, member.accountId), owner);
    assert.equal(removed.statusCode, 204, removed.body);
    assert.equal(removed.body, '');

    assert.deepEqual(await rolesOf(member), [`${elsewhere}:LEAD`]);
    assert.deepEqual(await rolesOf(owner), [`${spring}:LEAD`, `${winter}:LEAD`, `${winter}:STAFF`].sort());
    const left = await db().select().from(clubMembers).where(eq(clubMembers.accountId, member.accountId));
    assert.deepEqual(left.map((row) => row.clubId), [otherClub.clubId]);
    // The account stays and still signs in; its home lists what is left.
    assert.equal((await db().select().from(accounts).where(eq(accounts.id, member.accountId))).length, 1);
    const home = (await call('GET', '/studio/me', member)).json();
    assert.deepEqual(home.clubs.map((c: { clubId: string }) => c.clubId), [otherClub.clubId]);
    assert.deepEqual(home.shows.map((s: { showId: string }) => s.showId), [elsewhere]);
    // Added back, the member starts with no show roles.
    await addMember(club.clubId, owner, member);
    assert.deepEqual(await rolesOf(member), [`${elsewhere}:LEAD`]);
  });
});

test('R3: a show lead is not expelled; TARGET_IS_LEAD names those shows and nothing changes', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const member = await staff('가람');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, member);
    const [first, second, third] = [await show(club.clubId), await show(club.clubId), await show(club.clubId)];
    await grant(first, club.clubId, member, 'LEAD', 'STAFF');
    await grant(second, club.clubId, member, 'LEAD');
    await grant(third, club.clubId, owner, 'LEAD');
    await grant(third, club.clubId, member, 'STAFF');
    const before = await rolesOf(member);

    const refused = await call('DELETE', memberUrl(club.clubId, member.accountId), owner);
    const problem = expectProblem(refused, 409, 'TARGET_IS_LEAD');
    assert.deepEqual(problem.showIds, [first, second].sort());
    assert.deepEqual(await rolesOf(member), before);
    assert.equal((await call('GET', clubUrl(club.clubId), member)).statusCode, 200);

    // Once the president names another lead of each show (UC-05), the member can go.
    const changed = await call('PUT', `/studio/shows/${first}/lead`, owner, { accountId: owner.accountId });
    assert.equal(changed.statusCode, 200, changed.body);
    const still = expectProblem(await call('DELETE', memberUrl(club.clubId, member.accountId), owner), 409, 'TARGET_IS_LEAD');
    assert.deepEqual(still.showIds, [second]);
    assert.equal((await call('PUT', `/studio/shows/${second}/lead`, owner, { accountId: owner.accountId })).statusCode, 200);
    assert.equal((await call('DELETE', memberUrl(club.clubId, member.accountId), owner)).statusCode, 204);
    // The staff roles the lead change left went with the expel (R4).
    assert.deepEqual(await rolesOf(member), []);
  });
});

test('D43, R4, R41: a member and an officer leave on their own; roles in this club go and links come off', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const officer = await staff('가람');
    const member = await staff('나래');
    const club = await createClub(owner, '랩인');
    const otherClub = await createClub(member, '밴드부');
    await addMember(club.clubId, owner, officer);
    await promote(club.clubId, owner, officer);
    await addMember(club.clubId, owner, member);
    const spring = await show(club.clubId);
    const elsewhere = await show(otherClub.clubId);
    await grant(spring, club.clubId, owner, 'LEAD');
    await grant(spring, club.clubId, member, 'STAFF');
    await grant(spring, club.clubId, officer, 'STAFF');
    await grant(elsewhere, otherClub.clubId, member, 'LEAD');
    const [profile] = await db()
      .insert(artists)
      .values({ clubId: club.clubId, accountId: member.accountId, slug: `naerae-${hex()}`, name: '엠씨 나래', bio: '소개' })
      .returning({ id: artists.id });

    const left = await call('DELETE', leaveUrl(club.clubId), member);
    assert.equal(left.statusCode, 204, left.body);
    assert.equal(left.body, '');
    // Its roles in this club's shows went; the club where it is president is untouched (R4).
    assert.deepEqual(await rolesOf(member), [`${elsewhere}:LEAD`]);
    assert.equal((await rolesInClub(club.clubId))[member.accountId], undefined);
    // The profile stays with its bio, without the link (R41).
    const [row] = await db().select({ accountId: artists.accountId, bio: artists.bio }).from(artists).where(eq(artists.id, profile.id));
    assert.deepEqual(row, { accountId: null, bio: '소개' });
    // The club is closed to it now; its other club and the account stay.
    expectProblem(await call('GET', clubUrl(club.clubId), member), 403, 'FORBIDDEN');
    const home = (await call('GET', '/studio/me', member)).json();
    assert.deepEqual(home.clubs.map((c: { clubId: string }) => c.clubId), [otherClub.clubId]);
    // Leaving again finds no membership.
    expectProblem(await call('DELETE', leaveUrl(club.clubId), member), 404, 'NOT_FOUND');

    // An officer leaves too; the president stays the only president (R2).
    assert.equal((await call('DELETE', leaveUrl(club.clubId), officer)).statusCode, 204);
    assert.deepEqual(await rolesOf(officer), []);
    assert.deepEqual(await rolesInClub(club.clubId), { [owner.accountId]: 'PRESIDENT' });
    // Added back, a member starts with no show roles.
    await addMember(club.clubId, owner, member);
    assert.deepEqual(await rolesOf(member), [`${elsewhere}:LEAD`]);
  });
});

test('R2, R3: the president and a show lead do not leave; the lead learns its shows and nothing changes', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const member = await staff('가람');
    const outsider = await staff('다온');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, member);
    expectProblem(await call('DELETE', leaveUrl(club.clubId), owner), 409, 'PRESIDENT_CANNOT_LEAVE');
    assert.equal((await rolesInClub(club.clubId))[owner.accountId], 'PRESIDENT');

    const [first, second] = [await show(club.clubId), await show(club.clubId)];
    await grant(first, club.clubId, member, 'LEAD', 'STAFF');
    await grant(second, club.clubId, member, 'LEAD');
    const before = await rolesOf(member);
    const refused = expectProblem(await call('DELETE', leaveUrl(club.clubId), member), 409, 'LEAD_CANNOT_LEAVE');
    assert.deepEqual(refused.showIds, [first, second].sort());
    assert.deepEqual(await rolesOf(member), before);
    assert.equal((await call('GET', clubUrl(club.clubId), member)).statusCode, 200);

    // Once the president names other leads (UC-05), the member leaves with its staff role.
    for (const showId of [first, second]) {
      assert.equal((await call('PUT', `/studio/shows/${showId}/lead`, owner, { accountId: owner.accountId })).statusCode, 200);
    }
    assert.equal((await call('DELETE', leaveUrl(club.clubId), member)).statusCode, 204);
    assert.deepEqual(await rolesOf(member), []);

    // Not a member, an unknown club and a malformed id.
    expectProblem(await call('DELETE', leaveUrl(club.clubId), outsider), 404, 'NOT_FOUND');
    expectProblem(await call('DELETE', leaveUrl(uuidv7()), outsider), 404, 'NOT_FOUND');
    expectProblem(await call('DELETE', leaveUrl('not-a-uuid'), outsider), 400, 'VALIDATION_FAILED');
    const anonymous = await app.inject({ method: 'DELETE', url: leaveUrl(club.clubId) });
    assert.equal(anonymous.statusCode, 401, anonymous.body);
  });
});

// The races below commit, so they make their own rows and delete them afterwards.
const made = { accounts: [] as string[], clubs: [] as string[] };

async function committedStaff(name: string) {
  const who = await staff(name);
  made.accounts.push(who.accountId);
  return who;
}

async function committedClub(owner: Staff, slug?: string) {
  const club = await createClub(owner, '랩인', slug);
  made.clubs.push(club.clubId);
  return club;
}

// Registered with t.after in each race test, so it runs before the app closes.
async function removeCommitted() {
  const clubIds = [
    ...made.clubs.splice(0),
    ...(await db().select({ id: clubs.id }).from(clubs).where(sql`${clubs.slug} LIKE 'uc02-race-%'`)).map((row) => row.id),
  ];
  if (clubIds.length > 0) {
    await db().delete(showParticipants).where(inArray(showParticipants.clubId, clubIds));
    await db().delete(shows).where(inArray(shows.clubId, clubIds));
    await db().delete(clubMembers).where(inArray(clubMembers.clubId, clubIds));
    await db().delete(clubs).where(inArray(clubs.id, clubIds));
  }
  const accountIds = made.accounts.splice(0);
  if (accountIds.length > 0) {
    await db().delete(accountSessions).where(inArray(accountSessions.accountId, accountIds));
    await db().delete(accounts).where(inArray(accounts.id, accountIds));
  }
}

const statuses = (responses: { statusCode: number }[]) =>
  responses.map((response) => response.statusCode).sort((a, b) => a - b);

// R2 from the consistency queries in docs/architecture/erd.md, for the clubs this file made.
async function clubsWithoutOnePresident(clubIds: string[]) {
  const result = await db().execute<{ id: string }>(sql`
    SELECT c.id
    FROM clubs AS c
    LEFT JOIN club_members AS m ON m.club_id = c.id AND m.role = 'PRESIDENT'
    WHERE c.id IN ${clubIds}
    GROUP BY c.id
    HAVING count(m.account_id) <> 1`);
  return result.rows;
}

// A president with two officers, committed.
async function committedTerm() {
  const president = await committedStaff('손수민');
  const a = await committedStaff('가람');
  const b = await committedStaff('나래');
  const club = await committedClub(president);
  for (const who of [a, b]) {
    await addMember(club.clubId, president, who);
    await promote(club.clubId, president, who);
  }
  return { club, president, a, b };
}

test('scenario "대표가 두 임원진에게 동시에 대표를 넘긴다": one hand-over wins, the other is refused, one president stays', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const { club, president, a, b } = await committedTerm();
    const responses = await Promise.all([
      call('POST', handOverUrl(club.clubId, a.accountId), president),
      call('POST', handOverUrl(club.clubId, b.accountId), president),
    ]);
    assert.deepEqual(statuses(responses), [200, 403], `round ${round}: ${responses.map((r) => r.body).join(' ')}`);
    const [winner, loser] = responses[0].statusCode === 200 ? [a, b] : [b, a];
    assert.deepEqual(await rolesInClub(club.clubId), {
      [president.accountId]: 'OFFICER', [winner.accountId]: 'PRESIDENT', [loser.accountId]: 'OFFICER',
    });
  }
  assert.deepEqual(await clubsWithoutOnePresident(made.clubs), []);
});

test('scenario "대표가 임원진을 해제하는 사이 그 임원진이 부원을 방출한다": only the change that locks first counts', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const { club, president, a: officer } = await committedTerm();
    const member = await committedStaff('다온');
    await addMember(club.clubId, president, member);
    const [demoted, expelled] = await Promise.all([
      call('PATCH', memberUrl(club.clubId, officer.accountId), president, { role: 'MEMBER' }),
      call('DELETE', memberUrl(club.clubId, member.accountId), officer),
    ]);
    assert.equal(demoted.statusCode, 200, demoted.body);
    const roles = await rolesInClub(club.clubId);
    assert.equal(roles[officer.accountId], 'MEMBER');
    if (expelled.statusCode === 204) assert.equal(roles[member.accountId], undefined, `round ${round}`);
    else {
      expectProblem(expelled, 403, 'FORBIDDEN');
      assert.equal(roles[member.accountId], 'MEMBER', `round ${round}`);
    }
  }
});

// Waits until at least this many backends of this database are blocked on a lock.
async function someoneWaitsOnLock(count = 1) {
  for (let i = 0; i < 100; i++) {
    const result = await db().execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`);
    if (result.rows[0].waiting >= count) return;
    await sleep(50);
  }
  assert.fail(`fewer than ${count} requests waited on the club's member lock`);
}

// Runs work in its own transaction and keeps it open, with its locks, until the returned commit()
// is called. A test sends requests while it holds them.
async function hold(work: (memberships: MembershipRepository) => Promise<void>) {
  const memberships = app.get(MembershipRepository);
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let holding!: () => void;
  const held = new Promise<void>((resolve) => (holding = resolve));
  const done = transactions.run(async () => {
    await work(memberships);
    holding();
    await released;
  });
  await held;
  return async () => {
    release();
    await done;
  };
}

// One member change taken the way ClubMembershipService takes it: the club's member lock first.
function holdChange(clubId: string, change: (memberships: MembershipRepository) => Promise<void>) {
  return hold(async (memberships) => {
    await memberships.lockClubMembers(clubId);
    await change(memberships);
  });
}

test('scenario "임원진이 나가는 사이 대표를 넘겨받는다": one side wins and the club keeps one president', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const { club, president, a: officer } = await committedTerm();
    const [left, handed] = await Promise.all([
      call('DELETE', `/studio/me/clubs/${club.clubId}`, officer),
      call('POST', handOverUrl(club.clubId, officer.accountId), president),
    ]);
    const outcome = `${left.statusCode} ${handed.statusCode}`;
    assert.ok(['409 200', '204 404'].includes(outcome), `round ${round}: ${outcome} ${left.body} ${handed.body}`);
    const roles = await rolesInClub(club.clubId);
    if (outcome === '409 200') {
      expectProblem(left, 409, 'PRESIDENT_CANNOT_LEAVE');
      assert.deepEqual([roles[officer.accountId], roles[president.accountId]], ['PRESIDENT', 'OFFICER']);
    } else {
      assert.deepEqual([roles[officer.accountId], roles[president.accountId]], [undefined, 'PRESIDENT']);
    }
  }
  assert.deepEqual(await clubsWithoutOnePresident(made.clubs), []);
});

test('R39: an expel waiting behind the officer\'s demotion sees it committed and is refused', async (t) => {
  t.after(removeCommitted);
  const { club, president, a: officer } = await committedTerm();
  const member = await committedStaff('다온');
  await addMember(club.clubId, president, member);

  // The president takes the officer back and has not committed yet.
  const commit = await holdChange(club.clubId, async (memberships) => {
    await memberships.lockMember(club.clubId, officer.accountId, 'no key update');
    await memberships.updateRole(club.clubId, officer.accountId, 'MEMBER');
  });
  const expel = call('DELETE', memberUrl(club.clubId, member.accountId), officer);
  await someoneWaitsOnLock();
  await commit();
  // The officer held the role when its request started, but lost it before its turn came.
  expectProblem(await expel, 403, 'FORBIDDEN');
  assert.equal((await rolesInClub(club.clubId))[member.accountId], 'MEMBER');
});

test('R2, R38: a second hand-over waiting behind the first finds the president is an officer now', async (t) => {
  t.after(removeCommitted);
  const { club, president, a, b } = await committedTerm();

  const commit = await holdChange(club.clubId, async (memberships) => {
    await memberships.updateRole(club.clubId, president.accountId, 'OFFICER');
    await memberships.updateRole(club.clubId, a.accountId, 'PRESIDENT');
  });
  const second = call('POST', handOverUrl(club.clubId, b.accountId), president);
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await second, 403, 'FORBIDDEN');
  assert.deepEqual(await presidents(club.clubId), [a.accountId]);
  assert.equal((await rolesInClub(club.clubId))[b.accountId], 'OFFICER');
});

test('R38: changes waiting behind naming an officer count the new officer', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('손수민');
  const b = await committedStaff('나래');
  const club = await committedClub(president);
  await addMember(club.clubId, president, b);

  // Under READ COMMITTED a query that waited on a row lock would read the roles as they were when it
  // began; behind the member lock each request reads them afresh.
  const commit = await holdChange(club.clubId, async (memberships) => {
    await memberships.lockMember(club.clubId, b.accountId, 'no key update');
    await memberships.updateRole(club.clubId, b.accountId, 'OFFICER');
  });
  const newcomer = await committedStaff('다온');
  const add = call('POST', membersUrl(club.clubId), b, { email: newcomer.email });
  const handOver = call('POST', handOverUrl(club.clubId, b.accountId), president);
  await someoneWaitsOnLock(2);
  await commit();
  const [added, handed] = await Promise.all([add, handOver]);
  assert.equal(added.statusCode, 201, added.body);
  assert.equal(handed.statusCode, 200, handed.body);
  assert.deepEqual(await presidents(club.clubId), [b.accountId]);
});

test('mixed member changes at once never deadlock and leave one president', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 6; round++) {
    const { club, president, a, b } = await committedTerm();
    const c = await committedStaff('다온');
    const newcomer = await committedStaff('라온');
    await addMember(club.clubId, president, c);
    const responses = await Promise.all([
      call('PATCH', memberUrl(club.clubId, c.accountId), president, { role: 'OFFICER' }),
      call('POST', handOverUrl(club.clubId, a.accountId), president),
      call('PATCH', memberUrl(club.clubId, b.accountId), president, { role: 'MEMBER' }),
      call('POST', membersUrl(club.clubId), b, { email: newcomer.email }),
      call('DELETE', memberUrl(club.clubId, c.accountId), a),
      call('DELETE', memberUrl(club.clubId, b.accountId), a),
    ]);
    for (const response of responses) {
      assert.ok([200, 201, 204, 403, 404, 409].includes(response.statusCode), `round ${round}: ${response.body}`);
    }
    assert.equal((await presidents(club.clubId)).length, 1, `round ${round}`);
  }
  assert.deepEqual(await clubsWithoutOnePresident(made.clubs), []);
});


