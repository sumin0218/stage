// UC-04 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db).
// Most tests run inside one run() that ends by throwing, so nothing is left behind. Races need
// committed rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { AuthFacade } from '../../src/auth/auth.facade.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, clubMembers, clubs, cueSheets, shows, showParticipants } from '../../src/database/schema.js';
import { DatabaseService } from '../../src/database/database.service.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import { ShowRepository } from '../../src/show/show.repository.js';
import { ShowService } from '../../src/show/show.service.js';

requireDatabaseUrl();
const app = await createApp(undefined, { logger: false });
await app.init();
await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
const transactions = app.get(TransactionService);
const db = () => transactions.executor();
// A connection of its own, outside the request's transaction, for a change that lands mid-request.
const outside = new DatabaseService(requireDatabaseUrl());
after(() => outside.onModuleDestroy());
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
  const email = `uc04-${hex()}@example.com`;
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

const showsUrl = (clubId: string) => `/studio/clubs/${clubId}/shows`;
const showUrl = (showId: string) => `/studio/shows/${showId}`;

// A club whose president is owner, with the other accounts as members, as an approved application
// leaves it (D13). UC-02 and UC-30 have their own tests.
async function club(owner: Staff, ...members: Staff[]) {
  const [row] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc04-${hex()}`, name: '랩인' }).returning({ clubId: clubs.id });
  const clubId = row.clubId;
  await db().insert(clubMembers).values({ clubId, accountId: owner.accountId, role: 'PRESIDENT' });
  for (const member of members) {
    const added = await call('POST', `/studio/clubs/${clubId}/members`, owner, { email: member.email });
    assert.equal(added.statusCode, 201, added.body);
  }
  return clubId;
}

// The president names an officer (R38).
async function promote(clubId: string, president: Staff, who: Staff) {
  const response = await call('PATCH', `/studio/clubs/${clubId}/members/${who.accountId}`, president, { role: 'OFFICER' });
  assert.equal(response.statusCode, 200, response.body);
}

interface StudioShow {
  showId: string;
  clubId: string;
  slug: string;
  name: string;
  status: string;
  ticketingMode: string;
  startsAt: string | null;
  endsAt: string | null;
  phase: string | null;
  venueName: string | null;
  venueLocation: string | null;
  venueGuide: string | null;
  posterUrl: string | null;
  theme: string;
  accentColor: string | null;
  description: string | null;
  notice: string | null;
  publishedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
  readiness: { items: { key: string; done: boolean; missingFields: string[] }[]; remaining: number; next: string | null };
}

async function createShow(clubId: string, who: Staff, values: object = {}) {
  const response = await call('POST', showsUrl(clubId), who, {
    slug: `show-${hex()}`,
    name: '정기공연',
    ticketingMode: 'FREE_GENERAL_ADMISSION',
    ...values,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json() as StudioShow;
}

async function staffOf(showId: string) {
  const rows = await db()
    .select({ accountId: showParticipants.accountId, role: showParticipants.role })
    .from(showParticipants)
    .where(eq(showParticipants.showId, showId));
  return rows.map((row) => `${row.accountId}:${row.role}`).sort();
}

async function grant(showId: string, clubId: string, who: Staff, role: 'LEAD' | 'STAFF' | 'ARTIST') {
  await db().insert(showParticipants).values({ showId, clubId, accountId: who.accountId, role });
}

// Sets the state publishing leaves without the route, so a race can hold it in an open transaction:
// the show's publish values (R58) and the status. The route itself is UC-07's, in
// test/db/show-page.test.ts, with the booking it also needs.
async function publish(showId: string) {
  await db()
    .update(shows)
    .set({
      status: 'PUBLISHED',
      publishedAt: sql`now()`,
      startsAt: new Date('2027-03-14T10:00:00Z'),
      endsAt: new Date('2027-03-14T12:00:00Z'),
      venueName: '학생회관',
      description: '봄을 여는 무대',
      venueGuide: '정문에서 오른쪽',
      notice: '음식물 반입 금지',
    })
    .where(eq(shows.id, showId));
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

test('UC-04: the president makes a draft show with an empty cue sheet and becomes its only lead', async () => {
  await rolledBack(async () => {
    const maker = await staff('동아리 대표');
    const officer = await staff('임원진');
    const member = await staff('부원');
    const clubId = await club(maker, officer, member);
    await promote(clubId, maker, officer);
    const slug = `spring-${hex()}`;

    // Only the president makes a show (D9).
    const response = await call('POST', showsUrl(clubId), maker, {
      slug,
      name: '  봄 정기공연  ',
      ticketingMode: 'FREE_GENERAL_ADMISSION',
      startsAt: '2027-03-14T19:00:00+09:00',
      venueName: '학생회관 대강당',
    });
    assert.equal(response.statusCode, 201, response.body);
    const show = response.json() as StudioShow;
    assert.deepEqual(
      { ...show, showId: '', createdAt: '', updatedAt: '' },
      {
        showId: '',
        clubId,
        slug,
        name: '봄 정기공연',
        status: 'DRAFT',
        ticketingMode: 'FREE_GENERAL_ADMISSION',
        startsAt: '2027-03-14T10:00:00.000Z',
        endsAt: null,
        phase: null,
        venueName: '학생회관 대강당',
        venueLocation: null,
        venueGuide: null,
        posterUrl: null,
        posterColor: null,
        photos: [],
        theme: 'UNDERGROUND',
        accentColor: null,
        description: null,
        notice: null,
        publishedAt: null,
        endedAt: null,
        createdAt: '',
        updatedAt: '',
        // D41: the name and the address are done; the end, the page texts and the booking are not.
        readiness: {
          items: [
            { key: 'BASIC', done: true, missingFields: [] },
            { key: 'SCHEDULE', done: false, missingFields: ['endsAt'] },
            { key: 'DESCRIPTION', done: false, missingFields: ['description'] },
            { key: 'GUIDE', done: false, missingFields: ['venueGuide', 'notice'] },
            { key: 'BOOKING', done: false, missingFields: ['capacity', 'bookingOpensAt'] },
          ],
          remaining: 4,
          next: 'SCHEDULE',
        },
      },
    );

    const [cueSheet] = await db().select().from(cueSheets).where(eq(cueSheets.showId, show.showId));
    assert.equal(cueSheet.version, 0);
    assert.deepEqual(await staffOf(show.showId), [`${maker.accountId}:LEAD`]);

    // The date and venue may wait; a draft needs neither.
    const bare = await createShow(clubId, maker, { ticketingMode: 'NONE' });
    assert.equal(bare.startsAt, null);
    assert.equal(bare.venueName, null);

    // UC-01 step 2: both are on the maker's home, with the role. The president is an officer, so it is
    // staff too (D48, R55).
    const me = (await call('GET', '/studio/me', maker)).json() as { shows: { showId: string; roles: string[] }[] };
    assert.deepEqual(
      me.shows.map((s) => `${s.showId}:${s.roles.join()}`).sort(),
      [`${show.showId}:LEAD,STAFF`, `${bare.showId}:LEAD,STAFF`].sort(),
    );
    // An officer opens every show of the club as its staff, with no stored role; a member holds none of them.
    const officerMe = (await call('GET', '/studio/me', officer)).json() as { shows: { showId: string; roles: string[] }[] };
    assert.deepEqual(
      officerMe.shows.map((s) => `${s.showId}:${s.roles.join()}`).sort(),
      [`${show.showId}:STAFF`, `${bare.showId}:STAFF`].sort(),
    );
    const memberMe = (await call('GET', '/studio/me', member)).json() as { shows: unknown[] };
    assert.deepEqual(memberMe.shows, []);
  });
});

test('UC-04 step 3: the president names a member as the lead; a non-member is 422 and nothing is made', async () => {
  await rolledBack(async () => {
    const maker = await staff('동아리 대표');
    const member = await staff('부원');
    const outsider = await staff('바깥');
    const clubId = await club(maker, member);
    await club(outsider);

    const show = await createShow(clubId, maker, { leadAccountId: member.accountId });
    // The member leads the show alone; the president is an officer of it, not a participant (D9).
    assert.deepEqual(await staffOf(show.showId), [`${member.accountId}:LEAD`]);
    const memberMe = (await call('GET', '/studio/me', member)).json() as { shows: { showId: string; roles: string[] }[] };
    assert.deepEqual(memberMe.shows.map((s) => `${s.showId}:${s.roles.join()}`), [`${show.showId}:LEAD`]);
    // Naming the president is the same as naming nobody.
    const own = await createShow(clubId, maker, { leadAccountId: maker.accountId });
    assert.deepEqual(await staffOf(own.showId), [`${maker.accountId}:LEAD`]);

    const slug = `nope-${hex()}`;
    for (const leadAccountId of [outsider.accountId, '01890000-0000-7000-8000-000000000000']) {
      const payload = { slug, name: '공연', ticketingMode: 'NONE', leadAccountId };
      expectProblem(await call('POST', showsUrl(clubId), maker, payload), 422, 'NOT_CLUB_MEMBER');
    }
    expectProblem(
      await call('POST', showsUrl(clubId), maker, { slug, name: '공연', ticketingMode: 'NONE', leadAccountId: 'nobody' }),
      400,
      'VALIDATION_FAILED',
    );
    assert.equal((await db().select().from(shows).where(and(eq(shows.clubId, clubId), eq(shows.slug, slug)))).length, 0);
  });
});

test('R8: a slug in use in the club is 409 ALREADY_EXISTS on slug; another club may use it', async () => {
  await rolledBack(async () => {
    const owner = await staff('가람');
    const clubId = await club(owner);
    const otherClubId = await club(owner);
    const slug = `fall-${hex()}`;
    await createShow(clubId, owner, { slug });

    const taken = expectProblem(
      await call('POST', showsUrl(clubId), owner, { slug, name: '겹치는 공연', ticketingMode: 'NONE' }),
      409,
      'ALREADY_EXISTS',
    );
    assert.equal(taken.field, 'slug');
    await createShow(otherClubId, owner, { slug });
  });
});

test('a malformed show is 400 with each field named', async () => {
  await rolledBack(async () => {
    const owner = await staff('가람');
    const clubId = await club(owner);
    const cases: [object, string[]][] = [
      [{ slug: 'Spring Show', name: '공연', ticketingMode: 'NONE' }, ['slug']],
      [{ slug: 'spring', name: '   ', ticketingMode: 'PAID' }, ['name', 'ticketingMode']],
      // A time without an offset could mean any zone.
      [{ slug: 'spring', name: '공연', ticketingMode: 'NONE', startsAt: '2027-03-14T19:00:00' }, ['startsAt']],
      [{ slug: 'spring', name: '공연', ticketingMode: 'NONE', venueName: '' }, ['venueName']],
    ];
    for (const [payload, fields] of cases) {
      const problem = expectProblem(await call('POST', showsUrl(clubId), owner, payload), 400, 'VALIDATION_FAILED');
      assert.deepEqual(
        [...new Set((problem.errors as { field: string }[]).map((error) => error.field))].sort(),
        fields,
        JSON.stringify(payload),
      );
    }
    assert.equal((await db().select().from(shows).where(eq(shows.clubId, clubId))).length, 0);
  });
});

test('only the president makes shows in its club; an unknown club is 404', async () => {
  await rolledBack(async () => {
    const owner = await staff('가람');
    const officer = await staff('나래');
    const member = await staff('다온');
    const outsider = await staff('바깥');
    const clubId = await club(owner, officer, member);
    await promote(clubId, owner, officer);
    // outsider is the president of another club, which gives it nothing here.
    await club(outsider);
    const payload = { slug: `x-${hex()}`, name: '공연', ticketingMode: 'NONE' };
    for (const who of [officer, member, outsider]) {
      expectProblem(await call('POST', showsUrl(clubId), who, payload), 403, 'FORBIDDEN');
    }
    expectProblem(await call('POST', showsUrl('01890000-0000-7000-8000-000000000000'), owner, payload), 404, 'NOT_FOUND');
    expectProblem(await call('POST', showsUrl('not-a-uuid'), owner, payload), 400, 'VALIDATION_FAILED');
    assert.equal((await db().select().from(shows).where(eq(shows.clubId, clubId))).length, 0);
  });
});

test('a show is read by its participants and the officers of its club, and roles are read on every request', async () => {
  await rolledBack(async () => {
    const lead = await staff('가람');
    const door = await staff('나래');
    const officer = await staff('다온');
    const member = await staff('라온');
    const artist = await staff('마루');
    const stranger = await staff('바깥');
    const clubId = await club(lead, door, officer, member, artist);
    await promote(clubId, lead, officer);
    const strangerClub = await club(stranger);
    const show = await createShow(clubId, lead);
    const other = await createShow(clubId, lead);
    await grant(show.showId, clubId, door, 'STAFF');
    await grant(show.showId, clubId, artist, 'ARTIST');
    await grant(other.showId, clubId, member, 'STAFF');
    const theirs = await createShow(strangerClub, stranger);

    for (const who of [lead, door, artist, officer]) {
      const read = await call('GET', showUrl(show.showId), who);
      assert.equal(read.statusCode, 200, read.body);
      assert.equal((read.json() as StudioShow).slug, show.slug);
    }
    // A club member without a role here, the staff of another show in the same club, and the
    // president of another club have no access to this show.
    expectProblem(await call('GET', showUrl(show.showId), member), 403, 'FORBIDDEN');
    expectProblem(await call('GET', showUrl(other.showId), door), 403, 'FORBIDDEN');
    expectProblem(await call('GET', showUrl(show.showId), stranger), 403, 'FORBIDDEN');
    expectProblem(await call('GET', showUrl(theirs.showId), officer), 403, 'FORBIDDEN');
    expectProblem(await call('GET', showUrl('01890000-0000-7000-8000-000000000000'), lead), 404, 'NOT_FOUND');

    // Taking the role back blocks the next request; the session is the same.
    await db().delete(showParticipants).where(and(eq(showParticipants.showId, show.showId), eq(showParticipants.accountId, door.accountId)));
    expectProblem(await call('GET', showUrl(show.showId), door), 403, 'FORBIDDEN');
    const demoted = await call('PATCH', `/studio/clubs/${clubId}/members/${officer.accountId}`, lead, { role: 'MEMBER' });
    assert.equal(demoted.statusCode, 200, demoted.body);
    expectProblem(await call('GET', showUrl(show.showId), officer), 403, 'FORBIDDEN');
  });
});

test('the lead and the club\'s officers change the sent fields only; other show roles cannot change the show', async () => {
  await rolledBack(async () => {
    const lead = await staff('가람');
    const stage = await staff('나래');
    const officer = await staff('다온');
    const stranger = await staff('바깥');
    const clubId = await club(lead, stage, officer);
    await promote(clubId, lead, officer);
    await club(stranger);
    const show = await createShow(clubId, lead, { startsAt: '2027-03-14T19:00:00+09:00', venueName: '학생회관' });
    await grant(show.showId, clubId, stage, 'STAFF');

    const changed = await call('PATCH', showUrl(show.showId), lead, {
      name: '봄 정기공연',
      ticketingMode: 'NONE',
      venueGuide: '정문에서 오른쪽 건물 2층',
      accentColor: '#E5484D',
    });
    assert.equal(changed.statusCode, 200, changed.body);
    const body = changed.json() as StudioShow;
    assert.equal(body.name, '봄 정기공연');
    assert.equal(body.ticketingMode, 'NONE');
    assert.equal(body.venueGuide, '정문에서 오른쪽 건물 2층');
    assert.equal(body.accentColor, '#E5484D');
    // Fields not sent stay as they were.
    assert.equal(body.startsAt, '2027-03-14T10:00:00.000Z');
    assert.equal(body.venueName, '학생회관');
    assert.equal(body.status, 'DRAFT');
    assert.ok(body.updatedAt >= show.updatedAt);

    // null and an empty text clear a value; a draft may lose its date and venue.
    const cleared = await call('PATCH', showUrl(show.showId), lead, { venueGuide: '', startsAt: null, venueName: null });
    assert.equal(cleared.statusCode, 200, cleared.body);
    const clearedBody = cleared.json() as StudioShow;
    assert.deepEqual([clearedBody.venueGuide, clearedBody.startsAt, clearedBody.venueName], [null, null, null]);

    // An officer of the club changes the show without a show role.
    const byOfficer = await call('PATCH', showUrl(show.showId), officer, { notice: '입장은 30분 전부터' });
    assert.equal(byOfficer.statusCode, 200, byOfficer.body);
    assert.equal((byOfficer.json() as StudioShow).notice, '입장은 30분 전부터');

    expectProblem(await call('PATCH', showUrl(show.showId), stage, { name: '스태프가 바꾼 이름' }), 403, 'FORBIDDEN');
    expectProblem(await call('PATCH', showUrl(show.showId), stranger, { name: '다른 동아리가 바꾼 이름' }), 403, 'FORBIDDEN');
    expectProblem(await call('PATCH', showUrl(show.showId), lead, {}), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PATCH', showUrl(show.showId), lead, { accentColor: '#e5484d' }), 400, 'VALIDATION_FAILED');
    const [row] = await db().select({ name: shows.name }).from(shows).where(eq(shows.id, show.showId));
    assert.equal(row.name, '봄 정기공연');
  });
});

test('R10: after publishing the mode is locked and the date and venue stay; an ended show is not changed', async () => {
  await rolledBack(async () => {
    const lead = await staff('가람');
    const clubId = await club(lead);
    const show = await createShow(clubId, lead);
    await publish(show.showId);

    expectProblem(await call('PATCH', showUrl(show.showId), lead, { ticketingMode: 'NONE' }), 409, 'TICKETING_MODE_LOCKED');
    expectProblem(
      await call('PATCH', showUrl(show.showId), lead, { name: '같이 보낸 이름', ticketingMode: 'NONE' }),
      409,
      'TICKETING_MODE_LOCKED',
    );
    const noDate = expectProblem(await call('PATCH', showUrl(show.showId), lead, { startsAt: null }), 422, 'PUBLISH_REQUIREMENTS_MISSING');
    assert.deepEqual(noDate.missingFields, ['startsAt']);
    const noPlace = expectProblem(
      await call('PATCH', showUrl(show.showId), lead, { venueName: null, startsAt: null }),
      422,
      'PUBLISH_REQUIREMENTS_MISSING',
    );
    assert.deepEqual(noPlace.missingFields, ['startsAt', 'venueName']);
    const [kept] = await db().select().from(shows).where(eq(shows.id, show.showId));
    assert.equal(kept.ticketingMode, 'FREE_GENERAL_ADMISSION');
    assert.equal(kept.name, '정기공연');

    // Other fields still change, and sending the mode it already has is no change of mode.
    const renamed = await call('PATCH', showUrl(show.showId), lead, {
      name: '가을 정기공연',
      ticketingMode: 'FREE_GENERAL_ADMISSION',
      venueName: '소극장',
    });
    assert.equal(renamed.statusCode, 200, renamed.body);
    assert.equal((renamed.json() as StudioShow).status, 'PUBLISHED');

    // Decision 16: an end saved earlier than now ends the show from then on, and nothing changes after
    // it, a later end included. The status stays PUBLISHED; the phase says it has ended.
    const hour = 3600 * 1000;
    const startsAt = new Date(Date.now() - 3 * hour).toISOString();
    const endsAt = new Date(Date.now() - hour).toISOString();
    const early = await call('PATCH', showUrl(show.showId), lead, { startsAt, endsAt });
    assert.equal(early.statusCode, 200, early.body);
    assert.deepEqual([(early.json() as StudioShow).status, (early.json() as StudioShow).phase], ['PUBLISHED', 'ENDED']);
    for (const patch of [{ name: '끝난 뒤' }, { endsAt: new Date(Date.now() + hour).toISOString() }, { venueGuide: null }]) {
      const ended = expectProblem(await call('PATCH', showUrl(show.showId), lead, patch), 409, 'INVALID_SHOW_STATUS');
      assert.deepEqual([ended.showStatus, ended.showPhase], ['PUBLISHED', 'ENDED']);
    }
    const [row] = await db().select().from(shows).where(eq(shows.id, show.showId));
    assert.deepEqual([row.name, row.endsAt?.toISOString()], ['가을 정기공연', endsAt]);
    // Reading an ended show still works.
    const read = await call('GET', showUrl(show.showId), lead);
    assert.deepEqual([read.statusCode, (read.json() as StudioShow).phase], [200, 'ENDED']);
  });
});

test('D29: the venue location is set, changed and cleared, at most 100 characters, also after publishing', async () => {
  await rolledBack(async () => {
    const lead = await staff('가람');
    const clubId = await club(lead);
    const location = '스테이지대학교 학생회관 2층';
    // Spaces around it are dropped; making a show stores it.
    const show = await createShow(clubId, lead, { venueName: '대강당', venueLocation: `  ${location}  ` });
    assert.equal(show.venueLocation, location);
    const [row] = await db().select({ venueLocation: shows.venueLocation }).from(shows).where(eq(shows.id, show.showId));
    assert.equal(row.venueLocation, location);

    // 100 characters are taken, 101 are refused on the field.
    const long = '가'.repeat(100);
    const kept = await call('PATCH', showUrl(show.showId), lead, { venueLocation: long });
    assert.deepEqual([kept.statusCode, (kept.json() as StudioShow).venueLocation], [200, long]);
    for (const payload of [{ venueLocation: `${long}가` }, { venueLocation: 12 }]) {
      const refused = expectProblem(await call('PATCH', showUrl(show.showId), lead, payload), 400, 'VALIDATION_FAILED');
      assert.deepEqual((refused.errors as { field: string }[]).map((error) => error.field), ['venueLocation']);
    }
    const tooLong = { slug: `show-${hex()}`, name: '정기공연', ticketingMode: 'NONE', venueLocation: `${long}가` };
    expectProblem(await call('POST', showsUrl(clubId), lead, tooLong), 400, 'VALIDATION_FAILED');

    // It is not a publish requirement: a published show clears it with null or an empty string.
    await publish(show.showId);
    for (const venueLocation of ['', '   ', null]) {
      await db().update(shows).set({ venueLocation: location }).where(eq(shows.id, show.showId));
      const cleared = await call('PATCH', showUrl(show.showId), lead, { venueLocation });
      assert.deepEqual([cleared.statusCode, (cleared.json() as StudioShow).venueLocation], [200, null], JSON.stringify(venueLocation));
    }
  });
});

test('R48: the end comes after the start; one half sent alone is judged with the stored other', async () => {
  await rolledBack(async () => {
    const lead = await staff('가람');
    const clubId = await club(lead);
    const start = '2027-03-14T19:00:00+09:00';
    const end = '2027-03-14T21:00:00+09:00';
    const scheduleRefused = (response: Parameters<typeof expectProblem>[0]) => {
      const problem = expectProblem(response, 400, 'VALIDATION_FAILED');
      assert.deepEqual((problem.errors as { field: string }[]).map((error) => error.field), ['endsAt']);
    };

    // Making: the same instant (also written in Z) and an earlier end are refused, and nothing is made.
    for (const endsAt of [start, '2027-03-14T10:00:00Z', '2027-03-14T18:59:59+09:00']) {
      const payload = { slug: `show-${hex()}`, name: '정기공연', ticketingMode: 'NONE', startsAt: start, endsAt };
      scheduleRefused(await call('POST', showsUrl(clubId), lead, payload));
    }
    assert.deepEqual(await db().select({ id: shows.id }).from(shows).where(eq(shows.clubId, clubId)), []);
    // Offsets are kept as instants: the response is UTC, and a draft has no phase.
    const show = await createShow(clubId, lead, { startsAt: start, endsAt: end });
    assert.deepEqual([show.startsAt, show.endsAt, show.phase], ['2027-03-14T10:00:00.000Z', '2027-03-14T12:00:00.000Z', null]);

    // Changing: one half is compared with the stored other; both sent are compared with each other.
    scheduleRefused(await call('PATCH', showUrl(show.showId), lead, { startsAt: end }));
    scheduleRefused(await call('PATCH', showUrl(show.showId), lead, { endsAt: '2027-03-14T18:00:00+09:00' }));
    scheduleRefused(await call('PATCH', showUrl(show.showId), lead, { startsAt: end, endsAt: start }));
    scheduleRefused(await call('PATCH', showUrl(show.showId), lead, { name: '같이 보낸 이름', endsAt: start }));
    const [kept] = await db().select().from(shows).where(eq(shows.id, show.showId));
    assert.deepEqual(
      [kept.name, kept.startsAt?.toISOString(), kept.endsAt?.toISOString()],
      ['정기공연', '2027-03-14T10:00:00.000Z', '2027-03-14T12:00:00.000Z'],
    );
    // A later end, then a start moved inside it, are saved.
    const later = await call('PATCH', showUrl(show.showId), lead, { endsAt: '2027-03-14T22:30:00+09:00' });
    assert.equal(later.statusCode, 200, later.body);
    const moved = await call('PATCH', showUrl(show.showId), lead, { startsAt: '2027-03-14T22:00:00+09:00' });
    assert.equal(moved.statusCode, 200, moved.body);
    assert.deepEqual(
      [(moved.json() as StudioShow).startsAt, (moved.json() as StudioShow).endsAt],
      ['2027-03-14T13:00:00.000Z', '2027-03-14T13:30:00.000Z'],
    );
    // A draft may clear its end; a published show keeps it (R58, in test/db/show-page.test.ts).
    const cleared = await call('PATCH', showUrl(show.showId), lead, { endsAt: null });
    assert.deepEqual([cleared.statusCode, (cleared.json() as StudioShow).endsAt], [200, null]);
    // An end without an offset is refused like a start without one.
    const local = expectProblem(await call('PATCH', showUrl(show.showId), lead, { endsAt: '2027-03-14T23:00:00' }), 400, 'VALIDATION_FAILED');
    assert.deepEqual((local.errors as { field: string }[]).map((error) => error.field), ['endsAt']);
  });
});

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

const statuses = (responses: { statusCode: number }[]) =>
  responses.map((response) => response.statusCode).sort((a, b) => a - b);

// R3 from the consistency queries in docs/architecture/erd.md, and the cue sheet root every show is
// made with, for the clubs this file made.
async function showsMissingLeadOrCueSheet(clubIds: string[]) {
  const result = await db().execute<{ id: string }>(sql`
    SELECT s.id
    FROM shows AS s
    WHERE s.club_id IN ${clubIds}
      AND (NOT EXISTS (SELECT 1 FROM show_participants AS p WHERE p.show_id = s.id AND p.role = 'LEAD')
        OR NOT EXISTS (SELECT 1 FROM cue_sheets AS c WHERE c.show_id = s.id))`);
  return result.rows;
}

// Waits until at least one backend of this database is blocked on a lock. Inside a transaction
// pg_stat_activity keeps its first snapshot, so a request's own transaction polls through another one.
async function someoneWaitsOnLock(executor: Pick<ReturnType<typeof db>, 'execute'> = db()) {
  for (let i = 0; i < 100; i++) {
    const result = await executor.execute<{ waiting: number }>(sql`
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

test('R8: two shows asking for one slug in a club at once make one show, with one cue sheet and one lead', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('가람');
  const clubId = await committedClub(president);
  const slug = `race-${hex()}`;
  const responses = await Promise.all([
    call('POST', showsUrl(clubId), president, { slug, name: '정기공연', ticketingMode: 'NONE' }),
    call('POST', showsUrl(clubId), president, { slug, name: '정기공연', ticketingMode: 'NONE' }),
  ]);
  assert.deepEqual(statuses(responses), [201, 409]);
  const rows = await db().select({ id: shows.id }).from(shows).where(and(eq(shows.clubId, clubId), eq(shows.slug, slug)));
  assert.equal(rows.length, 1);
  assert.equal((await staffOf(rows[0].id)).length, 1);
  assert.deepEqual(await showsMissingLeadOrCueSheet([clubId]), []);
});

test('R10: a mode change waiting behind a publish sees the show published and is refused', async (t) => {
  t.after(removeCommitted);
  const lead = await committedStaff('가람');
  const clubId = await committedClub(lead);
  const show = await createShow(clubId, lead);

  const commit = await hold(() => publish(show.showId));
  const change = call('PATCH', showUrl(show.showId), lead, { ticketingMode: 'NONE' });
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await change, 409, 'TICKETING_MODE_LOCKED');
  const [row] = await db().select().from(shows).where(eq(shows.id, show.showId));
  assert.deepEqual([row.status, row.ticketingMode], ['PUBLISHED', 'FREE_GENERAL_ADMISSION']);
});

test('R48: a start and an end changed at once never cross; the later change is judged on the saved one', async (t) => {
  t.after(removeCommitted);
  const lead = await committedStaff('가람');
  const clubId = await committedClub(lead);
  // 19:00–21:00. Each change alone is fine: a start at 20:30, an end at 20:00. Both would cross.
  const show = await createShow(clubId, lead, { startsAt: '2027-03-14T19:00:00+09:00', endsAt: '2027-03-14T21:00:00+09:00' });
  for (let round = 0; round < 5; round++) {
    await db().update(shows).set({ startsAt: new Date('2027-03-14T10:00:00Z'), endsAt: new Date('2027-03-14T12:00:00Z') }).where(eq(shows.id, show.showId));
    const responses = await Promise.all([
      call('PATCH', showUrl(show.showId), lead, { startsAt: '2027-03-14T20:30:00+09:00' }),
      call('PATCH', showUrl(show.showId), lead, { endsAt: '2027-03-14T20:00:00+09:00' }),
    ]);
    // One is saved; the other is 400 on endsAt, not a 500 from shows_ends_at_check.
    assert.deepEqual(statuses(responses), [200, 400], responses.map((response) => response.body).join('\n'));
    const [row] = await db().select().from(shows).where(eq(shows.id, show.showId));
    assert.ok(row.endsAt! > row.startsAt!, `round ${round}: ${row.startsAt?.toISOString()} – ${row.endsAt?.toISOString()}`);
  }
});

test('R48: a schedule another request fixes right after a refused update still answers 400, never 500', async (t) => {
  t.after(removeCommitted);
  const lead = await committedStaff('가람');
  const clubId = await committedClub(lead);
  // 19:00–21:00. Moving the start to 21:30 is refused; an end moved to 22:00 meanwhile would allow it.
  const show = await createShow(clubId, lead, { startsAt: '2027-03-14T19:00:00+09:00', endsAt: '2027-03-14T21:00:00+09:00' });
  const repository = app.get(ShowRepository);
  const update = repository.update;
  t.after(() => {
    repository.update = update;
  });
  let other: Promise<unknown> | undefined;
  repository.update = async function (...args) {
    const row = await update.apply(this, args);
    if (!row && !other) {
      other = outside.db!.update(shows).set({ endsAt: new Date('2027-03-14T13:00:00Z') }).where(eq(shows.id, show.showId));
      // Either it lands before the reason is read, or it waits on this request's lock.
      await Promise.race([other, someoneWaitsOnLock(outside.db!)]);
    }
    return row;
  };
  const refused = await call('PATCH', showUrl(show.showId), lead, { startsAt: '2027-03-14T21:30:00+09:00' });
  repository.update = update;
  await other;
  const problem = expectProblem(refused, 400, 'VALIDATION_FAILED');
  assert.deepEqual((problem.errors as { field: string }[]).map((error) => error.field), ['endsAt']);
  const [row] = await db().select().from(shows).where(eq(shows.id, show.showId));
  assert.deepEqual([row.startsAt?.toISOString(), row.endsAt?.toISOString()], ['2027-03-14T10:00:00.000Z', '2027-03-14T13:00:00.000Z']);
});

test('decision 16: a change waiting behind an end saved as past sees the show ended and is refused', async (t) => {
  t.after(removeCommitted);
  const lead = await committedStaff('가람');
  const clubId = await committedClub(lead);
  const show = await createShow(clubId, lead);
  await publish(show.showId);
  const hour = 3600 * 1000;
  const commit = await hold(async () => {
    await db()
      .update(shows)
      .set({ startsAt: new Date(Date.now() - 3 * hour), endsAt: new Date(Date.now() - hour) })
      .where(eq(shows.id, show.showId));
  });
  const change = call('PATCH', showUrl(show.showId), lead, { name: '늦은 수정' });
  await someoneWaitsOnLock();
  await commit();
  const ended = expectProblem(await change, 409, 'INVALID_SHOW_STATUS');
  assert.deepEqual([ended.showStatus, ended.showPhase], ['PUBLISHED', 'ENDED']);
  const [row] = await db().select().from(shows).where(eq(shows.id, show.showId));
  assert.equal(row.name, '정기공연');
});

const handOverUrl = (clubId: string, accountId: string) => `/studio/clubs/${clubId}/members/${accountId}/hand-over`;

test('D9, R38: a show made while its maker hands over the president waits, then is refused', async (t) => {
  t.after(removeCommitted);
  const owner = await committedStaff('가람');
  const next = await committedStaff('나래');
  const clubId = await committedClub(owner, next);
  await promote(clubId, owner, next);
  const slug = `handed-${hex()}`;

  const commit = await hold(() => app.get(AuthFacade).handOver(clubId, owner.accountId, next.accountId).then(() => undefined));
  const create = call('POST', showsUrl(clubId), owner, { slug, name: '정기공연', ticketingMode: 'NONE' });
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await create, 403, 'FORBIDDEN');
  assert.equal((await db().select().from(shows).where(and(eq(shows.clubId, clubId), eq(shows.slug, slug)))).length, 0);
});

test('R3: a hand-over waiting behind a show it makes goes through, and the show keeps its lead', async (t) => {
  t.after(removeCommitted);
  const owner = await committedStaff('가람');
  const next = await committedStaff('나래');
  const clubId = await committedClub(owner, next);
  await promote(clubId, owner, next);

  let showId = '';
  const commit = await hold(async () => {
    const show = await app.get(ShowService).create(clubId, owner.accountId, {
      slug: `kept-${hex()}`,
      name: '정기공연',
      ticketingMode: 'NONE',
      startsAt: null,
      endsAt: null,
      venueName: null,
      venueLocation: null,
    }, null);
    showId = show.showId;
  });
  const handOver = call('POST', handOverUrl(clubId, next.accountId), owner);
  await someoneWaitsOnLock();
  await commit();
  assert.equal((await handOver).statusCode, 200);
  // The lead of a show changes only in UC-05; a hand-over leaves it.
  assert.deepEqual(await staffOf(showId), [`${owner.accountId}:LEAD`]);
});

test('making a show and handing over at once: the show is made before the hand-over or refused after it', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const owner = await committedStaff('가람');
    const next = await committedStaff('나래');
    const clubId = await committedClub(owner, next);
    await promote(clubId, owner, next);
    const [create, handOver] = await Promise.all([
      call('POST', showsUrl(clubId), owner, { slug: `round-${hex()}`, name: '정기공연', ticketingMode: 'NONE' }),
      call('POST', handOverUrl(clubId, next.accountId), owner),
    ]);
    const outcome = `${create.statusCode} ${handOver.statusCode}`;
    assert.ok(outcome === '201 200' || outcome === '403 200', `round ${round}: ${outcome} ${create.body} ${handOver.body}`);
    const roles = await db().select().from(showParticipants).where(eq(showParticipants.accountId, owner.accountId));
    assert.equal(roles.length, create.statusCode === 201 ? 1 : 0, `round ${round}`);
  }
  assert.deepEqual(await showsMissingLeadOrCueSheet(made.clubs), []);
});
