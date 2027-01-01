// UC-29 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db). Clubs are made
// by approving an application (UC-30); here they and their members are inserted directly.
// Most tests run inside one run() that ends by throwing, so nothing is left behind. Races need
// committed rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { JoinLinkRepository } from '../../src/auth/join-link.repository.js';
import { MembershipRepository } from '../../src/auth/membership.repository.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, clubJoinLinks, clubMembers, clubs } from '../../src/database/schema.js';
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
  const email = `uc29-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row.id, email, name, token };
}

type Method = 'GET' | 'POST' | 'DELETE';
function call(method: Method, url: string, who: Staff | undefined, payload?: object) {
  return app.inject({ method, url, payload, headers: who ? { authorization: `Bearer ${who.token}` } : {} });
}

const linkUrl = (clubId: string) => `/studio/clubs/${clubId}/join-link`;
const lookup = (who: Staff | undefined, token: string) => call('POST', '/studio/join-links/lookup', who, { token });
const join = (who: Staff | undefined, token: string) => call('POST', '/studio/join-links/join', who, { token });

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
}

// A club with a president, an officer and a member, as UC-30 and UC-02 leave it.
async function term(prefix = 'uc29') {
  const president = await staff('손수민');
  const officer = await staff('가람');
  const member = await staff('나래');
  const [club] = await db()
    .insert(clubs)
    .values({ genre: 'HIP_HOP', slug: `${prefix}-${hex()}`, name: '랩인' })
    .returning({ clubId: clubs.id, slug: clubs.slug, name: clubs.name });
  await db().insert(clubMembers).values([
    { clubId: club.clubId, accountId: president.accountId, role: 'PRESIDENT' },
    { clubId: club.clubId, accountId: officer.accountId, role: 'OFFICER' },
    { clubId: club.clubId, accountId: member.accountId, role: 'MEMBER' },
  ]);
  return { club, president, officer, member };
}

async function makeLink(clubId: string, officer: Staff) {
  const response = await call('POST', linkUrl(clubId), officer);
  assert.equal(response.statusCode, 201, response.body);
  return response.json() as { joinLinkId: string; token: string; createdAt: string; createdBy: { accountId: string; name: string } };
}

async function roleIn(clubId: string, who: Staff) {
  const [row] = await db()
    .select({ role: clubMembers.role })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.accountId, who.accountId)));
  return row?.role;
}

async function liveLinks(clubId: string) {
  return db()
    .select({ id: clubJoinLinks.id })
    .from(clubJoinLinks)
    .where(and(eq(clubJoinLinks.clubId, clubId), isNull(clubJoinLinks.disabledAt)));
}

test('UC-29: an officer makes a join link, an account joins as a member, and the token is shown only once', async () => {
  await rolledBack(async () => {
    const { club, president, officer, member } = await term();
    const newcomer = await staff('다온');
    expectProblem(await call('GET', linkUrl(club.clubId), officer), 404, 'NOT_FOUND');

    const made = await makeLink(club.clubId, officer);
    assert.match(made.token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(made.createdBy, { accountId: officer.accountId, name: '가람' });
    // Only the hash is stored.
    const [row] = await db().select().from(clubJoinLinks).where(eq(clubJoinLinks.id, made.joinLinkId));
    assert.equal(row.tokenHash, tokenHash(made.token));
    assert.ok(!JSON.stringify(row).includes(made.token));

    const live = await call('GET', linkUrl(club.clubId), president);
    assert.equal(live.statusCode, 200, live.body);
    assert.deepEqual(live.json(), { joinLinkId: made.joinLinkId, createdAt: made.createdAt, createdBy: made.createdBy });

    // Step 2: the newcomer sees the club, then joins as a member.
    const preview = await lookup(newcomer, made.token);
    assert.equal(preview.statusCode, 200, preview.body);
    assert.deepEqual(preview.json(), {
      club: { clubId: club.clubId, slug: club.slug, name: '랩인', genre: 'HIP_HOP', description: null, homepageUrl: null, instagramUrl: null, createdAt: (preview.json() as { club: { createdAt: string } }).club.createdAt },
      role: null,
    });
    const joined = await join(newcomer, made.token);
    assert.equal(joined.statusCode, 201, joined.body);
    assert.equal((joined.json() as { role: string }).role, 'MEMBER');
    assert.equal(await roleIn(club.clubId, newcomer), 'MEMBER');
    assert.equal((await call('GET', `/studio/clubs/${club.clubId}`, newcomer)).statusCode, 200);

    // UC-29 예외 흐름: a member keeps its role and is sent to the club.
    for (const [who, role] of [[newcomer, 'MEMBER'], [member, 'MEMBER'], [officer, 'OFFICER'], [president, 'PRESIDENT']] as const) {
      const again = await join(who, made.token);
      assert.equal(again.statusCode, 200, again.body);
      assert.equal((again.json() as { role: string }).role, role);
      assert.equal(((await lookup(who, made.token)).json() as { role: string }).role, role);
      assert.equal(await roleIn(club.clubId, who), role);
    }
  });
});

test('R40: a new link turns the old one off, and a link turned off lets no one in', async () => {
  await rolledBack(async () => {
    const { club, president, officer } = await term();
    const first = await makeLink(club.clubId, officer);
    const second = await makeLink(club.clubId, president);
    assert.notEqual(first.token, second.token);
    assert.deepEqual(await liveLinks(club.clubId), [{ id: second.joinLinkId }]);
    assert.equal(((await call('GET', linkUrl(club.clubId), officer)).json() as { joinLinkId: string }).joinLinkId, second.joinLinkId);

    const late = await staff('늦은 부원');
    for (const response of [await lookup(late, first.token), await join(late, first.token)]) {
      expectProblem(response, 410, 'JOIN_LINK_DISABLED');
      assert.ok(!response.body.includes(first.token));
    }
    assert.equal(await roleIn(club.clubId, late), undefined);

    // Turning it off: the link stays as a record with the time it went off.
    assert.equal((await call('DELETE', linkUrl(club.clubId), officer)).statusCode, 204);
    expectProblem(await call('GET', linkUrl(club.clubId), officer), 404, 'NOT_FOUND');
    expectProblem(await call('DELETE', linkUrl(club.clubId), officer), 404, 'NOT_FOUND');
    expectProblem(await join(late, second.token), 410, 'JOIN_LINK_DISABLED');
    const rows = await db().select().from(clubJoinLinks).where(eq(clubJoinLinks.clubId, club.clubId));
    assert.equal(rows.length, 2);
    assert.ok(rows.every((row) => row.disabledAt !== null));
  });
});

test('UC-29 예외 흐름: an expelled member joins again through the live link', async () => {
  await rolledBack(async () => {
    const { club, officer, member } = await term();
    const link = await makeLink(club.clubId, officer);
    assert.equal((await call('DELETE', `/studio/clubs/${club.clubId}/members/${member.accountId}`, officer)).statusCode, 204);
    assert.equal(await roleIn(club.clubId, member), undefined);
    const back = await join(member, link.token);
    assert.equal(back.statusCode, 201, back.body);
    assert.equal(await roleIn(club.clubId, member), 'MEMBER');
  });
});

test('only officers see, make and turn off the join link; joining needs a session and a real token', async () => {
  await rolledBack(async () => {
    const { club, officer, member } = await term();
    const outsider = await staff('다른 동아리');
    const link = await makeLink(club.clubId, officer);
    for (const who of [member, outsider]) {
      for (const method of ['GET', 'POST', 'DELETE'] as const) {
        expectProblem(await call(method, linkUrl(club.clubId), who), 403, 'FORBIDDEN');
      }
    }
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      expectProblem(await call(method, linkUrl(club.clubId), undefined), 401, 'UNAUTHENTICATED');
      expectProblem(await call(method, linkUrl(uuidv7()), officer), 404, 'NOT_FOUND');
    }
    // The refused requests changed nothing.
    assert.deepEqual(await liveLinks(club.clubId), [{ id: link.joinLinkId }]);

    expectProblem(await lookup(undefined, link.token), 401, 'UNAUTHENTICATED');
    expectProblem(await join(undefined, link.token), 401, 'UNAUTHENTICATED');
    const unknown = randomBytes(32).toString('base64url');
    expectProblem(await lookup(outsider, unknown), 404, 'NOT_FOUND');
    expectProblem(await join(outsider, unknown), 404, 'NOT_FOUND');
    for (const bad of [link.token.slice(1), `${link.token}=`, '']) {
      const response = await join(outsider, bad);
      expectProblem(response, 400, 'VALIDATION_FAILED');
      if (bad) assert.ok(!response.body.includes(bad));
    }
    assert.equal(await roleIn(club.clubId, outsider), undefined);
  });
});

// The races below commit, so they make their own rows and delete them afterwards.
const made = { accounts: [] as string[], clubs: [] as string[] };

async function committedTerm() {
  const result = await term('uc29-race');
  made.clubs.push(result.club.clubId);
  made.accounts.push(result.president.accountId, result.officer.accountId, result.member.accountId);
  return result;
}

async function committedStaff(name: string) {
  const who = await staff(name);
  made.accounts.push(who.accountId);
  return who;
}

// Registered with t.after in each race test, so it runs before the app closes.
async function removeCommitted() {
  const clubIds = made.clubs.splice(0);
  if (clubIds.length > 0) {
    await db().delete(clubJoinLinks).where(inArray(clubJoinLinks.clubId, clubIds));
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

test('R40: two officers making a link at once leave one live link, and the other token is off', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 6; round++) {
    const { club, president, officer } = await committedTerm();
    const responses = await Promise.all([call('POST', linkUrl(club.clubId), president), call('POST', linkUrl(club.clubId), officer)]);
    assert.deepEqual(statuses(responses), [201, 201], `round ${round}: ${responses.map((r) => r.body).join(' ')}`);
    const links = responses.map((response) => response.json() as { joinLinkId: string; token: string });
    const live = await liveLinks(club.clubId);
    assert.equal(live.length, 1, `round ${round}`);
    const off = links.find((link) => link.joinLinkId !== live[0].id)!;
    const newcomer = await committedStaff('다온');
    expectProblem(await join(newcomer, off.token), 410, 'JOIN_LINK_DISABLED');
  }
});

test('R40: joining while the link is turned off counts only if the join came first', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 6; round++) {
    const { club, officer } = await committedTerm();
    const link = await makeLink(club.clubId, officer);
    const newcomer = await committedStaff('다온');
    const [disabled, joined] = await Promise.all([call('DELETE', linkUrl(club.clubId), officer), join(newcomer, link.token)]);
    assert.equal(disabled.statusCode, 204, disabled.body);
    if (joined.statusCode === 201) assert.equal(await roleIn(club.clubId, newcomer), 'MEMBER', `round ${round}`);
    else {
      expectProblem(joined, 410, 'JOIN_LINK_DISABLED');
      assert.equal(await roleIn(club.clubId, newcomer), undefined, `round ${round}`);
    }
    assert.deepEqual(await liveLinks(club.clubId), []);
  }
});

// Waits until at least one backend of this database is blocked on a lock.
async function someoneWaitsOnLock() {
  for (let i = 0; i < 100; i++) {
    const result = await db().execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`);
    if (result.rows[0].waiting >= 1) return;
    await sleep(50);
  }
  assert.fail('no request waited on the club member lock');
}

// Turns the link off the way JoinLinkService does, the club's member lock first, and keeps the
// transaction open until the returned commit() is called.
async function holdTurningOff(clubId: string) {
  const memberships = app.get(MembershipRepository);
  const links = app.get(JoinLinkRepository);
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let holding!: () => void;
  const held = new Promise<void>((resolve) => (holding = resolve));
  const done = transactions.run(async () => {
    await memberships.lockClubMembers(clubId);
    assert.ok(await links.disableLive(clubId));
    holding();
    await released;
  });
  await held;
  return async () => {
    release();
    await done;
  };
}

test('R40: a join waiting behind turning the link off finds it off and adds no one', async (t) => {
  t.after(removeCommitted);
  const { club, officer } = await committedTerm();
  const link = await makeLink(club.clubId, officer);
  const newcomer = await committedStaff('다온');

  const commit = await holdTurningOff(club.clubId);
  // The link was on when this request read which club it opens.
  const joining = join(newcomer, link.token);
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await joining, 410, 'JOIN_LINK_DISABLED');
  assert.equal(await roleIn(club.clubId, newcomer), undefined);
});
