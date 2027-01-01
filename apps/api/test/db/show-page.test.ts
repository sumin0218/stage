// UC-07 and UC-22 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the show
// page preview, publishing and its readiness (R9, R10, R58, D41) and the audience show page. Most
// tests run inside one run() that ends by throwing, so nothing is left behind. Races need committed rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import {
  accounts,
  accountSessions,
  appearances,
  artists,
  clubMembers,
  clubs,
  cueSheets,
  inventories,
  segments,
  showParticipants,
  shows,
  ticketAllocations,
} from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';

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

// An account with an open session; sign-up and login are UC-01's tests.
async function staff(name: string): Promise<Staff> {
  const email = `uc07-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row.id, email, token };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

const showUrl = (showId: string) => `/studio/shows/${showId}`;
const previewUrl = (showId: string) => `/studio/shows/${showId}/preview`;
const publishUrl = (showId: string) => `/studio/shows/${showId}/publish`;
const roleUrl = (showId: string, who: Staff, role: string) => `/studio/shows/${showId}/participants/${who.accountId}/roles/${role}`;

// A club whose president is owner, with the other accounts as members, as an approved application
// leaves it (D13).
async function club(owner: Staff, ...members: Staff[]) {
  const [row] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc07-${hex()}`, name: '랩인' }).returning({ clubId: clubs.id });
  await db().insert(clubMembers).values({ clubId: row.clubId, accountId: owner.accountId, role: 'PRESIDENT' });
  for (const member of members) {
    const added = await call('POST', `/studio/clubs/${row.clubId}/members`, owner, { email: member.email });
    assert.equal(added.statusCode, 201, added.body);
  }
  return row.clubId;
}

async function promote(clubId: string, president: Staff, who: Staff) {
  const response = await call('PATCH', `/studio/clubs/${clubId}/members/${who.accountId}`, president, { role: 'OFFICER' });
  assert.equal(response.statusCode, 200, response.body);
}

const ready = { startsAt: '2027-03-14T19:00:00+09:00', endsAt: '2027-03-14T21:00:00+09:00', venueName: '학생회관 대강당' };
// The rest of what publishing needs (R58): the page texts, written after the draft is saved (D40), and
// for a show with free tickets a capacity and a booking opening (UC-08).
const pageTexts = { description: '봄을 여는 무대', venueGuide: '정문에서 오른쪽', notice: '음식물 반입 금지' };
const opensAt = '2027-03-01T12:00:00+09:00';
const inventory = (capacity: number, bookingOpensAt: string | null) => ({
  capacity,
  bookingOpensAt,
  allocations: [
    { ticketType: 'GENERAL', allocation: capacity },
    { ticketType: 'PERFORMER_INVITE', allocation: 0 },
    { ticketType: 'GUEST_INVITE', allocation: 0 },
    { ticketType: 'WALK_IN', allocation: 0 },
  ],
  inviteQuotas: [],
});
const inventoryUrl = (showId: string) => `/studio/shows/${showId}/inventory`;

async function createShow(clubId: string, president: Staff, values: object = ready) {
  const response = await call('POST', `/studio/clubs/${clubId}/shows`, president, {
    slug: `show-${hex()}`,
    name: '봄 정기공연',
    ticketingMode: 'FREE_GENERAL_ADMISSION',
    ...values,
  });
  assert.equal(response.statusCode, 201, response.body);
  return (response.json() as { showId: string }).showId;
}

// A draft that meets every publish condition: made with the schedule and the venue, then given the page
// texts and, unless it has no tickets, its booking.
async function readyShow(clubId: string, president: Staff, values: { ticketingMode?: string; leadAccountId?: string } = {}) {
  const showId = await createShow(clubId, president, { ...ready, ...values });
  const page = await call('PATCH', showUrl(showId), president, pageTexts);
  assert.equal(page.statusCode, 200, page.body);
  if (values.ticketingMode !== 'NONE') {
    const saved = await call('PUT', inventoryUrl(showId), president, inventory(120, opensAt));
    assert.equal(saved.statusCode, 200, saved.body);
  }
  return showId;
}

interface ReadinessBody {
  items: { key: string; done: boolean; missingFields: string[] }[];
  remaining: number;
  next: string | null;
}

async function readinessOf(showId: string, who: Staff): Promise<ReadinessBody> {
  const response = await call('GET', showUrl(showId), who);
  assert.equal(response.statusCode, 200, response.body);
  return (response.json() as { readiness: ReadinessBody }).readiness;
}

async function give(showId: string, president: Staff, who: Staff, role: 'STAFF' | 'ARTIST') {
  assert.equal((await call('PUT', roleUrl(showId, who, role), president)).statusCode, 204);
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

async function showRow(showId: string) {
  const [row] = await db().select().from(shows).where(eq(shows.id, showId));
  return row;
}

test('UC-07: the lead publishes a draft that meets the conditions; booking stays closed and the mode is fixed', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const clubId = await club(president);
    const showId = await readyShow(clubId, president);

    const response = await call('POST', publishUrl(showId), president);
    assert.equal(response.statusCode, 200, response.body);
    const show = response.json() as { status: string; publishedAt: string | null; ticketingMode: string };
    assert.equal(show.status, 'PUBLISHED');
    assert.ok(show.publishedAt);
    const row = await showRow(showId);
    assert.equal(row.publishedAt?.toISOString(), show.publishedAt);

    // Booking does not open with publishing: UC-24 opens it.
    const page = (await call('GET', previewUrl(showId), president)).json() as { status: string; booking: unknown };
    assert.deepEqual([page.status, page.booking], ['PUBLISHED', { status: 'NOT_OPEN', opensAt: null }]);
    // A published show has every item done.
    assert.deepEqual(await readinessOf(showId, president), {
      items: ['BASIC', 'SCHEDULE', 'DESCRIPTION', 'GUIDE', 'BOOKING'].map((key) => ({ key, done: true, missingFields: [] })),
      remaining: 0,
      next: null,
    });

    // R9: publishing again is refused, and the first publishing time stays.
    const again = expectProblem(await call('POST', publishUrl(showId), president), 409, 'INVALID_SHOW_STATUS');
    assert.equal(again.showStatus, 'PUBLISHED');
    assert.equal((await showRow(showId)).publishedAt?.toISOString(), show.publishedAt);
    // R10: the mode is fixed from here.
    expectProblem(await call('PATCH', showUrl(showId), president, { ticketingMode: 'NONE' }), 409, 'TICKETING_MODE_LOCKED');

    // R58: a published show keeps what publishing needed. Clearing one names it; the rest may change.
    for (const field of ['endsAt', 'description', 'venueGuide', 'notice']) {
      const cleared = expectProblem(await call('PATCH', showUrl(showId), president, { [field]: null }), 422, 'PUBLISH_REQUIREMENTS_MISSING');
      assert.deepEqual(cleared.missingFields, [field]);
    }
    const blank = expectProblem(await call('PATCH', showUrl(showId), president, { notice: '   ', venueGuide: '' }), 422, 'PUBLISH_REQUIREMENTS_MISSING');
    assert.deepEqual(blank.missingFields, ['venueGuide', 'notice']);
    assert.equal((await call('PATCH', showUrl(showId), president, { description: '새 소개', venueLocation: null })).statusCode, 200);
    // The booking too: a capacity of none or no opening is refused, a new capacity is saved.
    const none = expectProblem(await call('PUT', inventoryUrl(showId), president, inventory(0, opensAt)), 422, 'PUBLISH_REQUIREMENTS_MISSING');
    assert.deepEqual(none.missingFields, ['capacity']);
    const closed = expectProblem(await call('PUT', inventoryUrl(showId), president, inventory(150, null)), 422, 'PUBLISH_REQUIREMENTS_MISSING');
    assert.deepEqual(closed.missingFields, ['bookingOpensAt']);
    assert.equal((await call('PUT', inventoryUrl(showId), president, inventory(150, opensAt))).statusCode, 200);
    const [kept] = await db().select().from(inventories).where(eq(inventories.showId, showId));
    assert.deepEqual([kept.capacity, kept.bookingOpensAt?.toISOString()], [150, new Date(opensAt).toISOString()]);
    const changed = await showRow(showId);
    assert.deepEqual(
      [changed.description, changed.venueGuide, changed.notice, changed.venueLocation],
      ['새 소개', pageTexts.venueGuide, pageTexts.notice, null],
    );
  });
});

test('R58: a draft missing a publish value is 422 with every missing field and stays a draft; readiness says the same', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const clubId = await club(president);
    const showId = await createShow(clubId, president, {});
    const publishRefused = async (...missingFields: string[]) => {
      const refused = expectProblem(await call('POST', publishUrl(showId), president), 422, 'PUBLISH_REQUIREMENTS_MISSING');
      assert.deepEqual(refused.missingFields, missingFields);
      const readiness = await readinessOf(showId, president);
      assert.deepEqual(readiness.items.flatMap((item) => item.missingFields), missingFields);
      return readiness;
    };

    // Everything but the name and the address, the show's values first and then its booking.
    const empty = await publishRefused('startsAt', 'endsAt', 'venueName', 'description', 'venueGuide', 'notice', 'capacity', 'bookingOpensAt');
    assert.deepEqual(
      empty.items.map((item) => [item.key, item.done]),
      [['BASIC', true], ['SCHEDULE', false], ['DESCRIPTION', false], ['GUIDE', false], ['BOOKING', false]],
    );
    assert.deepEqual([empty.remaining, empty.next], [4, 'SCHEDULE']);
    assert.equal((await call('PATCH', showUrl(showId), president, ready)).statusCode, 200);
    const page = await publishRefused('description', 'venueGuide', 'notice', 'capacity', 'bookingOpensAt');
    assert.deepEqual([page.remaining, page.next], [3, 'DESCRIPTION']);
    assert.equal((await call('PATCH', showUrl(showId), president, { description: pageTexts.description, notice: pageTexts.notice })).statusCode, 200);
    await publishRefused('venueGuide', 'capacity', 'bookingOpensAt');
    assert.equal((await call('PATCH', showUrl(showId), president, { venueGuide: pageTexts.venueGuide })).statusCode, 200);
    // A booking with no capacity or no opening is not ready, though it is saved on a draft.
    assert.equal((await call('PUT', inventoryUrl(showId), president, inventory(0, null))).statusCode, 200);
    await publishRefused('capacity', 'bookingOpensAt');
    assert.equal((await call('PUT', inventoryUrl(showId), president, inventory(120, null))).statusCode, 200);
    const booking = await publishRefused('bookingOpensAt');
    assert.deepEqual([booking.remaining, booking.next], [1, 'BOOKING']);
    const row = await showRow(showId);
    assert.deepEqual([row.status, row.publishedAt], ['DRAFT', null]);

    assert.equal((await call('PUT', inventoryUrl(showId), president, inventory(120, opensAt))).statusCode, 200);
    assert.deepEqual(await readinessOf(showId, president).then((r) => [r.remaining, r.next]), [0, null]);
    assert.equal((await call('POST', publishUrl(showId), president)).statusCode, 200);

    // A show without tickets needs no booking: its item is done from the start.
    const noTickets = await createShow(clubId, president, { ...ready, ticketingMode: 'NONE' });
    const texts = await readinessOf(noTickets, president);
    assert.deepEqual(texts.items.find((item) => item.key === 'BOOKING'), { key: 'BOOKING', done: true, missingFields: [] });
    assert.deepEqual([texts.remaining, texts.next], [2, 'DESCRIPTION']);
    assert.equal((await call('PATCH', showUrl(noTickets), president, pageTexts)).statusCode, 200);
    assert.equal((await call('POST', publishUrl(noTickets), president)).statusCode, 200);
  });
});

test('the lead and the club\'s officers publish; staff, artists and members are 403 before any rule; an unknown show is 404', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const officer = await staff('임원진');
    const lead = await staff('공연 대표');
    const crew = await staff('스태프');
    const artist = await staff('아티스트');
    const member = await staff('부원');
    const clubId = await club(president, officer, lead, crew, artist, member);
    await promote(clubId, president, officer);

    // An unfinished show tells who may publish before it tells what is missing.
    const unfinished = await createShow(clubId, president, {});
    await give(unfinished, president, crew, 'STAFF');
    await give(unfinished, president, artist, 'ARTIST');
    for (const who of [crew, artist, member]) {
      expectProblem(await call('POST', publishUrl(unfinished), who), 403, 'FORBIDDEN');
    }
    expectProblem(await call('POST', publishUrl(unfinished), officer), 422, 'PUBLISH_REQUIREMENTS_MISSING');

    const byOfficer = await readyShow(clubId, president);
    assert.equal((await call('POST', publishUrl(byOfficer), officer)).statusCode, 200);
    // A lead who is not an officer cannot read the inventory (UC-08) but sees whether the booking is
    // ready, as publishing judges it.
    const byLead = await readyShow(clubId, president, { leadAccountId: lead.accountId });
    expectProblem(await call('GET', inventoryUrl(byLead), lead), 403, 'FORBIDDEN');
    assert.deepEqual((await readinessOf(byLead, lead)).items.at(-1), { key: 'BOOKING', done: true, missingFields: [] });
    assert.equal((await call('POST', publishUrl(byLead), lead)).statusCode, 200);

    expectProblem(await call('POST', publishUrl('00000000-0000-7000-8000-000000000000'), president), 404, 'NOT_FOUND');
    expectProblem(await call('POST', publishUrl('not-a-uuid'), president), 400, 'VALIDATION_FAILED');
  });
});

// ShowPage in openapi.yaml: ShowSummary and the page fields, nothing else.
const pageKeys = [
  'accentColor',
  'booking',
  'clubGenre',
  'clubName',
  'clubSlug',
  'description',
  'endsAt',
  'name',
  'notice',
  'performers',
  'phase',
  'photoUrls',
  'posterUrl',
  'setlist',
  'showId',
  'slug',
  'startsAt',
  'status',
  'theme',
  'ticketingMode',
  'venueGuide',
  'venueLocation',
  'venueName',
];

interface Page {
  [key: string]: unknown;
  setlist: { [key: string]: unknown; artists: Record<string, unknown>[] }[];
  performers: Record<string, unknown>[];
}

test('UC-07 step 2: the preview is the audience page, with nothing staff-only, for participants and officers', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const officer = await staff('임원진');
    const crew = await staff('스태프');
    const artist = await staff('아티스트');
    const legacy = await staff('예전 아티스트');
    const member = await staff('부원');
    const clubId = await club(president, officer, crew, artist, legacy, member);
    await promote(clubId, president, officer);
    const showId = await createShow(clubId, president);
    await give(showId, president, crew, 'STAFF');
    // A stored artist role still counts until #153; the lineup gives it to `artist` below (decision 18).
    await give(showId, president, legacy, 'ARTIST');
    const page = {
      venueLocation: '스테이지대학교 학생회관 2층',
      venueGuide: '정문에서 오른쪽',
      theme: 'UNDERGROUND',
      accentColor: '#FF4D8D',
      description: '봄을 여는 무대',
      notice: '음식물 반입 금지',
    };
    assert.equal((await call('PATCH', showUrl(showId), president, page)).statusCode, 200);

    // Segments are made with the cue sheet (UC-10); the rows are put in directly with every staff-only
    // field filled, to show none of them comes out.
    const secret = `운영진만-${hex()}`;
    const [sky, nare, offLineup] = await db()
      .insert(artists)
      .values([
        { clubId, slug: `sky-${hex()}`, name: '하늘', tagline: '재즈 밴드', photoKey: `photo-${secret}`, photoPublicConsent: false, bio: '소개 공개', bioPublicConsent: true },
        { clubId, accountId: artist.accountId, slug: `nare-${hex()}`, name: '나래', photoKey: `photo-${secret}`, photoPublicConsent: true, bio: secret, bioPublicConsent: false },
        // On a segment but not in the lineup: the setlist names it, the performers do not.
        { clubId, slug: `cast-${hex()}`, name: '가람' },
      ])
      .returning({ id: artists.id });
    // The lineup is nare then sky, so nare's linked account holds the artist role (decision 18).
    for (const artistId of [nare.id, sky.id]) {
      assert.equal((await call('PUT', `/studio/shows/${showId}/artists/${artistId}`, officer)).statusCode, 200);
    }
    const otherClubId = await club(await staff('다른 대표'));
    const [stranger] = await db()
      .insert(artists)
      .values({ clubId: otherClubId, slug: `x-${hex()}`, name: '다른 동아리', bio: secret, bioPublicConsent: true })
      .returning({ id: artists.id });
    const staffOnly = {
      micCount: 3,
      soundFileName: `${secret}.wav`,
      lightingRequest: secret,
      changeoverNote: secret,
      staffNote: secret,
      performerReady: true,
    };
    const [first, skipped, last] = await db()
      .insert(segments)
      .values([
        { showId, position: 1, title: '오프닝', expectedDuration: 600, changeoverDuration: 120, rehearsalPosition: 2, ...staffOnly },
        { showId, position: 2, title: '빠진 무대', expectedDuration: 900, status: 'SKIPPED', ...staffOnly },
        { showId, position: 3, title: '앙코르', expectedDuration: 300, rehearsalPosition: 1, ...staffOnly },
      ])
      .returning({ id: segments.id });
    await db()
      .insert(appearances)
      .values([
        { segmentId: first.id, artistId: nare.id },
        { segmentId: first.id, artistId: sky.id },
        { segmentId: last.id, artistId: sky.id },
        { segmentId: last.id, artistId: offLineup.id },
        // An appearance by another club's artist is not this club's to show.
        { segmentId: last.id, artistId: stranger.id },
      ]);

    for (const who of [president, officer, crew, artist, legacy]) {
      assert.equal((await call('GET', previewUrl(showId), who)).statusCode, 200);
    }
    expectProblem(await call('GET', previewUrl(showId), member), 403, 'FORBIDDEN');
    expectProblem(await call('GET', previewUrl('00000000-0000-7000-8000-000000000000'), president), 404, 'NOT_FOUND');

    const response = await call('GET', previewUrl(showId), artist);
    const body = response.json() as Page;
    assert.deepEqual(Object.keys(body).sort(), pageKeys);
    assert.ok(!response.body.includes(secret), 'no staff-only text, unconsented photo or bio');
    for (const who of [president, officer, crew, artist, legacy, member]) assert.ok(!response.body.includes(who.email));
    const [clubRow] = await db().select().from(clubs).where(eq(clubs.id, clubId));
    assert.deepEqual(
      { ...body, setlist: [], performers: [] },
      {
        showId,
        clubSlug: clubRow.slug,
        clubName: '랩인',
        // D34: the show has no genre of its own and shows its club's.
        clubGenre: 'HIP_HOP',
        slug: body.slug,
        name: '봄 정기공연',
        status: 'DRAFT',
        startsAt: '2027-03-14T10:00:00.000Z',
        // A draft has no phase (R49).
        endsAt: '2027-03-14T12:00:00.000Z',
        phase: null,
        venueName: '학생회관 대강당',
        posterUrl: null,
        ticketingMode: 'FREE_GENERAL_ADMISSION',
        booking: { status: 'NOT_OPEN', opensAt: null },
        ...page,
        // No show photos yet (D35): an empty list, and the page hides the section.
        photoUrls: [],
        setlist: [],
        performers: [],
      },
    );
    assert.deepEqual(body.setlist, [
      {
        segmentId: first.id,
        position: 1,
        title: '오프닝',
        artists: [
          { artistId: nare.id, slug: body.performers[0]!.slug, name: '나래' },
          { artistId: sky.id, slug: body.performers[1]!.slug, name: '하늘' },
        ],
        status: 'SCHEDULED',
        plannedStartAt: '2027-03-14T10:00:00.000Z',
      },
      { segmentId: skipped.id, position: 2, title: '빠진 무대', artists: [], status: 'SKIPPED', plannedStartAt: null },
      {
        segmentId: last.id,
        position: 3,
        title: '앙코르',
        artists: [
          { artistId: offLineup.id, slug: body.setlist[2]!.artists[0]!.slug, name: '가람' },
          { artistId: sky.id, slug: body.performers[1]!.slug, name: '하늘' },
        ],
        status: 'SCHEDULED',
        // The skipped segment takes no time: 10 minutes and a 2 minute changeover after the opening.
        plannedStartAt: '2027-03-14T10:12:00.000Z',
      },
    ]);
    // The performers are the lineup by name (D27, D33), never the linked account. Photos come with
    // uploads (#29); a bio only with consent; the tagline without (decision 19).
    assert.deepEqual(Object.keys(body.performers[0]!).sort(), ['artistId', 'bio', 'name', 'photoUrl', 'slug', 'tagline']);
    assert.deepEqual(
      body.performers.map(({ artistId, name, tagline, photoUrl, bio }) => ({ artistId, name, tagline, photoUrl, bio })),
      [
        { artistId: nare.id, name: '나래', tagline: null, photoUrl: null, bio: null },
        { artistId: sky.id, name: '하늘', tagline: '재즈 밴드', photoUrl: null, bio: '소개 공개' },
      ],
    );

    // A show without booking says nothing about it.
    const noBooking = await createShow(clubId, president, { ticketingMode: 'NONE' });
    const empty = (await call('GET', previewUrl(noBooking), president)).json() as Page;
    assert.deepEqual([empty.booking, empty.setlist, empty.performers, empty.startsAt], [null, [], [], null]);
  });
});

const pageUrl = (clubSlug: string, showSlug: string) => `/public/clubs/${clubSlug}/shows/${showSlug}`;
// An audience request: no session, no account.
const anonymous = (url: string) => app.inject({ method: 'GET', url });

test('UC-22: a published show opens by its address without a session; a draft or an address naming nothing is NOT_FOUND', async () => {
  await rolledBack(async () => {
    const president = await staff('손수민');
    const clubId = await club(president);
    const showId = await readyShow(clubId, president);
    const [{ clubSlug }] = await db().select({ clubSlug: clubs.slug }).from(clubs).where(eq(clubs.id, clubId));
    const { slug: showSlug } = await showRow(showId);
    const secret = `운영진만-${hex()}`;
    await db().insert(segments).values({ showId, position: 1, title: '오프닝', expectedDuration: 600, staffNote: secret, soundFileName: secret });

    // A draft answers like an address that names nothing.
    const draft = await anonymous(pageUrl(clubSlug, showSlug));
    const missing = await anonymous(pageUrl(clubSlug, 'no-such-show'));
    for (const response of [draft, missing]) expectProblem(response, 404, 'NOT_FOUND');
    assert.deepEqual(draft.json(), missing.json());

    assert.equal((await call('POST', publishUrl(showId), president)).statusCode, 200);
    const opened = await anonymous(pageUrl(clubSlug, showSlug));
    assert.equal(opened.statusCode, 200, opened.body);
    const page = opened.json() as Page;
    assert.deepEqual(Object.keys(page).sort(), pageKeys);
    assert.ok(!opened.body.includes(secret), 'no staff-only field');
    assert.ok(!opened.body.includes(president.email));
    // The page is the preview, so what was previewed is what went public (UC-07 step 2).
    assert.deepEqual(page, (await call('GET', previewUrl(showId), president)).json());
    assert.deepEqual([page.status, page.booking, page.setlist[0]?.title], [
      'PUBLISHED',
      { status: 'NOT_OPEN', opensAt: null },
      '오프닝',
    ]);

    // The slug is one per club (R8): the same show slug under another club names nothing.
    const otherClubId = await club(await staff('다른 대표'));
    const [{ otherSlug }] = await db().select({ otherSlug: clubs.slug }).from(clubs).where(eq(clubs.id, otherClubId));
    for (const url of [
      pageUrl(otherSlug, showSlug),
      pageUrl('no-such-club', showSlug),
      // Not slugs: answered without a query, as 404 like any other address.
      pageUrl(clubSlug.toUpperCase(), showSlug),
      pageUrl(clubSlug, 'a%00b'),
      pageUrl(clubSlug, '-'.repeat(61)),
    ]) {
      const response = await anonymous(url);
      expectProblem(response, 404, 'NOT_FOUND');
      assert.deepEqual(Object.keys(response.json() as object).sort(), ['code', 'status', 'title'], url);
    }

    // R49: the phase follows the schedule by the API's clock, and the page reads it again on every
    // request. Booking closes when the show ends, and an ended show still opens.
    const phaseNow = async () => {
      const response = await anonymous(pageUrl(clubSlug, showSlug));
      assert.equal(response.statusCode, 200, response.body);
      const body = response.json() as Page;
      return [body.status, body.phase, body.booking];
    };
    const notOpen = { status: 'NOT_OPEN', opensAt: null };
    await db().update(shows).set({ startsAt: sql`now() + interval '1 hour'`, endsAt: sql`now() + interval '3 hours'` }).where(eq(shows.id, showId));
    assert.deepEqual(await phaseNow(), ['PUBLISHED', 'SCHEDULED', notOpen]);
    await db().update(shows).set({ startsAt: sql`now() - interval '1 hour'` }).where(eq(shows.id, showId));
    assert.deepEqual(await phaseNow(), ['PUBLISHED', 'IN_PROGRESS', notOpen]);
    await db().update(shows).set({ startsAt: sql`now() - interval '3 hours'`, endsAt: sql`now() - interval '1 hour'` }).where(eq(shows.id, showId));
    assert.deepEqual(await phaseNow(), ['PUBLISHED', 'ENDED', { status: 'CLOSED', opensAt: null }]);
    // A published show always has an end now (decision 15, R58), so every published show ends.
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
    if (showIds.length > 0) {
      await db().delete(cueSheets).where(inArray(cueSheets.showId, showIds));
      await db().delete(ticketAllocations).where(inArray(ticketAllocations.showId, showIds));
      await db().delete(inventories).where(inArray(inventories.showId, showIds));
    }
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
// is called.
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

test('R9: two publishes at once publish the show once; the other is 409', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('가람');
  const officer = await committedStaff('나래');
  const clubId = await committedClub(president, officer);
  await promote(clubId, president, officer);
  const showId = await readyShow(clubId, president);

  const responses = await Promise.all([call('POST', publishUrl(showId), president), call('POST', publishUrl(showId), officer)]);
  assert.deepEqual(responses.map((response) => response.statusCode).sort(), [200, 409]);
  const published = responses.find((response) => response.statusCode === 200)!.json() as { publishedAt: string };
  const row = await showRow(showId);
  assert.deepEqual([row.status, row.publishedAt?.toISOString()], ['PUBLISHED', published.publishedAt]);
});

test('R9: a publish waiting behind a change that clears the date sees the change and is 422', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('가람');
  const clubId = await committedClub(president);
  const showId = await readyShow(clubId, president);

  const commit = await hold(async () => {
    await db().update(shows).set({ startsAt: null }).where(eq(shows.id, showId));
  });
  const publishing = call('POST', publishUrl(showId), president);
  await someoneWaitsOnLock();
  await commit();
  const refused = expectProblem(await publishing, 422, 'PUBLISH_REQUIREMENTS_MISSING');
  assert.deepEqual(refused.missingFields, ['startsAt']);
  const row = await showRow(showId);
  assert.deepEqual([row.status, row.startsAt, row.publishedAt], ['DRAFT', null, null]);
});

async function inventoryRow(showId: string) {
  const [row] = await db().select().from(inventories).where(eq(inventories.showId, showId));
  return row;
}

// R58 across two contexts (ADR 0015): publishing takes the show row for an update and reads the booking,
// and a booking save takes the same row for share before its own lock, so one waits for the other.
test('R58: a publish waiting behind a booking save that empties the draft\'s capacity sees it and is 422', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('가람');
  const clubId = await committedClub(president);
  const showId = await readyShow(clubId, president);

  const commit = await hold(async () => {
    await db().execute(sql`SELECT id FROM shows WHERE id = ${showId} FOR SHARE`);
    await db().update(inventories).set({ capacity: 0 }).where(eq(inventories.showId, showId));
  });
  const publishing = call('POST', publishUrl(showId), president);
  await someoneWaitsOnLock();
  await commit();
  const refused = expectProblem(await publishing, 422, 'PUBLISH_REQUIREMENTS_MISSING');
  assert.deepEqual(refused.missingFields, ['capacity']);
  assert.equal((await showRow(showId)).status, 'DRAFT');
});

test('R58: a booking save waiting behind a publish sees the published show and cannot empty it', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('가람');
  const clubId = await committedClub(president);
  const showId = await readyShow(clubId, president);

  const commit = await hold(async () => {
    await db().update(shows).set({ status: 'PUBLISHED', publishedAt: new Date() }).where(eq(shows.id, showId));
  });
  const saving = call('PUT', inventoryUrl(showId), president, inventory(120, null));
  await someoneWaitsOnLock();
  await commit();
  const refused = expectProblem(await saving, 422, 'PUBLISH_REQUIREMENTS_MISSING');
  assert.deepEqual(refused.missingFields, ['bookingOpensAt']);
  assert.deepEqual((await inventoryRow(showId)).bookingOpensAt?.toISOString(), new Date(opensAt).toISOString());
});

test('R58: a publish and a booking save that empties the booking, sent at once, never leave a published show without its booking', async (t) => {
  t.after(removeCommitted);
  const president = await committedStaff('가람');
  const officer = await committedStaff('나래');
  const clubId = await committedClub(president, officer);
  await promote(clubId, president, officer);

  for (let i = 0; i < 5; i++) {
    const showId = await readyShow(clubId, president);
    const [published, saved] = await Promise.all([
      call('POST', publishUrl(showId), officer),
      call('PUT', inventoryUrl(showId), president, inventory(0, null)),
    ]);
    // One of the two goes first and the other sees it.
    assert.deepEqual(
      [published.statusCode, saved.statusCode].sort(),
      [200, 422],
      `publish ${published.statusCode} ${published.body}, save ${saved.statusCode} ${saved.body}`,
    );
    const [row, booking] = [await showRow(showId), await inventoryRow(showId)];
    if (row.status === 'PUBLISHED') assert.deepEqual([booking.capacity, booking.bookingOpensAt === null], [120, false]);
    else assert.deepEqual([row.status, booking.capacity, booking.bookingOpensAt], ['DRAFT', 0, null]);
  }
});
