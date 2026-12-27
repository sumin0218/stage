// UC-02 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db).
// Most tests run inside one run() that ends by throwing, so nothing is left behind. Races need
// committed rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, clubMembers, clubs, shows, showStaff } from '../../src/database/schema.js';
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

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

const clubUrl = (clubId: string) => `/studio/clubs/${clubId}`;
const membersUrl = (clubId: string) => `/studio/clubs/${clubId}/members`;
const memberUrl = (clubId: string, accountId: string) => `/studio/clubs/${clubId}/members/${accountId}`;

async function createClub(owner: Staff, name = '랩인', slug = `rap-in-${hex()}`) {
  const response = await call('POST', '/studio/clubs', owner, { slug, name });
  assert.equal(response.statusCode, 201, response.body);
  return response.json() as { clubId: string; slug: string; name: string; description: string | null; createdAt: string };
}

async function addMember(clubId: string, admin: Staff, member: Staff, role?: 'ADMIN' | 'MEMBER') {
  const response = await call('POST', membersUrl(clubId), admin, { email: member.email, role });
  assert.equal(response.statusCode, 201, response.body);
}

async function show(clubId: string, slug = `show-${hex()}`) {
  const [row] = await db().insert(shows).values({ clubId, slug, name: slug, ticketingMode: 'NONE' }).returning({ id: shows.id });
  return row.id;
}

async function grant(showId: string, clubId: string, who: Staff, ...roles: ('LEAD' | 'STAGE_MANAGER' | 'DOOR_STAFF')[]) {
  await db().insert(showStaff).values(roles.map((role) => ({ showId, clubId, accountId: who.accountId, role })));
}

async function rolesOf(who: Staff) {
  const rows = await db()
    .select({ showId: showStaff.showId, role: showStaff.role })
    .from(showStaff)
    .where(eq(showStaff.accountId, who.accountId));
  return rows.map((row) => `${row.showId}:${row.role}`).sort();
}

async function admins(clubId: string) {
  const rows = await db()
    .select({ accountId: clubMembers.accountId })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.role, 'ADMIN')));
  return rows.map((row) => row.accountId).sort();
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

test('UC-02 step 1: the account that makes a club is its first member and admin', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const slug = `rap-in-${hex()}`;
    const created = await call('POST', '/studio/clubs', owner, { slug, name: '  랩인  ', description: '' });
    assert.equal(created.statusCode, 201, created.body);
    const club = created.json();
    assert.deepEqual(Object.keys(club).sort(), ['clubId', 'createdAt', 'description', 'name', 'slug']);
    assert.equal(club.slug, slug);
    assert.equal(club.name, '랩인');
    assert.equal(club.description, null);

    assert.deepEqual(await admins(club.clubId), [owner.accountId]);
    const read = await call('GET', clubUrl(club.clubId), owner);
    assert.equal(read.statusCode, 200, read.body);
    assert.deepEqual(read.json(), club);

    const members = await call('GET', membersUrl(club.clubId), owner);
    assert.equal(members.statusCode, 200, members.body);
    const [me] = members.json();
    assert.deepEqual(Object.keys(me).sort(), ['accountId', 'createdAt', 'email', 'name', 'role']);
    assert.deepEqual({ ...me, createdAt: undefined }, {
      accountId: owner.accountId, email: owner.email, name: '손수민', role: 'ADMIN', createdAt: undefined,
    });

    const home = await call('GET', '/studio/me', owner);
    assert.deepEqual(home.json().clubs, [{ clubId: club.clubId, slug, name: '랩인', role: 'ADMIN' }]);

    const described = await call('POST', '/studio/clubs', owner, { slug: `${slug}-2`, name: '랩인 2', description: ' 힙합 동아리 ' });
    assert.equal(described.json().description, '힙합 동아리');
  });
});

test('R6: a slug in use is 409 ALREADY_EXISTS on slug; a malformed request is 400', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const club = await createClub(owner);
    const taken = await call('POST', '/studio/clubs', owner, { slug: club.slug, name: '다른 동아리' });
    assert.equal(expectProblem(taken, 409, 'ALREADY_EXISTS').field, 'slug');

    const cases: [object, string][] = [
      [{ slug: 'Rap-In', name: '랩인' }, 'slug'],
      [{ slug: 'rap--in', name: '랩인' }, 'slug'],
      [{ slug: 'a'.repeat(61), name: '랩인' }, 'slug'],
      [{ slug: 'rap-in', name: '   ' }, 'name'],
      [{ slug: 'rap-in', name: '가'.repeat(51) }, 'name'],
      [{ slug: 'rap-in', name: '랩인', description: 'a'.repeat(1001) }, 'description'],
    ];
    for (const [payload, field] of cases) {
      const response = await call('POST', '/studio/clubs', owner, payload);
      const problem = expectProblem(response, 400, 'VALIDATION_FAILED');
      assert.ok((problem.errors as { field: string }[]).some((error) => error.field === field), JSON.stringify(payload));
    }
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

test('UC-02 step 2: an admin adds an account by email; a member again is 409, no account is 422', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const garam = await staff('가람');
    const narae = await staff('나래');
    const club = await createClub(owner);

    const added = await call('POST', membersUrl(club.clubId), owner, { email: `  ${garam.email.toUpperCase()} ` });
    assert.equal(added.statusCode, 201, added.body);
    const member = added.json();
    assert.deepEqual(Object.keys(member).sort(), ['accountId', 'createdAt', 'email', 'name', 'role']);
    assert.equal(member.accountId, garam.accountId);
    assert.equal(member.email, garam.email);
    assert.equal(member.role, 'MEMBER');

    const again = await call('POST', membersUrl(club.clubId), owner, { email: garam.email, role: 'ADMIN' });
    assert.equal(expectProblem(again, 409, 'ALREADY_EXISTS').field, 'email');
    expectProblem(
      await call('POST', membersUrl(club.clubId), owner, { email: `nobody-${hex()}@example.com` }),
      422,
      'ACCOUNT_NOT_FOUND',
    );
    const invalid = await call('POST', membersUrl(club.clubId), owner, { email: garam.email, role: 'LEAD' });
    expectProblem(invalid, 400, 'VALIDATION_FAILED');
    expectProblem(await call('POST', membersUrl(uuidv7()), owner, { email: garam.email }), 404, 'NOT_FOUND');

    await addMember(club.clubId, owner, narae, 'ADMIN');
    const list = (await call('GET', membersUrl(club.clubId), garam)).json();
    assert.deepEqual(
      list.map((m: { name: string; role: string }) => `${m.role} ${m.name}`),
      ['ADMIN 나래', 'ADMIN 손수민', 'MEMBER 가람'],
    );
    // The new member sees the club on the studio home.
    assert.equal((await call('GET', '/studio/me', garam)).json().clubs[0].role, 'MEMBER');
  });
});

test('only admins add, change and remove members, and the role is read on every request', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const member = await staff('가람');
    const other = await staff('나래');
    const outsider = await staff('바깥');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, member);
    await addMember(club.clubId, owner, other);

    for (const who of [member, outsider]) {
      expectProblem(await call('POST', membersUrl(club.clubId), who, { email: outsider.email }), 403, 'FORBIDDEN');
      expectProblem(await call('PATCH', memberUrl(club.clubId, other.accountId), who, { role: 'ADMIN' }), 403, 'FORBIDDEN');
      expectProblem(await call('DELETE', memberUrl(club.clubId, other.accountId), who), 403, 'FORBIDDEN');
    }

    // Made an admin, the same session may now manage members; demoted again, it may not.
    assert.equal((await call('PATCH', memberUrl(club.clubId, member.accountId), owner, { role: 'ADMIN' })).statusCode, 200);
    assert.equal((await call('POST', membersUrl(club.clubId), member, { email: outsider.email })).statusCode, 201);
    assert.equal((await call('PATCH', memberUrl(club.clubId, member.accountId), owner, { role: 'MEMBER' })).statusCode, 200);
    expectProblem(await call('DELETE', memberUrl(club.clubId, outsider.accountId), member), 403, 'FORBIDDEN');

    // Removed, it loses even the member routes.
    assert.equal((await call('DELETE', memberUrl(club.clubId, member.accountId), owner)).statusCode, 204);
    expectProblem(await call('GET', clubUrl(club.clubId), member), 403, 'FORBIDDEN');
  });
});

test('R2: the last admin cannot be demoted or removed; with a second admin it can', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const next = await staff('가람');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, next);

    expectProblem(await call('PATCH', memberUrl(club.clubId, owner.accountId), owner, { role: 'MEMBER' }), 409, 'LAST_ADMIN');
    expectProblem(await call('DELETE', memberUrl(club.clubId, owner.accountId), owner), 409, 'LAST_ADMIN');
    assert.deepEqual(await admins(club.clubId), [owner.accountId]);

    // Unknown members are 404; asking for the role a member already has changes nothing.
    expectProblem(await call('PATCH', memberUrl(club.clubId, uuidv7()), owner, { role: 'ADMIN' }), 404, 'NOT_FOUND');
    expectProblem(await call('DELETE', memberUrl(club.clubId, uuidv7()), owner), 404, 'NOT_FOUND');
    const same = await call('PATCH', memberUrl(club.clubId, owner.accountId), owner, { role: 'ADMIN' });
    assert.equal(same.statusCode, 200, same.body);
    assert.equal(same.json().role, 'ADMIN');

    // Hand over to the next term: make the next admin, then step down.
    const promoted = await call('PATCH', memberUrl(club.clubId, next.accountId), owner, { role: 'ADMIN' });
    assert.equal(promoted.statusCode, 200, promoted.body);
    assert.equal(promoted.json().role, 'ADMIN');
    const stepped = await call('PATCH', memberUrl(club.clubId, owner.accountId), owner, { role: 'MEMBER' });
    assert.equal(stepped.statusCode, 200, stepped.body);
    assert.equal(stepped.json().role, 'MEMBER');
    assert.deepEqual(await admins(club.clubId), [next.accountId]);
    expectProblem(await call('PATCH', memberUrl(club.clubId, next.accountId), owner, { role: 'MEMBER' }), 403, 'FORBIDDEN');

    // An admin may leave while another admin stays.
    assert.equal((await call('PATCH', memberUrl(club.clubId, owner.accountId), next, { role: 'ADMIN' })).statusCode, 200);
    assert.equal((await call('DELETE', memberUrl(club.clubId, owner.accountId), owner)).statusCode, 204);
    assert.deepEqual(await admins(club.clubId), [next.accountId]);
  });
});

test('R4: removing a member takes back its roles in this club\'s shows only and keeps the account', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const member = await staff('가람');
    const club = await createClub(owner, '랩인');
    const otherClub = await createClub(member, '밴드부');
    await addMember(club.clubId, owner, member);

    const spring = await show(club.clubId);
    const winter = await show(club.clubId);
    const elsewhere = await show(otherClub.clubId);
    await grant(spring, club.clubId, member, 'STAGE_MANAGER', 'DOOR_STAFF');
    await grant(winter, club.clubId, owner, 'LEAD');
    await grant(winter, club.clubId, member, 'LEAD');
    await grant(elsewhere, otherClub.clubId, member, 'LEAD');

    const removed = await call('DELETE', memberUrl(club.clubId, member.accountId), owner);
    assert.equal(removed.statusCode, 204, removed.body);
    assert.equal(removed.body, '');

    assert.deepEqual(await rolesOf(member), [`${elsewhere}:LEAD`]);
    assert.deepEqual(await rolesOf(owner), [`${winter}:LEAD`]);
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

test('R3: the last lead of a show is not removed; LAST_LEAD names those shows and nothing changes', async () => {
  await rolledBack(async () => {
    const owner = await staff('손수민');
    const member = await staff('가람');
    const club = await createClub(owner);
    await addMember(club.clubId, owner, member);
    const [first, second, shared] = [await show(club.clubId), await show(club.clubId), await show(club.clubId)];
    await grant(first, club.clubId, member, 'LEAD', 'DOOR_STAFF');
    await grant(second, club.clubId, member, 'LEAD');
    await grant(shared, club.clubId, member, 'LEAD');
    await grant(shared, club.clubId, owner, 'LEAD');
    const before = await rolesOf(member);

    const refused = await call('DELETE', memberUrl(club.clubId, member.accountId), owner);
    const problem = expectProblem(refused, 409, 'LAST_LEAD');
    assert.deepEqual(problem.showIds, [first, second].sort());
    assert.deepEqual(await rolesOf(member), before);
    assert.equal((await call('GET', clubUrl(club.clubId), member)).statusCode, 200);

    // Once each of those shows has another lead (UC-05), the member can go.
    await grant(first, club.clubId, owner, 'LEAD');
    const still = expectProblem(await call('DELETE', memberUrl(club.clubId, member.accountId), owner), 409, 'LAST_LEAD');
    assert.deepEqual(still.showIds, [second]);
    await grant(second, club.clubId, owner, 'LEAD');
    assert.equal((await call('DELETE', memberUrl(club.clubId, member.accountId), owner)).statusCode, 204);
    assert.deepEqual(await rolesOf(member), []);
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
    await db().delete(showStaff).where(inArray(showStaff.clubId, clubIds));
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

// R2 and R3 from the consistency queries in docs/architecture/erd.md, for the clubs this file made.
async function clubsWithoutAdmin(clubIds: string[]) {
  const result = await db().execute<{ id: string }>(sql`
    SELECT c.id
    FROM clubs AS c
    WHERE c.id IN ${clubIds}
      AND NOT EXISTS (SELECT 1 FROM club_members AS m WHERE m.club_id = c.id AND m.role = 'ADMIN')`);
  return result.rows;
}

test('scenario "두 관리자가 동시에 서로를 해제한다": one demotion wins, the other is refused, one admin stays', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const a = await committedStaff('가람');
    const b = await committedStaff('나래');
    const club = await committedClub(a);
    await addMember(club.clubId, a, b, 'ADMIN');
    const responses = await Promise.all([
      call('PATCH', memberUrl(club.clubId, b.accountId), a, { role: 'MEMBER' }),
      call('PATCH', memberUrl(club.clubId, a.accountId), b, { role: 'MEMBER' }),
    ]);
    assert.deepEqual(statuses(responses), [200, 403], `round ${round}`);
    const winner = responses[0].statusCode === 200 ? a : b;
    assert.deepEqual(await admins(club.clubId), [winner.accountId]);
  }
  assert.deepEqual(await clubsWithoutAdmin(made.clubs), []);
});

test('two admins removing each other at once: one removal wins, one admin stays', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const a = await committedStaff('가람');
    const b = await committedStaff('나래');
    const club = await committedClub(a);
    await addMember(club.clubId, a, b, 'ADMIN');
    const responses = await Promise.all([
      call('DELETE', memberUrl(club.clubId, b.accountId), a),
      call('DELETE', memberUrl(club.clubId, a.accountId), b),
    ]);
    assert.deepEqual(statuses(responses), [204, 403], `round ${round}`);
    assert.equal((await admins(club.clubId)).length, 1);
  }
  assert.deepEqual(await clubsWithoutAdmin(made.clubs), []);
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
  assert.fail(`fewer than ${count} requests waited on the club lock or admin rows`);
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

// One member change taken the way ClubMembershipService takes it: club lock, then admin rows.
function holdChange(clubId: string, change: (memberships: MembershipRepository) => Promise<void>) {
  return hold(async (memberships) => {
    await memberships.lockClubMembers(clubId);
    await memberships.lockAdmins(clubId);
    await change(memberships);
  });
}

test('R2: a demotion waits behind another change, then sees it committed and is refused', async (t) => {
  t.after(removeCommitted);
  const a = await committedStaff('가람');
  const b = await committedStaff('나래');
  const club = await committedClub(a);
  await addMember(club.clubId, a, b, 'ADMIN');

  // A demotes B and has not committed yet.
  const commit = await holdChange(club.clubId, async (memberships) => {
    await memberships.lockMember(club.clubId, b.accountId, 'no key update');
    await memberships.updateRole(club.clubId, b.accountId, 'MEMBER');
  });
  const second = call('PATCH', memberUrl(club.clubId, a.accountId), b, { role: 'MEMBER' });
  await someoneWaitsOnLock();
  await commit();
  // B was an admin when its request started, but lost the role before its turn came.
  expectProblem(await second, 403, 'FORBIDDEN');
  assert.deepEqual(await admins(club.clubId), [a.accountId]);
});

test('R2: a change waiting behind a promotion counts the promoted admin', async (t) => {
  t.after(removeCommitted);
  const a = await committedStaff('가람');
  const b = await committedStaff('나래');
  const club = await committedClub(a);
  await addMember(club.clubId, a, b);

  // A promotes B and, before that commits, steps down. Locking the admin rows alone would read the
  // admin set as it was when the waiting query began, without B, and refuse with LAST_ADMIN.
  const commit = await holdChange(club.clubId, async (memberships) => {
    await memberships.lockMember(club.clubId, b.accountId, 'no key update');
    await memberships.updateRole(club.clubId, b.accountId, 'ADMIN');
  });
  const stepDown = call('PATCH', memberUrl(club.clubId, a.accountId), a, { role: 'MEMBER' });
  // The newly promoted B may act at once, too.
  const added = await committedStaff('다온');
  const add = call('POST', membersUrl(club.clubId), b, { email: added.email });
  await someoneWaitsOnLock();
  await commit();
  const [stepped, addedResponse] = await Promise.all([stepDown, add]);
  assert.equal(stepped.statusCode, 200, stepped.body);
  assert.equal(addedResponse.statusCode, 201, addedResponse.body);
  assert.deepEqual(await admins(club.clubId), [b.accountId]);
});

// The deadlock from the PR #72 review. A's demotion of B reads the admin set before B's promotion
// commits, so it locks only A; B's own request reads both and locks B, then A. Taking the admin rows
// without the club lock, the first then waits on B and the second on A, and PostgreSQL aborts one
// as 40P01, a 500. With the club lock the second waits its turn instead.
test('two changes that read different admin sets wait in turn instead of deadlocking', async (t) => {
  t.after(removeCommitted);
  const b = await committedStaff('나래');
  await sleep(5);
  const a = await committedStaff('가람');
  assert.ok(b.accountId < a.accountId, 'UUID v7 ids sort by creation time');
  const club = await committedClub(a);
  await addMember(club.clubId, a, b);

  // Something holds A's row, so A's demotion of B waits after reading the admin set: A only.
  const releaseA = await hold(async () => {
    await db().execute(sql`
      SELECT 1 FROM club_members
      WHERE club_id = ${club.clubId} AND account_id = ${a.accountId} FOR NO KEY UPDATE`);
  });
  const demoteB = call('PATCH', memberUrl(club.clubId, b.accountId), a, { role: 'MEMBER' });
  await someoneWaitsOnLock(1);
  // B's promotion commits meanwhile, and B at once demotes A.
  await db().update(clubMembers).set({ role: 'ADMIN' })
    .where(and(eq(clubMembers.clubId, club.clubId), eq(clubMembers.accountId, b.accountId)));
  const demoteA = call('PATCH', memberUrl(club.clubId, a.accountId), b, { role: 'MEMBER' });
  await someoneWaitsOnLock(2);
  await releaseA();

  const responses = await Promise.all([demoteB, demoteA]);
  assert.deepEqual(statuses(responses), [200, 403], responses.map((r) => r.body).join(' '));
  assert.deepEqual(await admins(club.clubId), [a.accountId]);
});

test('mixed member changes at once never deadlock and leave an admin', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 6; round++) {
    // UUID v7 ids made in this order sort b < c < a, so the newly promoted admins sort before a.
    const b = await committedStaff('나래');
    const c = await committedStaff('다온');
    const a = await committedStaff('가람');
    const newcomer = await committedStaff('라온');
    const club = await committedClub(a);
    await addMember(club.clubId, a, b);
    await addMember(club.clubId, a, c);
    const responses = await Promise.all([
      call('PATCH', memberUrl(club.clubId, b.accountId), a, { role: 'ADMIN' }),
      call('PATCH', memberUrl(club.clubId, c.accountId), a, { role: 'ADMIN' }),
      call('PATCH', memberUrl(club.clubId, a.accountId), b, { role: 'MEMBER' }),
      call('POST', membersUrl(club.clubId), c, { email: newcomer.email }),
      call('DELETE', memberUrl(club.clubId, b.accountId), c),
    ]);
    for (const response of responses) {
      assert.ok([200, 201, 204, 403, 404, 409].includes(response.statusCode), `round ${round}: ${response.body}`);
    }
    assert.ok((await admins(club.clubId)).length >= 1, `round ${round}`);
  }
  assert.deepEqual(await clubsWithoutAdmin(made.clubs), []);
});

test('R6: two clubs asking for one slug at once make one club', async (t) => {
  t.after(removeCommitted);
  const a = await committedStaff('가람');
  const b = await committedStaff('나래');
  const slug = `uc02-race-${hex()}`;
  const responses = await Promise.all([
    call('POST', '/studio/clubs', a, { slug, name: '랩인' }),
    call('POST', '/studio/clubs', b, { slug, name: '랩인' }),
  ]);
  assert.deepEqual(statuses(responses), [201, 409]);
  assert.equal((await db().select().from(clubs).where(eq(clubs.slug, slug))).length, 1);
});
