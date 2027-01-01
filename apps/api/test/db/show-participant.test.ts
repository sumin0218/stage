// UC-05 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the show lead,
// staff and artist roles, and who may use each show route. Most tests run inside one run() that ends
// by throwing, so nothing is left behind. Races need committed rows and separate transactions: those
// tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { parse } from 'yaml';
import { createApp } from '../../src/app.js';
import { ClubMembershipService } from '../../src/auth/club-membership.service.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, artists, clubMembers, clubs, cueSheets, showArtists, showParticipants, shows } from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';

requireDatabaseUrl();
const app = await createApp(undefined, { logger: false });
await app.init();
const fastify = app.getHttpAdapter().getInstance() as FastifyInstance;
await fastify.ready();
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
  const email = `uc05-${hex()}@example.com`;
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

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

// A club whose president is owner, with the other accounts as members, as an approved application
// leaves it (D13). UC-02 has its own tests.
async function club(owner: Staff, ...members: Staff[]) {
  const [row] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc05-${hex()}`, name: '랩인' }).returning({ clubId: clubs.id });
  const clubId = row.clubId;
  await db().insert(clubMembers).values({ clubId, accountId: owner.accountId, role: 'PRESIDENT' });
  for (const member of members) {
    const added = await call('POST', `/studio/clubs/${clubId}/members`, owner, { email: member.email });
    assert.equal(added.statusCode, 201, added.body);
  }
  return clubId;
}

async function promote(clubId: string, president: Staff, who: Staff) {
  const response = await call('PATCH', `/studio/clubs/${clubId}/members/${who.accountId}`, president, { role: 'OFFICER' });
  assert.equal(response.statusCode, 200, response.body);
}

// UC-04 through the route, so the show has its cue sheet and its lead.
async function createShow(clubId: string, president: Staff, lead?: Staff) {
  const response = await call('POST', `/studio/clubs/${clubId}/shows`, president, {
    slug: `show-${hex()}`,
    name: '정기공연',
    ticketingMode: 'NONE',
    ...(lead ? { leadAccountId: lead.accountId } : {}),
  });
  assert.equal(response.statusCode, 201, response.body);
  return (response.json() as { showId: string }).showId;
}

const participantsUrl = (showId: string) => `/studio/shows/${showId}/participants`;
const leadUrl = (showId: string) => `/studio/shows/${showId}/lead`;
const roleUrl = (showId: string, who: Staff, role: string) =>
  `/studio/shows/${showId}/participants/${who.accountId}/roles/${role}`;

async function rolesIn(showId: string) {
  const rows = await db()
    .select({ accountId: showParticipants.accountId, role: showParticipants.role })
    .from(showParticipants)
    .where(eq(showParticipants.showId, showId));
  return rows.map((row) => `${row.accountId}:${row.role}`).sort();
}

const unknownShow = '01890000-0000-7000-8000-000000000000';

test('UC-05: officers list the participants, the lead first and then by real name, with roles in order', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const officer = await staff('임원');
    const lead = await staff('하늘');
    const staffer = await staff('가람');
    const artist = await staff('나래');
    const member = await staff('부원');
    const clubId = await club(president, officer, lead, staffer, artist, member);
    await promote(clubId, president, officer);
    const showId = await createShow(clubId, president, lead);

    for (const [who, role] of [[staffer, 'STAFF'], [artist, 'ARTIST'], [lead, 'ARTIST'], [staffer, 'ARTIST']] as const) {
      const granted = await call('PUT', roleUrl(showId, who, role), officer);
      assert.equal(granted.statusCode, 204, granted.body);
      assert.equal(granted.body, '');
    }
    const listed = await call('GET', participantsUrl(showId), officer);
    assert.equal(listed.statusCode, 200, listed.body);
    // R55: the president and the officer are staff with no stored row; clubRole tells them apart.
    assert.deepEqual(listed.json(), [
      { accountId: lead.accountId, email: lead.email, name: '하늘', clubRole: 'MEMBER', roles: ['LEAD', 'ARTIST'] },
      { accountId: staffer.accountId, email: staffer.email, name: '가람', clubRole: 'MEMBER', roles: ['STAFF', 'ARTIST'] },
      { accountId: artist.accountId, email: artist.email, name: '나래', clubRole: 'MEMBER', roles: ['ARTIST'] },
      { accountId: president.accountId, email: president.email, name: '손수민', clubRole: 'PRESIDENT', roles: ['STAFF'] },
      { accountId: officer.accountId, email: officer.email, name: '임원', clubRole: 'OFFICER', roles: ['STAFF'] },
    ]);
    // The president is an officer too.
    assert.equal((await call('GET', participantsUrl(showId), president)).statusCode, 200);

    // A participant, even the lead, and a member with no role do not see the list.
    for (const who of [lead, staffer, member]) expectProblem(await call('GET', participantsUrl(showId), who), 403, 'FORBIDDEN');
    expectProblem(await call('GET', participantsUrl(unknownShow), officer), 404, 'NOT_FOUND');
    expectProblem(await call('GET', participantsUrl('not-a-uuid'), officer), 400, 'VALIDATION_FAILED');
  });
});

test('D10: officers give and take back staff and artist roles; the next request reads them again', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const officer = await staff('임원');
    const lead = await staff('하늘');
    const member = await staff('가람');
    const clubId = await club(president, officer, lead, member);
    await promote(clubId, president, officer);
    const showId = await createShow(clubId, president, lead);

    expectProblem(await call('GET', `/studio/shows/${showId}`, member), 403, 'FORBIDDEN');
    assert.equal((await call('PUT', roleUrl(showId, member, 'STAFF'), officer)).statusCode, 204);
    // Giving a role held already changes nothing.
    assert.equal((await call('PUT', roleUrl(showId, member, 'STAFF'), officer)).statusCode, 204);
    assert.equal((await call('PUT', roleUrl(showId, member, 'ARTIST'), officer)).statusCode, 204);
    assert.deepEqual(await rolesIn(showId), [`${lead.accountId}:LEAD`, `${member.accountId}:ARTIST`, `${member.accountId}:STAFF`].sort());
    assert.equal((await call('GET', `/studio/shows/${showId}`, member)).statusCode, 200);

    // Taking back one role leaves the other; taking back both closes the show to the member.
    assert.equal((await call('DELETE', roleUrl(showId, member, 'STAFF'), officer)).statusCode, 204);
    assert.equal((await call('GET', `/studio/shows/${showId}`, member)).statusCode, 200);
    assert.equal((await call('DELETE', roleUrl(showId, member, 'ARTIST'), officer)).statusCode, 204);
    expectProblem(await call('GET', `/studio/shows/${showId}`, member), 403, 'FORBIDDEN');
    // Taking back a role nobody holds changes nothing.
    assert.equal((await call('DELETE', roleUrl(showId, member, 'ARTIST'), officer)).statusCode, 204);
    assert.deepEqual(await rolesIn(showId), [`${lead.accountId}:LEAD`]);
  });
});

test('R55: officers are staff of every show without a stored row; their staff role is not taken back', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const officer = await staff('임원');
    const lead = await staff('하늘');
    const member = await staff('가람');
    const clubId = await club(president, officer, lead, member);
    await promote(clubId, president, officer);
    const showId = await createShow(clubId, president, lead);
    const staffOf = async () =>
      ((await call('GET', participantsUrl(showId), president)).json() as { accountId: string; roles: string[] }[])
        .filter(({ roles }) => roles.includes('STAFF'))
        .map(({ accountId }) => accountId)
        .sort();

    // Giving the staff role to an officer stores nothing; taking it back is refused.
    assert.equal((await call('PUT', roleUrl(showId, officer, 'STAFF'), president)).statusCode, 204);
    assert.equal((await call('PUT', roleUrl(showId, president, 'STAFF'), officer)).statusCode, 204);
    assert.deepEqual(await rolesIn(showId), [`${lead.accountId}:LEAD`]);
    expectProblem(await call('DELETE', roleUrl(showId, officer, 'STAFF'), president), 409, 'OFFICER_IS_STAFF');
    expectProblem(await call('DELETE', roleUrl(showId, president, 'STAFF'), officer), 409, 'OFFICER_IS_STAFF');
    assert.deepEqual(await staffOf(), [president.accountId, officer.accountId].sort());

    // The officer's home lists the show with the staff role.
    const home = (await call('GET', '/studio/me', officer)).json() as { shows: { showId: string; roles: string[] }[] };
    assert.deepEqual(home.shows.find((show) => show.showId === showId)?.roles, ['STAFF']);

    // A member added as staff and then named an officer keeps the stored row, which cannot go while it
    // is an officer. Taken back to a member, it stays staff of this show only (ADR 0013).
    assert.equal((await call('PUT', roleUrl(showId, member, 'STAFF'), officer)).statusCode, 204);
    await promote(clubId, president, member);
    expectProblem(await call('DELETE', roleUrl(showId, member, 'STAFF'), officer), 409, 'OFFICER_IS_STAFF');
    const demoted = await call('PATCH', `/studio/clubs/${clubId}/members/${member.accountId}`, president, { role: 'MEMBER' });
    assert.equal(demoted.statusCode, 200, demoted.body);
    assert.deepEqual(await staffOf(), [president.accountId, officer.accountId, member.accountId].sort());
    const otherShow = await createShow(clubId, president);
    expectProblem(await call('GET', `/studio/shows/${otherShow}`, member), 403, 'FORBIDDEN');
    assert.equal((await call('DELETE', roleUrl(showId, member, 'STAFF'), officer)).statusCode, 204);

    // An officer taken back with no stored row leaves the list and the show on its next request.
    const back = await call('PATCH', `/studio/clubs/${clubId}/members/${officer.accountId}`, president, { role: 'MEMBER' });
    assert.equal(back.statusCode, 200, back.body);
    assert.deepEqual(await staffOf(), [president.accountId]);
    expectProblem(await call('GET', `/studio/shows/${showId}`, officer), 403, 'FORBIDDEN');
    assert.deepEqual(await rolesIn(showId), [`${lead.accountId}:LEAD`]);
  });
});

test('R3, R4: the lead is not given or taken back as a role, and a role goes to members of the club only', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const officer = await staff('임원');
    const lead = await staff('하늘');
    const member = await staff('가람');
    const outsider = await staff('바깥');
    const clubId = await club(president, officer, lead, member);
    await club(outsider);
    await promote(clubId, president, officer);
    const showId = await createShow(clubId, president, lead);

    for (const method of ['PUT', 'DELETE'] as const) {
      expectProblem(await call(method, roleUrl(showId, member, 'LEAD'), officer), 400, 'VALIDATION_FAILED');
      expectProblem(await call(method, roleUrl(showId, lead, 'LEAD'), president), 400, 'VALIDATION_FAILED');
      expectProblem(await call(method, roleUrl(showId, member, 'STAGE_MANAGER'), officer), 400, 'VALIDATION_FAILED');
    }
    expectProblem(await call('PUT', roleUrl(showId, outsider, 'STAFF'), officer), 422, 'NOT_CLUB_MEMBER');
    // Members, even the lead, and officers of other clubs do not give roles.
    for (const who of [lead, member, outsider]) {
      expectProblem(await call('PUT', roleUrl(showId, member, 'STAFF'), who), 403, 'FORBIDDEN');
      expectProblem(await call('DELETE', roleUrl(showId, member, 'STAFF'), who), 403, 'FORBIDDEN');
    }
    expectProblem(await call('PUT', roleUrl(unknownShow, member, 'STAFF'), officer), 404, 'NOT_FOUND');
    assert.deepEqual(await rolesIn(showId), [`${lead.accountId}:LEAD`]);
  });
});

test('R38: only the president changes the lead; the old lead keeps its staff and artist roles', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const officer = await staff('임원');
    const first = await staff('하늘');
    const next = await staff('가람');
    const outsider = await staff('바깥');
    const clubId = await club(president, officer, first, next);
    await club(outsider);
    await promote(clubId, president, officer);
    const showId = await createShow(clubId, president, first);
    assert.equal((await call('PUT', roleUrl(showId, first, 'ARTIST'), officer)).statusCode, 204);
    assert.equal((await call('PATCH', `/studio/shows/${showId}`, first, { name: '하늘의 공연' })).statusCode, 200);

    for (const who of [officer, first, next, outsider]) {
      expectProblem(await call('PUT', leadUrl(showId), who, { accountId: next.accountId }), 403, 'FORBIDDEN');
    }
    expectProblem(await call('PUT', leadUrl(showId), president, { accountId: outsider.accountId }), 422, 'NOT_CLUB_MEMBER');
    expectProblem(await call('PUT', leadUrl(showId), president, { accountId: 'nobody' }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PUT', leadUrl(unknownShow), president, { accountId: next.accountId }), 404, 'NOT_FOUND');

    const changed = await call('PUT', leadUrl(showId), president, { accountId: next.accountId });
    assert.equal(changed.statusCode, 200, changed.body);
    assert.deepEqual(
      (changed.json() as { accountId: string; roles: string[] }[]).map(({ accountId, roles }) => [accountId, roles]),
      [
        [next.accountId, ['LEAD']],
        [president.accountId, ['STAFF']],
        [officer.accountId, ['STAFF']],
        [first.accountId, ['ARTIST']],
      ],
    );
    // The old lead lost the lead's routes on its next request and still sees the show as an artist.
    expectProblem(await call('PATCH', `/studio/shows/${showId}`, first, { name: '바뀐 뒤' }), 403, 'FORBIDDEN');
    assert.equal((await call('GET', `/studio/shows/${showId}`, first)).statusCode, 200);
    assert.equal((await call('PATCH', `/studio/shows/${showId}`, next, { name: '가람의 공연' })).statusCode, 200);

    // Naming the lead again changes nothing; the president may name itself.
    assert.equal((await call('PUT', leadUrl(showId), president, { accountId: next.accountId })).statusCode, 200);
    assert.equal((await call('PUT', leadUrl(showId), president, { accountId: president.accountId })).statusCode, 200);
    assert.deepEqual(await rolesIn(showId), [`${president.accountId}:LEAD`, `${first.accountId}:ARTIST`].sort());
  });
});

// Q7: an account with no role in a show, a participant of another show, and an officer of another
// club get FORBIDDEN from every show route that exists. The routes come from openapi.yaml, so a show
// route added later is checked here too; one that takes a body needs an entry in bodies, or in images
// when the body is an image file.
type SpecOperation = { operationId: string; 'x-stage-roles'?: string[]; requestBody?: unknown };
const spec = parse(readFileSync(new URL('../../../../docs/architecture/openapi.yaml', import.meta.url), 'utf8')) as {
  paths: Record<string, Record<string, SpecOperation>>;
};
const methods = ['get', 'put', 'post', 'patch', 'delete'] as const;
const showRoutes = Object.entries(spec.paths)
  .filter(([path]) => path.startsWith('/studio/shows/{showId}'))
  .flatMap(([path, item]) =>
    methods.flatMap((method) => (item[method] ? [{ path, method: method.toUpperCase() as Method, op: item[method] }] : [])),
  )
  .filter(({ path, method }) => fastify.hasRoute({ method, url: path.replace(/\{(\w+)\}/g, ':$1') }));

test('Q7: show routes refuse accounts without a role in this show, other shows\' participants and other clubs\' officers', async () => {
  const names = showRoutes.map(({ op }) => op.operationId);
  // The routes built so far; the list grows with each show route.
  for (const id of [
    'getShow',
    'updateShow',
    'previewShowPage',
    'publishShow',
    'listShowParticipants',
    'changeShowLead',
    'grantShowRole',
    'removeShowRole',
    'getCueSheet',
    'saveCueSheet',
    'putShowPoster',
    'deleteShowPoster',
    'addShowPhoto',
    'deleteShowPhoto',
    'listShowArtists',
    'assignShowArtist',
    'removeShowArtist',
    'getInventory',
    'saveInventory',
  ]) {
    assert.ok(names.includes(id), `${id} is served`);
  }
  await rolledBack(async () => {
    const president = await staff('손수민');
    const member = await staff('부원');
    const elsewhere = await staff('다른 공연');
    const otherPresident = await staff('다른 동아리 대표');
    const otherOfficer = await staff('다른 동아리 임원');
    const clubId = await club(president, member, elsewhere);
    const otherClubId = await club(otherPresident, otherOfficer);
    await promote(otherClubId, otherPresident, otherOfficer);
    const showId = await createShow(clubId, president);
    // elsewhere holds every role, in another show of the same club.
    const otherShowId = await createShow(clubId, president, elsewhere);
    for (const role of ['STAFF', 'ARTIST']) assert.equal((await call('PUT', roleUrl(otherShowId, elsewhere, role), president)).statusCode, 204);
    // ...and is in the other show's lineup by its linked profile, which gives the artist role there only.
    const [profile] = await db()
      .insert(artists)
      .values({ clubId, accountId: elsewhere.accountId, slug: `elsewhere-${randomBytes(3).toString('hex')}`, name: '다른 공연 아티스트' })
      .returning({ id: artists.id });
    await db().insert(showArtists).values({ showId: otherShowId, clubId, artistId: profile!.id });

    const bodies: Record<string, object> = {
      updateShow: { name: '바꾼 이름' },
      changeShowLead: { accountId: member.accountId },
      saveCueSheet: { cueSheetVersion: 0, segments: [] },
      saveInventory: {
        capacity: 0,
        bookingOpensAt: null,
        allocations: ['GENERAL', 'PERFORMER_INVITE', 'GUEST_INVITE', 'WALK_IN'].map((ticketType) => ({ ticketType, allocation: 0 })),
        inviteQuotas: [],
      },
    };
    const poster = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#c0392b' } }).jpeg().toBuffer();
    const images: Record<string, Buffer> = { putShowPoster: poster, addShowPhoto: poster };
    const send = (method: Method, url: string, who: Staff, operationId: string) => {
      const image = images[operationId];
      if (!image) return call(method, url, who, bodies[operationId]);
      return app.inject({
        method,
        url,
        payload: image,
        headers: { authorization: `Bearer ${who.token}`, 'content-type': 'image/jpeg' },
      });
    };
    const params: Record<string, string> = { showId, accountId: member.accountId, role: 'STAFF' };
    for (const { path, method, op } of showRoutes) {
      const roles = op['x-stage-roles'] ?? [];
      assert.ok(!roles.includes('ACCOUNT') && !roles.includes('CLUB_MEMBER'), `${op.operationId} is a show route`);
      assert.ok(!op.requestBody || bodies[op.operationId] || images[op.operationId], `add a body for ${op.operationId} to this test`);
      const url = path.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? randomUuid());
      for (const who of [member, elsewhere, otherPresident, otherOfficer]) {
        expectProblem(await send(method, url, who, op.operationId), 403, 'FORBIDDEN');
      }
    }
    assert.deepEqual(await rolesIn(showId), [`${president.accountId}:LEAD`]);
  });
});

function randomUuid() {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hexed = bytes.toString('hex');
  return `${hexed.slice(0, 8)}-${hexed.slice(8, 12)}-${hexed.slice(12, 16)}-${hexed.slice(16, 20)}-${hexed.slice(20)}`;
}

// The races below commit, so they make their own rows and delete them afterwards.
const made = { accounts: [] as string[], clubs: [] as string[] };

async function committedStaff(name: string) {
  const who = await staff(name);
  made.accounts.push(who.accountId);
  return who;
}

async function committedClub(owner: Staff, ...members: Staff[]) {
  const clubId = await club(owner, ...members);
  made.clubs.push(clubId);
  return clubId;
}

// Registered with t.after in each race test, so it runs before the app closes.
async function removeCommitted() {
  const clubIds = made.clubs.splice(0);
  if (clubIds.length > 0) {
    const showIds = (await db().select({ id: shows.id }).from(shows).where(inArray(shows.clubId, clubIds))).map((row) => row.id);
    await db().delete(showParticipants).where(inArray(showParticipants.clubId, clubIds));
    if (showIds.length > 0) await db().delete(cueSheets).where(inArray(cueSheets.showId, showIds));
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

// R3 and R4 from the consistency queries in docs/architecture/erd.md, for the clubs this file made:
// shows without exactly one lead, and participants who are not members of the show's club.
async function brokenShows(clubIds: string[]) {
  const leads = await db().execute<{ id: string }>(sql`
    SELECT s.id
    FROM shows AS s
    LEFT JOIN show_participants AS p ON p.show_id = s.id AND p.role = 'LEAD'
    WHERE s.club_id IN ${clubIds}
    GROUP BY s.id
    HAVING count(p.account_id) <> 1`);
  const strays = await db().execute<{ id: string }>(sql`
    SELECT p.show_id AS id
    FROM show_participants AS p
    LEFT JOIN club_members AS m ON m.club_id = p.club_id AND m.account_id = p.account_id
    WHERE p.club_id IN ${clubIds} AND m.account_id IS NULL`);
  return [...leads.rows, ...strays.rows];
}

async function isMember(clubId: string, who: Staff) {
  const rows = await db()
    .select()
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.accountId, who.accountId)));
  return rows.length === 1;
}

// Waits until at least one backend of this database is blocked on a lock.
async function someoneWaitsOnLock() {
  for (let i = 0; i < 100; i++) {
    const result = await db().execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`);
    if (result.rows[0].waiting >= 1) return;
    await sleep(50);
  }
  assert.fail('no request waited on a lock');
}

// Runs work in its own transaction and keeps it open, with its locks, until the returned commit()
// is called. A test sends requests while it holds them.
async function hold(work: () => Promise<void>) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let holding!: () => void;
  const held = new Promise<void>((resolve) => (holding = resolve));
  const done = transactions.run(async () => {
    await work();
    holding();
    await released;
  });
  await held;
  return async () => {
    release();
    await done;
  };
}

test('scenario "부원을 방출하는 사이 그 부원이 공연 대표나 스태프가 된다": one side wins and nothing is left half done', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const president = await committedStaff('손수민');
    const officer = await committedStaff('임원');
    const member = await committedStaff('가람');
    const clubId = await committedClub(president, officer, member);
    await promote(clubId, president, officer);
    const showId = await createShow(clubId, president);
    const expelUrl = `/studio/clubs/${clubId}/members/${member.accountId}`;

    // Staff: the expel takes the role back with it, or the grant finds no member (R4).
    const [expel, grant] = await Promise.all([
      call('DELETE', expelUrl, officer),
      call('PUT', roleUrl(showId, member, 'STAFF'), officer),
    ]);
    const staffOutcome = `${expel.statusCode} ${grant.statusCode}`;
    assert.ok(['204 204', '204 422'].includes(staffOutcome), `round ${round} staff: ${staffOutcome} ${expel.body} ${grant.body}`);
    assert.equal(await isMember(clubId, member), false);
    assert.deepEqual(await rolesIn(showId), [`${president.accountId}:LEAD`]);

    // Lead: the expel is refused once the member leads, or the lead change finds no member (R3, R4).
    assert.equal((await call('POST', `/studio/clubs/${clubId}/members`, officer, { email: member.email })).statusCode, 201);
    const [expelLead, changeLead] = await Promise.all([
      call('DELETE', expelUrl, officer),
      call('PUT', leadUrl(showId), president, { accountId: member.accountId }),
    ]);
    const leadOutcome = `${expelLead.statusCode} ${changeLead.statusCode}`;
    assert.ok(['409 200', '204 422'].includes(leadOutcome), `round ${round} lead: ${leadOutcome} ${expelLead.body} ${changeLead.body}`);
    const leadId = leadOutcome === '409 200' ? member.accountId : president.accountId;
    assert.equal(await isMember(clubId, member), leadOutcome === '409 200');
    assert.deepEqual(await rolesIn(showId), [`${leadId}:LEAD`]);
  }
  assert.deepEqual(await brokenShows(made.clubs), []);
});

test('scenario "부원이 동아리를 나가는 사이 공연 대표나 스태프가 된다": one side wins and nothing is left half done', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const president = await committedStaff('손수민');
    const member = await committedStaff('가람');
    const clubId = await committedClub(president, member);
    const showId = await createShow(clubId, president);
    const leaveUrl = `/studio/me/clubs/${clubId}`;

    // Staff: leaving takes the role back with it, or the grant finds no member (R4).
    const [leave, grant] = await Promise.all([call('DELETE', leaveUrl, member), call('PUT', roleUrl(showId, member, 'STAFF'), president)]);
    const staffOutcome = `${leave.statusCode} ${grant.statusCode}`;
    assert.ok(['204 204', '204 422'].includes(staffOutcome), `round ${round} staff: ${staffOutcome} ${leave.body} ${grant.body}`);
    assert.equal(await isMember(clubId, member), false);
    assert.deepEqual(await rolesIn(showId), [`${president.accountId}:LEAD`]);

    // Lead: leaving is refused once the member leads, or the lead change finds no member (R3, R4).
    assert.equal((await call('POST', `/studio/clubs/${clubId}/members`, president, { email: member.email })).statusCode, 201);
    const [leaveLead, changeLead] = await Promise.all([
      call('DELETE', leaveUrl, member),
      call('PUT', leadUrl(showId), president, { accountId: member.accountId }),
    ]);
    const leadOutcome = `${leaveLead.statusCode} ${changeLead.statusCode}`;
    assert.ok(['409 200', '204 422'].includes(leadOutcome), `round ${round} lead: ${leadOutcome} ${leaveLead.body} ${changeLead.body}`);
    if (leadOutcome === '409 200') assert.deepEqual(expectProblem(leaveLead, 409, 'LEAD_CANNOT_LEAVE').showIds, [showId]);
    const leadId = leadOutcome === '409 200' ? member.accountId : president.accountId;
    assert.equal(await isMember(clubId, member), leadOutcome === '409 200');
    assert.deepEqual(await rolesIn(showId), [`${leadId}:LEAD`]);
  }
  assert.deepEqual(await brokenShows(made.clubs), []);
});

test('R4: a grant waiting behind the member\'s own leaving is refused after it', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('손수민');
  const member = await committedStaff('가람');
  const clubId = await committedClub(president, member);
  const showId = await createShow(clubId, president);

  const commit = await hold(() => app.get(ClubMembershipService).leave(clubId, member.accountId));
  const grant = call('PUT', roleUrl(showId, member, 'STAFF'), president);
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await grant, 422, 'NOT_CLUB_MEMBER');
  assert.deepEqual(await rolesIn(showId), [`${president.accountId}:LEAD`]);
});

test('R4: a grant waiting behind an expel of the same member is refused after it', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('손수민');
  const member = await committedStaff('가람');
  const clubId = await committedClub(president, member);
  const showId = await createShow(clubId, president);

  const commit = await hold(() => app.get(ClubMembershipService).expel(clubId, president.accountId, member.accountId));
  const grant = call('PUT', roleUrl(showId, member, 'STAFF'), president);
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await grant, 422, 'NOT_CLUB_MEMBER');
  assert.deepEqual(await rolesIn(showId), [`${president.accountId}:LEAD`]);
});

test('R3: two lead changes at once leave exactly one lead', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const president = await committedStaff('손수민');
    const first = await committedStaff('하늘');
    const second = await committedStaff('가람');
    const clubId = await committedClub(president, first, second);
    const showId = await createShow(clubId, president);
    const changes = await Promise.all([
      call('PUT', leadUrl(showId), president, { accountId: first.accountId }),
      call('PUT', leadUrl(showId), president, { accountId: second.accountId }),
    ]);
    assert.deepEqual(changes.map((change) => change.statusCode), [200, 200], `round ${round}`);
    const leads = (await rolesIn(showId)).filter((row) => row.endsWith(':LEAD'));
    assert.equal(leads.length, 1, `round ${round}: ${leads.join()}`);
  }
  assert.deepEqual(await brokenShows(made.clubs), []);
});
