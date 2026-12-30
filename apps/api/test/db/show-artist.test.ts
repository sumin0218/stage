// UC-05 step 2 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the show
// lineup (D27, R50), who may read and change it, the artist role read from it (decision 18) and the
// lock that keeps its order whole. Most tests run inside one run() that ends by throwing, so nothing is
// left behind. Races need committed rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, artists, clubMembers, clubs, cueSheets, showArtists, showParticipants, shows } from '../../src/database/schema.js';
import { violation } from '../../src/database/constraint.js';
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
  token: string;
}

async function staff(name: string): Promise<Staff> {
  const email = `lineup-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row!.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row!.id, email, token };
}

type Method = 'GET' | 'PUT' | 'PATCH' | 'DELETE';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

interface LineupItem {
  artistId: string;
  slug: string;
  name: string;
  tagline: string | null;
  photoUrl: string | null;
  account: { accountId: string; name: string } | null;
}

const lineupUrl = (showId: string) => `/studio/shows/${showId}/artists`;
const artistUrl = (showId: string, artistId: string) => `/studio/shows/${showId}/artists/${artistId}`;
const orderUrl = (showId: string) => `/studio/shows/${showId}/artists/order`;

async function assign(showId: string, who: Staff, artistId: string) {
  const response = await call('PUT', artistUrl(showId, artistId), who);
  assert.equal(response.statusCode, 200, response.body);
  return response.json() as LineupItem[];
}

const names = (lineup: LineupItem[]) => lineup.map(({ name }) => name);

// The positions as stored, in order.
async function positions(showId: string) {
  const rows = await db()
    .select({ artistId: showArtists.artistId, position: showArtists.position })
    .from(showArtists)
    .where(eq(showArtists.showId, showId));
  return rows.sort((a, b) => a.position - b.position);
}

interface Stage {
  clubId: string;
  president: Staff;
  officer: Staff;
  member: Staff;
  showId: string;
  nare: string;
  sky: string;
  guest: string;
}

// A club with its president, an officer and a member, and a draft show. 나래 is linked to the member,
// 하늘 is a club artist with no account and DJ SO is an external guest.
async function stage(): Promise<Stage> {
  const president = await staff('손수민');
  const officer = await staff('임원');
  const member = await staff('정다온');
  const [club] = await db().insert(clubs).values({ slug: `lineup-${hex()}`, name: '랩인' }).returning({ id: clubs.id });
  const clubId = club!.id;
  await db().insert(clubMembers).values([
    { clubId, accountId: president.accountId, role: 'PRESIDENT' },
    { clubId, accountId: officer.accountId, role: 'OFFICER' },
    { clubId, accountId: member.accountId, role: 'MEMBER' },
  ]);
  const showId = await createShow(clubId, president);
  const profile = async (name: string, values: object = {}) => {
    const [row] = await db()
      .insert(artists)
      .values({ clubId, slug: `artist-${hex()}`, name, ...values })
      .returning({ id: artists.id });
    return row!.id;
  };
  const nare = await profile('이나래', { accountId: member.accountId, tagline: '보컬' });
  const sky = await profile('하늘 트리오', { tagline: '재즈 밴드' });
  const guest = await profile('DJ SO');
  return { clubId, president, officer, member, showId, nare, sky, guest };
}

async function createShow(clubId: string, president: Staff) {
  const response = await app.inject({
    method: 'POST',
    url: `/studio/clubs/${clubId}/shows`,
    payload: { slug: `show-${hex()}`, name: '봄 정기공연', ticketingMode: 'NONE' },
    headers: { authorization: `Bearer ${president.token}` },
  });
  assert.equal(response.statusCode, 201, response.body);
  return (response.json() as { showId: string }).showId;
}

test('D27, R50: officers assign club artists and external guests last; assigning again keeps the place', async () => {
  await rolledBack(async () => {
    const s = await stage();
    assert.deepEqual((await call('GET', lineupUrl(s.showId), s.officer)).json(), []);

    await assign(s.showId, s.officer, s.sky);
    await assign(s.showId, s.president, s.nare);
    const lineup = await assign(s.showId, s.officer, s.guest);
    assert.deepEqual(names(lineup), ['하늘 트리오', '이나래', 'DJ SO']);
    assert.deepEqual(Object.keys(lineup[0]!).sort(), ['account', 'artistId', 'name', 'photoUrl', 'slug', 'tagline']);
    // The linked member's real name is shown to staff; a guest has no account.
    assert.deepEqual(
      lineup.map(({ tagline, account }) => [tagline, account]),
      [
        ['재즈 밴드', null],
        ['보컬', { accountId: s.member.accountId, name: '정다온' }],
        [null, null],
      ],
    );

    // Assigning an artist already in the lineup changes nothing.
    assert.deepEqual(names(await assign(s.showId, s.officer, s.sky)), ['하늘 트리오', '이나래', 'DJ SO']);
    assert.deepEqual((await positions(s.showId)).map(({ position }) => position), [0, 1, 2]);
    assert.deepEqual((await call('GET', lineupUrl(s.showId), s.officer)).json(), lineup);
  });
});

test('R50: an artist of another club or an unknown id is NOT_FOUND; a malformed id is VALIDATION_FAILED', async () => {
  await rolledBack(async () => {
    const s = await stage();
    const other = await stage();
    expectProblem(await call('PUT', artistUrl(s.showId, other.nare), s.officer), 404, 'NOT_FOUND');
    expectProblem(await call('PUT', artistUrl(s.showId, uuidv7()), s.officer), 404, 'NOT_FOUND');
    expectProblem(await call('PUT', artistUrl(s.showId, 'not-a-uuid'), s.officer), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PUT', artistUrl(uuidv7(), s.nare), s.officer), 404, 'NOT_FOUND');
    expectProblem(await call('GET', lineupUrl(uuidv7()), s.officer), 404, 'NOT_FOUND');
    assert.deepEqual(await positions(s.showId), []);

    // The composite foreign key refuses a row for another club's artist, whatever the service does.
    await assert.rejects(
      transactions.savepoint(() => db().insert(showArtists).values({ showId: s.showId, clubId: s.clubId, artistId: other.nare, position: 0 })),
      (error) => violation(error)?.constraint === 'show_artists_artist_id_club_id_fkey',
    );
  });
});

test('D27: the order is the whole lineup; LINEUP_CHANGED when it is not, VALIDATION_FAILED for duplicates', async () => {
  await rolledBack(async () => {
    const s = await stage();
    for (const artistId of [s.nare, s.sky, s.guest]) await assign(s.showId, s.officer, artistId);

    const reordered = await call('PUT', orderUrl(s.showId), s.officer, { artistIds: [s.guest, s.nare, s.sky] });
    assert.equal(reordered.statusCode, 200, reordered.body);
    assert.deepEqual(names(reordered.json() as LineupItem[]), ['DJ SO', '이나래', '하늘 트리오']);
    assert.deepEqual((await positions(s.showId)).map(({ artistId }) => artistId), [s.guest, s.nare, s.sky]);

    // Read before another officer assigned or took off an artist.
    for (const artistIds of [[s.nare, s.sky], [s.guest, s.nare, s.sky, uuidv7()], []]) {
      expectProblem(await call('PUT', orderUrl(s.showId), s.officer, { artistIds }), 409, 'LINEUP_CHANGED');
    }
    for (const body of [{ artistIds: [s.guest, s.guest, s.nare] }, { artistIds: ['not-a-uuid'] }, {}]) {
      expectProblem(await call('PUT', orderUrl(s.showId), s.officer, body), 400, 'VALIDATION_FAILED');
    }
    assert.deepEqual((await positions(s.showId)).map(({ artistId }) => artistId), [s.guest, s.nare, s.sky]);
  });
});

test('D27: a lineup longer than 200 still reorders; the order request has no cap of its own', async () => {
  await rolledBack(async () => {
    const s = await stage();
    // Assigning has no limit, so the order of a long lineup must still be accepted whole.
    const many = await db()
      .insert(artists)
      .values(Array.from({ length: 201 }, (_, i) => ({ clubId: s.clubId, slug: `many-${i}-${hex()}`, name: `아티스트 ${i}` })))
      .returning({ id: artists.id });
    await db()
      .insert(showArtists)
      .values(many.map(({ id }, position) => ({ showId: s.showId, clubId: s.clubId, artistId: id, position })));

    const reversed = many.map(({ id }) => id).reverse();
    const reordered = await call('PUT', orderUrl(s.showId), s.officer, { artistIds: reversed });
    assert.equal(reordered.statusCode, 200, reordered.body);
    assert.equal((reordered.json() as LineupItem[]).length, 201);
    assert.deepEqual((await positions(s.showId)).map(({ artistId }) => artistId), reversed);
  });
});

test('D27: taking an artist off closes the gap; taking it off again changes nothing', async () => {
  await rolledBack(async () => {
    const s = await stage();
    for (const artistId of [s.nare, s.sky, s.guest]) await assign(s.showId, s.officer, artistId);
    const removed = await call('DELETE', artistUrl(s.showId, s.nare), s.officer);
    assert.equal(removed.statusCode, 200, removed.body);
    assert.deepEqual(names(removed.json() as LineupItem[]), ['하늘 트리오', 'DJ SO']);
    assert.deepEqual(await positions(s.showId), [
      { artistId: s.sky, position: 0 },
      { artistId: s.guest, position: 1 },
    ]);
    const again = await call('DELETE', artistUrl(s.showId, s.nare), s.officer);
    assert.equal(again.statusCode, 200, again.body);
    assert.deepEqual(names(again.json() as LineupItem[]), ['하늘 트리오', 'DJ SO']);
    // The next artist goes after the last one.
    assert.deepEqual(names(await assign(s.showId, s.officer, s.nare)), ['하늘 트리오', 'DJ SO', '이나래']);
    assert.deepEqual((await positions(s.showId)).map(({ position }) => position), [0, 1, 2]);
  });
});

test('Q7: show participants read the lineup; only officers change it', async () => {
  await rolledBack(async () => {
    const s = await stage();
    const crew = await staff('스태프');
    const outsider = await staff('다른 동아리 임원');
    await db().insert(clubMembers).values({ clubId: s.clubId, accountId: crew.accountId, role: 'MEMBER' });
    const granted = await call('PUT', `/studio/shows/${s.showId}/participants/${crew.accountId}/roles/STAFF`, s.officer);
    assert.equal(granted.statusCode, 204, granted.body);
    const [otherClub] = await db().insert(clubs).values({ slug: `lineup-${hex()}`, name: '다른 동아리' }).returning({ id: clubs.id });
    await db().insert(clubMembers).values({ clubId: otherClub!.id, accountId: outsider.accountId, role: 'PRESIDENT' });
    await assign(s.showId, s.officer, s.nare);

    // The member reads it as an artist of the show (decision 18), the staff as staff.
    for (const who of [s.member, crew]) {
      const listed = await call('GET', lineupUrl(s.showId), who);
      assert.equal(listed.statusCode, 200, listed.body);
    }
    for (const who of [s.member, crew, outsider]) {
      for (const [method, url, payload] of [
        ['PUT', artistUrl(s.showId, s.sky), undefined],
        ['DELETE', artistUrl(s.showId, s.nare), undefined],
        ['PUT', orderUrl(s.showId), { artistIds: [s.nare] }],
      ] as const) {
        expectProblem(await call(method, url, who, payload), 403, 'FORBIDDEN');
      }
    }
    expectProblem(await call('GET', lineupUrl(s.showId), outsider), 403, 'FORBIDDEN');
    assert.deepEqual((await positions(s.showId)).map(({ artistId }) => artistId), [s.nare]);
  });
});

test('decision 16: once the show has ended by its schedule the lineup does not change; it still reads', async () => {
  await rolledBack(async () => {
    const s = await stage();
    await assign(s.showId, s.officer, s.nare);
    // A draft has no phase; a published show ends by its schedule.
    await db()
      .update(shows)
      .set({ status: 'PUBLISHED', venueName: '학생회관 대강당', publishedAt: sql`now() - interval '1 day'`, startsAt: sql`now() - interval '3 hours'`, endsAt: sql`now() - interval '1 hour'` })
      .where(eq(shows.id, s.showId));
    for (const [method, url, payload] of [
      ['PUT', artistUrl(s.showId, s.sky), undefined],
      ['DELETE', artistUrl(s.showId, s.nare), undefined],
      ['PUT', orderUrl(s.showId), { artistIds: [s.nare] }],
    ] as const) {
      const refused = expectProblem(await call(method, url, s.officer, payload), 409, 'INVALID_SHOW_STATUS');
      assert.deepEqual([refused.showStatus, refused.showPhase], ['PUBLISHED', 'ENDED']);
    }
    assert.deepEqual(names((await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[]), ['이나래']);
  });
});

interface MyShow {
  showId: string;
  roles: string[];
}
const myRoles = async (who: Staff, showId: string) => {
  const me = (await call('GET', '/studio/me', who)).json() as { shows: MyShow[] };
  return me.shows.find((show) => show.showId === showId)?.roles;
};

test('decision 18: a member whose linked profile is in the lineup holds the artist role, and loses it with the lineup or the link', async () => {
  await rolledBack(async () => {
    const s = await stage();
    assert.equal(await myRoles(s.member, s.showId), undefined);
    expectProblem(await call('GET', `/studio/shows/${s.showId}/preview`, s.member), 403, 'FORBIDDEN');

    await assign(s.showId, s.officer, s.nare);
    assert.deepEqual(await myRoles(s.member, s.showId), ['ARTIST']);
    assert.equal((await call('GET', `/studio/shows/${s.showId}/preview`, s.member)).statusCode, 200);
    // Nothing is stored for it; the role is read from the lineup.
    assert.deepEqual(
      await db().select().from(showParticipants).where(eq(showParticipants.accountId, s.member.accountId)),
      [],
    );
    // A staff role and the artist role together.
    assert.equal((await call('PUT', `/studio/shows/${s.showId}/participants/${s.member.accountId}/roles/STAFF`, s.officer)).statusCode, 204);
    assert.deepEqual(await myRoles(s.member, s.showId), ['STAFF', 'ARTIST']);
    assert.equal((await call('DELETE', `/studio/shows/${s.showId}/participants/${s.member.accountId}/roles/STAFF`, s.officer)).statusCode, 204);

    // Off the lineup.
    assert.equal((await call('DELETE', artistUrl(s.showId, s.nare), s.officer)).statusCode, 200);
    assert.equal(await myRoles(s.member, s.showId), undefined);
    expectProblem(await call('GET', `/studio/shows/${s.showId}/preview`, s.member), 403, 'FORBIDDEN');

    // Unlinked from the profile.
    await assign(s.showId, s.officer, s.nare);
    const unlinked = await call('PATCH', `/studio/clubs/${s.clubId}/artists/${s.nare}`, s.officer, { accountId: null });
    assert.equal(unlinked.statusCode, 200, unlinked.body);
    assert.equal(await myRoles(s.member, s.showId), undefined);
    assert.equal(((await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[])[0]!.account, null);

    // Linked again, then expelled: the link goes with the membership (artists_club_id_account_id_fkey).
    assert.equal((await call('PATCH', `/studio/clubs/${s.clubId}/artists/${s.nare}`, s.officer, { accountId: s.member.accountId })).statusCode, 200);
    assert.deepEqual(await myRoles(s.member, s.showId), ['ARTIST']);
    assert.equal((await call('DELETE', `/studio/clubs/${s.clubId}/members/${s.member.accountId}`, s.officer)).statusCode, 204);
    assert.equal(await myRoles(s.member, s.showId), undefined);
    assert.deepEqual(names((await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[]), ['이나래']);
  });
});

test('R7: an artist in a lineup is not deleted', async () => {
  await rolledBack(async () => {
    const s = await stage();
    await assign(s.showId, s.officer, s.guest);
    expectProblem(await call('DELETE', `/studio/clubs/${s.clubId}/artists/${s.guest}`, s.officer), 409, 'ARTIST_IN_USE');
    assert.equal((await call('DELETE', artistUrl(s.showId, s.guest), s.officer)).statusCode, 200);
    assert.equal((await call('DELETE', `/studio/clubs/${s.clubId}/artists/${s.guest}`, s.officer)).statusCode, 204);
  });
});

// The races below commit, so they make their own rows and delete them afterwards.
const made = { accounts: [] as string[], clubs: [] as string[] };

async function committedStage() {
  const s = await stage();
  made.clubs.push(s.clubId);
  made.accounts.push(s.president.accountId, s.officer.accountId, s.member.accountId);
  return s;
}

// Registered with t.after in each race test, so it runs before the app closes.
async function removeCommitted() {
  const clubIds = made.clubs.splice(0);
  if (clubIds.length > 0) {
    const showIds = (await db().select({ id: shows.id }).from(shows).where(inArray(shows.clubId, clubIds))).map((row) => row.id);
    await db().delete(showArtists).where(inArray(showArtists.clubId, clubIds));
    await db().delete(showParticipants).where(inArray(showParticipants.clubId, clubIds));
    if (showIds.length > 0) await db().delete(cueSheets).where(inArray(cueSheets.showId, showIds));
    await db().delete(shows).where(inArray(shows.clubId, clubIds));
    await db().delete(artists).where(inArray(artists.clubId, clubIds));
    await db().delete(clubMembers).where(inArray(clubMembers.clubId, clubIds));
    await db().delete(clubs).where(inArray(clubs.id, clubIds));
  }
  const accountIds = made.accounts.splice(0);
  if (accountIds.length > 0) {
    await db().delete(accountSessions).where(inArray(accountSessions.accountId, accountIds));
    await db().delete(accounts).where(inArray(accounts.id, accountIds));
  }
}

// From the consistency queries in docs/architecture/erd.md, for the clubs this file made: lineups whose
// positions are not 0, 1, 2….
async function brokenLineups(clubIds: string[]) {
  const result = await db().execute<{ show_id: string }>(sql`
    SELECT show_id FROM show_artists
    WHERE club_id IN ${clubIds}
    GROUP BY show_id
    HAVING min(position) <> 0 OR max(position) <> count(*) - 1 OR count(DISTINCT position) <> count(*)`);
  return result.rows;
}

test('D27: officers changing one lineup at once keep its positions 0, 1, 2…', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 6; round++) {
    const s = await committedStage();
    const extra = await Promise.all(
      ['가람', '바다', '노을'].map(async (name) => {
        const [row] = await db().insert(artists).values({ clubId: s.clubId, slug: `artist-${hex()}`, name }).returning({ id: artists.id });
        return row!.id;
      }),
    );
    // Assigning six at once, one of them twice.
    const assigned = await Promise.all(
      [s.nare, s.sky, s.guest, ...extra, s.nare].map((artistId, i) =>
        call('PUT', artistUrl(s.showId, artistId), i % 2 ? s.officer : s.president),
      ),
    );
    assert.deepEqual(assigned.map(({ statusCode }) => statusCode), Array(7).fill(200), `round ${round}`);
    assert.equal((await positions(s.showId)).length, 6);

    // Taking two off, assigning back and reordering at once: the order is refused or lands whole.
    const current = (await positions(s.showId)).map(({ artistId }) => artistId);
    const [off, back, again, reorder] = await Promise.all([
      call('DELETE', artistUrl(s.showId, current[1]!), s.officer),
      call('DELETE', artistUrl(s.showId, current[4]!), s.president),
      call('PUT', artistUrl(s.showId, current[1]!), s.officer),
      call('PUT', orderUrl(s.showId), s.president, { artistIds: [...current].reverse() }),
    ]);
    assert.deepEqual([off.statusCode, back.statusCode, again.statusCode], [200, 200, 200], `round ${round}`);
    assert.ok([200, 409].includes(reorder.statusCode), `round ${round}: ${reorder.body}`);
  }
  assert.deepEqual(await brokenLineups(made.clubs), []);
});

test('R7, R50: an artist deleted while it is assigned is either kept in the lineup or never lands in it', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const s = await committedStage();
    const [assigned, deleted] = await Promise.all([
      call('PUT', artistUrl(s.showId, s.guest), s.officer),
      call('DELETE', `/studio/clubs/${s.clubId}/artists/${s.guest}`, s.president),
    ]);
    const outcome = `${assigned.statusCode} ${deleted.statusCode}`;
    assert.ok(['200 409', '404 204'].includes(outcome), `round ${round}: ${outcome} ${assigned.body} ${deleted.body}`);
    const lineup = (await positions(s.showId)).map(({ artistId }) => artistId);
    assert.deepEqual(lineup, outcome === '200 409' ? [s.guest] : []);
  }
  assert.deepEqual(await brokenLineups(made.clubs), []);
});
