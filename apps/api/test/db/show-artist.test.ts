// UC-05 step 2 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the show
// lineup (D27, R50), its 가나다 order by name (decision 28, D33), who may read and change it, the artist
// role read from it (decision 18) and the lock that puts changes of one lineup in a row. Most tests run inside one run() that ends by throwing, so nothing is
// left behind. Races need committed rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, artists, clubMembers, clubs, departments, showArtists, showParticipants, shows } from '../../src/database/schema.js';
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
  account: { accountId: string; name: string; school: { campusId: string; department: string } | null } | null;
}

const lineupUrl = (showId: string) => `/studio/shows/${showId}/artists`;
const artistUrl = (showId: string, artistId: string) => `/studio/shows/${showId}/artists/${artistId}`;

async function assign(showId: string, who: Staff, artistId: string) {
  const response = await call('PUT', artistUrl(showId, artistId), who);
  assert.equal(response.statusCode, 200, response.body);
  return response.json() as LineupItem[];
}

const names = (lineup: LineupItem[]) => lineup.map(({ name }) => name);

// The lineup as stored: artist ids, sorted only to compare them.
async function stored(showId: string) {
  const rows = await db().select({ artistId: showArtists.artistId }).from(showArtists).where(eq(showArtists.showId, showId));
  return rows.map(({ artistId }) => artistId).sort();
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
  const [club] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `lineup-${hex()}`, name: '랩인' }).returning({ id: clubs.id });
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

test('D27, R50, decision 28: officers assign club artists and external guests; the lineup reads by name', async () => {
  await rolledBack(async () => {
    const s = await stage();
    assert.deepEqual((await call('GET', lineupUrl(s.showId), s.officer)).json(), []);

    await assign(s.showId, s.officer, s.sky);
    await assign(s.showId, s.president, s.guest);
    const lineup = await assign(s.showId, s.officer, s.nare);
    // Not in the order they were assigned: Hangul names in 가나다 order, then Latin ones.
    assert.deepEqual(names(lineup), ['이나래', '하늘 트리오', 'DJ SO']);
    assert.deepEqual(Object.keys(lineup[0]!).sort(), ['account', 'artistId', 'name', 'photoUrl', 'slug', 'tagline']);
    // The linked member's real name is shown to staff; a guest has no account.
    assert.deepEqual(
      lineup.map(({ tagline, account }) => [tagline, account]),
      [
        ['보컬', { accountId: s.member.accountId, name: '정다온', school: null }],
        ['재즈 밴드', null],
        [null, null],
      ],
    );

    // Assigning an artist already in the lineup changes nothing.
    assert.deepEqual(names(await assign(s.showId, s.officer, s.sky)), ['이나래', '하늘 트리오', 'DJ SO']);
    assert.deepEqual(await stored(s.showId), [s.nare, s.sky, s.guest].sort());
    assert.deepEqual((await call('GET', lineupUrl(s.showId), s.officer)).json(), lineup);

    // #156, R51: the linked member's 학교 소속 comes along once it has one.
    const [seeded] = await db().select({ campusId: departments.campusId, name: departments.name }).from(departments).limit(1);
    assert.ok(seeded, 'run the 0021 seed');
    await db().update(accounts).set({ campusId: seeded.campusId, department: seeded.name, admissionYear: 2024 }).where(eq(accounts.id, s.member.accountId));
    const [linked] = (await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[];
    assert.deepEqual([linked!.account?.school?.campusId, linked!.account?.school?.department], [seeded.campusId, seeded.name]);
  });
});

test('decision 28, D33: the studio lineup and the show page list performers the same way, digits, Hangul, then Latin', async () => {
  await rolledBack(async () => {
    const s = await stage();
    const profile = async (name: string, slug: string) => {
      const [row] = await db().insert(artists).values({ clubId: s.clubId, slug, name }).returning({ id: artists.id });
      return row!.id;
    };
    const tag = hex();
    // Two profiles named 가람 go by their slugs; letters ignore case.
    const ids = [
      await profile('band', `b-${tag}`),
      await profile('가람', `z-${tag}`),
      await profile('2호선', `c-${tag}`),
      await profile('Apple', `d-${tag}`),
      await profile('가람', `a-${tag}`),
      await profile('나비', `e-${tag}`),
    ];
    for (const artistId of ids) await assign(s.showId, s.officer, artistId);
    const expected = [['2호선', `c-${tag}`], ['가람', `a-${tag}`], ['가람', `z-${tag}`], ['나비', `e-${tag}`], ['Apple', `d-${tag}`], ['band', `b-${tag}`]];

    const lineup = (await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[];
    assert.deepEqual(lineup.map(({ name, slug }) => [name, slug]), expected);
    const page = await call('GET', `/studio/shows/${s.showId}/preview`, s.officer);
    assert.equal(page.statusCode, 200, page.body);
    const performers = (page.json() as { performers: { name: string; slug: string }[] }).performers;
    assert.deepEqual(performers.map(({ name, slug }) => [name, slug]), expected);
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
    assert.deepEqual(await stored(s.showId), []);

    // The composite foreign key refuses a row for another club's artist, whatever the service does.
    await assert.rejects(
      transactions.savepoint(() => db().insert(showArtists).values({ showId: s.showId, clubId: s.clubId, artistId: other.nare })),
      (error) => violation(error)?.constraint === 'show_artists_artist_id_club_id_fkey',
    );
  });
});

test('decision 28: there is no order to set; the old order route is gone', async () => {
  await rolledBack(async () => {
    const s = await stage();
    for (const artistId of [s.nare, s.sky]) await assign(s.showId, s.officer, artistId);
    // "order" is read as an artist id now, and it is no id.
    const refused = expectProblem(await call('PUT', `/studio/shows/${s.showId}/artists/order`, s.officer, { artistIds: [s.sky, s.nare] }), 400, 'VALIDATION_FAILED');
    assert.ok(JSON.stringify(refused).includes('artistId'), JSON.stringify(refused));
    assert.deepEqual(names((await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[]), ['이나래', '하늘 트리오']);
  });
});

test('D33: a lineup longer than 200 comes whole in one response, by name', async () => {
  await rolledBack(async () => {
    const s = await stage();
    // Assigning has no limit and the lineup is not paged.
    const many = await db()
      .insert(artists)
      .values(Array.from({ length: 201 }, (_, i) => ({ clubId: s.clubId, slug: `many-${i}-${hex()}`, name: `아티스트 ${String(200 - i).padStart(3, '0')}` })))
      .returning({ id: artists.id });
    await db()
      .insert(showArtists)
      .values(many.map(({ id }) => ({ showId: s.showId, clubId: s.clubId, artistId: id })));

    const listed = (await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[];
    assert.equal(listed.length, 201);
    assert.deepEqual(names(listed), Array.from({ length: 201 }, (_, i) => `아티스트 ${String(i).padStart(3, '0')}`));
  });
});

test('D27: taking an artist off leaves the rest in name order; taking it off again changes nothing', async () => {
  await rolledBack(async () => {
    const s = await stage();
    for (const artistId of [s.nare, s.sky, s.guest]) await assign(s.showId, s.officer, artistId);
    const removed = await call('DELETE', artistUrl(s.showId, s.nare), s.officer);
    assert.equal(removed.statusCode, 200, removed.body);
    assert.deepEqual(names(removed.json() as LineupItem[]), ['하늘 트리오', 'DJ SO']);
    assert.deepEqual(await stored(s.showId), [s.sky, s.guest].sort());
    const again = await call('DELETE', artistUrl(s.showId, s.nare), s.officer);
    assert.equal(again.statusCode, 200, again.body);
    assert.deepEqual(names(again.json() as LineupItem[]), ['하늘 트리오', 'DJ SO']);
    // Assigned back, it takes its place by name, not last.
    assert.deepEqual(names(await assign(s.showId, s.officer, s.nare)), ['이나래', '하늘 트리오', 'DJ SO']);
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
    const [otherClub] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `lineup-${hex()}`, name: '다른 동아리' }).returning({ id: clubs.id });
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
      ] as const) {
        expectProblem(await call(method, url, who, payload), 403, 'FORBIDDEN');
      }
    }
    expectProblem(await call('GET', lineupUrl(s.showId), outsider), 403, 'FORBIDDEN');
    assert.deepEqual(await stored(s.showId), [s.nare]);
  });
});

test('decision 16: once the show has ended by its schedule the lineup does not change; it still reads', async () => {
  await rolledBack(async () => {
    const s = await stage();
    await assign(s.showId, s.officer, s.nare);
    // A draft has no phase; a published show ends by its schedule.
    await db()
      .update(shows)
      .set({
        status: 'PUBLISHED',
        venueName: '학생회관 대강당',
        publishedAt: sql`now() - interval '1 day'`,
        startsAt: sql`now() - interval '3 hours'`,
        endsAt: sql`now() - interval '1 hour'`,
        description: '봄을 여는 무대', venueGuide: '정문에서 오른쪽', notice: '음식물 반입 금지',
      })
      .where(eq(shows.id, s.showId));
    for (const [method, url, payload] of [
      ['PUT', artistUrl(s.showId, s.sky), undefined],
      ['DELETE', artistUrl(s.showId, s.nare), undefined],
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
    await db().delete(showArtists).where(inArray(showArtists.clubId, clubIds));
    await db().delete(showParticipants).where(inArray(showParticipants.clubId, clubIds));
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

test('D27: officers changing one lineup at once keep each artist once, and the lineup reads the rows by name', async (t) => {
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
    assert.equal((await stored(s.showId)).length, 6);

    // Taking two off and assigning one of them back at once: both removals and the assignment land.
    const [off, gone, back] = await Promise.all([
      call('DELETE', artistUrl(s.showId, s.sky), s.officer),
      call('DELETE', artistUrl(s.showId, s.guest), s.president),
      call('PUT', artistUrl(s.showId, s.sky), s.officer),
    ]);
    assert.deepEqual([off.statusCode, gone.statusCode, back.statusCode], [200, 200, 200], `round ${round}`);
    const rows = await stored(s.showId);
    assert.ok(rows.length === 4 || rows.length === 5, `round ${round}: ${rows.length}`);
    assert.ok(!rows.includes(s.guest), `round ${round}`);
    const listed = (await call('GET', lineupUrl(s.showId), s.officer)).json() as LineupItem[];
    assert.deepEqual(listed.map(({ artistId }) => artistId).sort(), rows, `round ${round}`);
    assert.deepEqual(names(listed), [...names(listed)].sort(new Intl.Collator('ko').compare), `round ${round}`);
  }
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
    assert.deepEqual(await stored(s.showId), outcome === '200 409' ? [s.guest] : []);
  }
});
