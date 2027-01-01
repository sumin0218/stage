// UC-20–UC-22 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the
// performer page, visits by a performer link (R37) and what an artist sees before publishing (D12).
// Every test runs inside one run() that ends by throwing, so nothing is left behind.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, appearances, artists, clubMembers, clubs, segments, shows, visitReferrals } from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import { uuidv7 } from '../../src/database/uuid.js';
import { visitReferral } from '../../src/stats/domain/visit-throttle.js';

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
  const [row] = await db()
    .insert(accounts)
    .values({ email: `uc20-${hex()}@example.com`, name, passwordHash })
    .returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row!.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row!.id, token };
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

// An audience request: no session, no account.
const anonymous = (url: string) => app.inject({ method: 'GET', url });
const visit = (showId: string, payload: object) =>
  app.inject({ method: 'POST', url: `/public/shows/${showId}/visit-referrals`, payload });

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

interface Stage {
  clubId: string;
  clubSlug: string;
  president: Staff;
  showId: string;
  showSlug: string;
  nare: { artistId: string; slug: string };
  sky: { artistId: string; slug: string };
  guest: { artistId: string; slug: string };
  secret: string;
}

// A draft show whose lineup is 나래 then 하늘 (D27), with a setlist until #153: 나래 on segments 1 and
// 3, 하늘 on 3 and 4, an intermission with nobody, and a guest profile in no lineup and on no segment.
// 나래 agreed to show its bio; 하늘 did not.
async function stage(): Promise<Stage> {
  const president = await staff('손수민');
  const clubSlug = `uc20-${hex()}`;
  const [club] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: clubSlug, name: '랩인' }).returning({ id: clubs.id });
  const clubId = club!.id;
  await db().insert(clubMembers).values({ clubId, accountId: president.accountId, role: 'PRESIDENT' });
  const showSlug = `show-${hex()}`;
  const created = await call('POST', `/studio/clubs/${clubId}/shows`, president, {
    slug: showSlug,
    name: '봄 정기공연',
    ticketingMode: 'FREE_GENERAL_ADMISSION',
    startsAt: '2027-03-14T19:00:00+09:00',
    venueName: '학생회관 대강당',
  });
  assert.equal(created.statusCode, 201, created.body);
  const showId = (created.json() as { showId: string }).showId;

  const profile = async (name: string, values: object = {}) => {
    const slug = `artist-${hex()}`;
    const [row] = await db().insert(artists).values({ clubId, slug, name, ...values }).returning({ artistId: artists.id });
    return { artistId: row!.artistId, slug };
  };
  const nare = await profile('나래', { tagline: '보컬', bio: '나래 소개', bioPublicConsent: true });
  const sky = await profile('하늘', { bio: '하늘의 비공개 소개', bioPublicConsent: false });
  const guest = await profile('게스트');
  const secret = `운영진만-${hex()}`;
  const rows = await db()
    .insert(segments)
    .values([
      { showId, position: 1, title: '오프닝', expectedDuration: 600 },
      { showId, position: 2, title: '인터미션', expectedDuration: 900 },
      { showId, position: 3, title: '듀엣', expectedDuration: 300, changeoverDuration: 60 },
      { showId, position: 4, title: '하늘 솔로', expectedDuration: 300, staffNote: secret, soundFileName: secret },
    ])
    .returning({ segmentId: segments.id, position: segments.position });
  const at = (position: number) => rows.find((row) => row.position === position)!.segmentId;
  await db().insert(appearances).values([
    { segmentId: at(1), artistId: nare.artistId },
    { segmentId: at(3), artistId: nare.artistId },
    { segmentId: at(3), artistId: sky.artistId },
    { segmentId: at(4), artistId: sky.artistId },
  ]);
  for (const { artistId } of [nare, sky]) {
    const assigned = await call('PUT', `/studio/shows/${showId}/artists/${artistId}`, president);
    assert.equal(assigned.statusCode, 200, assigned.body);
  }
  return { clubId, clubSlug, president, showId, showSlug, nare, sky, guest, secret };
}

// Gives a draft made with a start and a venue the rest of what publishing needs (R58), then publishes
// it: the end and the page texts, and the booking of its free tickets.
async function published(showId: string, president: Staff) {
  const page = await call('PATCH', `/studio/shows/${showId}`, president, {
    endsAt: '2027-03-14T21:00:00+09:00',
    description: '봄을 여는 무대',
    venueGuide: '정문에서 오른쪽',
    notice: '음식물 반입 금지',
  });
  assert.equal(page.statusCode, 200, page.body);
  const booking = await call('PUT', `/studio/shows/${showId}/inventory`, president, {
    capacity: 120,
    bookingOpensAt: '2027-03-01T12:00:00+09:00',
    allocations: [
      { ticketType: 'GENERAL', allocation: 120 },
      { ticketType: 'PERFORMER_INVITE', allocation: 0 },
      { ticketType: 'GUEST_INVITE', allocation: 0 },
      { ticketType: 'WALK_IN', allocation: 0 },
    ],
    inviteQuotas: [],
  });
  assert.equal(booking.statusCode, 200, booking.body);
  return call('POST', `/studio/shows/${showId}/publish`, president);
}

async function publish({ showId, president }: Stage) {
  const response = await published(showId, president);
  assert.equal(response.statusCode, 200, response.body);
}

const showPageUrl = ({ clubSlug, showSlug }: Stage) => `/public/clubs/${clubSlug}/shows/${showSlug}`;
const performerUrl = (s: Stage, artistSlug: string) => `${showPageUrl(s)}/performers/${artistSlug}`;

interface SetlistSegment {
  segmentId: string;
  position: number;
  title: string;
  artists: { artistId: string; slug: string; name: string }[];
  status: string;
  plannedStartAt: string | null;
}

interface PerformerPage {
  show: Record<string, unknown>;
  performer: { artistId: string; slug: string; name: string; tagline: string | null; photoUrl: string | null; bio: string | null };
  segments: SetlistSegment[];
}

const summaryKeys = [
  'accentColor',
  'booking',
  'clubGenre',
  'clubName',
  'clubSlug',
  'endsAt',
  'name',
  'phase',
  'posterUrl',
  'showId',
  'slug',
  'startsAt',
  'status',
  'theme',
  'ticketingMode',
  'venueLocation',
  'venueName',
];

test('UC-20, UC-22: a performer page holds the show, the performer and its segments only', async () => {
  await rolledBack(async () => {
    const s = await stage();
    // A draft's performer page does not open, like its show page.
    expectProblem(await anonymous(performerUrl(s, s.nare.slug)), 404, 'NOT_FOUND');
    await publish(s);

    const opened = await anonymous(performerUrl(s, s.nare.slug));
    assert.equal(opened.statusCode, 200, opened.body);
    const page = opened.json() as PerformerPage;
    assert.deepEqual(Object.keys(page).sort(), ['performer', 'segments', 'show']);
    assert.deepEqual(Object.keys(page.show).sort(), summaryKeys);
    assert.ok(!opened.body.includes(s.secret), 'no staff-only field');

    // The same show and segments as the show page, seen from one performer.
    const showPage = (await anonymous(showPageUrl(s))).json() as Record<string, unknown> & { setlist: SetlistSegment[] };
    assert.deepEqual(page.show, Object.fromEntries(summaryKeys.map((key) => [key, showPage[key]])));
    assert.deepEqual(page.performer, { artistId: s.nare.artistId, slug: s.nare.slug, name: '나래', tagline: '보컬', photoUrl: null, bio: '나래 소개' });
    assert.deepEqual(page.segments, showPage.setlist.filter(({ position }) => position === 1 || position === 3));
    assert.deepEqual(
      page.segments.map(({ title, plannedStartAt }) => [title, plannedStartAt]),
      [
        ['오프닝', '2027-03-14T10:00:00.000Z'],
        ['듀엣', '2027-03-14T10:25:00.000Z'],
      ],
    );
    // A segment shared with another performer names both.
    assert.deepEqual(page.segments[1]!.artists.map(({ name }) => name), ['나래', '하늘']);

    // Without consent there is no bio (R45).
    const sky = (await anonymous(performerUrl(s, s.sky.slug))).json() as PerformerPage;
    assert.equal(sky.performer.bio, null);
    assert.deepEqual(sky.segments.map(({ position }) => position), [3, 4]);
  });
});

test('UC-20: an artist not in the lineup, or a slug naming nobody, is PERFORMER_NOT_FOUND; the show decides first', async () => {
  await rolledBack(async () => {
    const s = await stage();
    await publish(s);
    for (const slug of [s.guest.slug, 'no-such-artist', 'NOT-A-SLUG', 'a%00b']) {
      const response = expectProblem(await anonymous(performerUrl(s, slug)), 404, 'PERFORMER_NOT_FOUND');
      assert.deepEqual(Object.keys(response).sort(), ['code', 'status', 'title'], slug);
    }
    // Taken off the lineup after the link went out: the audience web sends the visitor to the show page.
    // Its segments do not keep it a performer.
    assert.equal((await call('DELETE', `/studio/shows/${s.showId}/artists/${s.nare.artistId}`, s.president)).statusCode, 200);
    expectProblem(await anonymous(performerUrl(s, s.nare.slug)), 404, 'PERFORMER_NOT_FOUND');
    // A guest in the lineup is a performer on no segment.
    assert.equal((await call('PUT', `/studio/shows/${s.showId}/artists/${s.guest.artistId}`, s.president)).statusCode, 200);
    const guest = (await anonymous(performerUrl(s, s.guest.slug))).json() as PerformerPage;
    assert.deepEqual([guest.performer.name, guest.segments], ['게스트', []]);

    // A show the address does not name is NOT_FOUND, whatever the artist.
    const other = await stage();
    expectProblem(await anonymous(performerUrl({ ...other, showSlug: s.showSlug }, s.sky.slug)), 404, 'NOT_FOUND');
    expectProblem(await anonymous(`/public/clubs/no-such-club/shows/${s.showSlug}/performers/${s.sky.slug}`), 404, 'NOT_FOUND');

    // A show that has ended by its schedule still opens; booking is closed (R49).
    await db().update(shows).set({ startsAt: sql`now() - interval '3 hours'`, endsAt: sql`now() - interval '1 hour'` }).where(eq(shows.id, s.showId));
    const ended = (await anonymous(performerUrl(s, s.sky.slug))).json() as PerformerPage;
    assert.deepEqual(
      [ended.show.status, ended.show.phase, ended.show.booking],
      ['PUBLISHED', 'ENDED', { status: 'CLOSED', opensAt: null }],
    );
  });
});

async function referralsOf(showId: string) {
  return db()
    .select({ showId: visitReferrals.showId, artistId: visitReferrals.artistId })
    .from(visitReferrals)
    .where(eq(visitReferrals.showId, showId));
}

test('UC-22, R37: a visit by a performer link keeps the show and the performer, and nothing about the visitor', async () => {
  await rolledBack(async () => {
    const s = await stage();
    // Not open to audiences yet.
    expectProblem(await visit(s.showId, { artistId: s.nare.artistId }), 404, 'NOT_FOUND');
    await publish(s);

    const recorded = await visit(s.showId, { artistId: s.nare.artistId });
    assert.equal(recorded.statusCode, 204, recorded.body);
    assert.equal(recorded.body, '');
    assert.equal(recorded.headers['set-cookie'], undefined);
    // Nothing tells two visits of one person apart, so the same visit twice counts twice.
    assert.equal((await visit(s.showId, { artistId: s.nare.artistId })).statusCode, 204);
    assert.equal((await visit(s.showId, { artistId: s.sky.artistId })).statusCode, 204);
    const rows = await referralsOf(s.showId);
    assert.deepEqual(
      rows.map(({ artistId }) => artistId).sort(),
      [s.nare.artistId, s.nare.artistId, s.sky.artistId].sort(),
    );
    const columns = await db().execute<{ column_name: string }>(sql`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'visit_referrals' ORDER BY column_name`);
    assert.deepEqual(columns.rows.map(({ column_name }) => column_name), ['artist_id', 'id', 'show_id']);

    // Not a performer of this show: a guest in no lineup, an artist of another club, an unknown id.
    const other = await stage();
    for (const artistId of [s.guest.artistId, other.nare.artistId, uuidv7()]) {
      const refused = expectProblem(await visit(s.showId, { artistId }), 422, 'REFERENCE_NOT_FOUND');
      assert.equal(refused.field, 'artistId');
    }
    expectProblem(await visit(uuidv7(), { artistId: s.nare.artistId }), 404, 'NOT_FOUND');
    for (const [showId, body] of [
      ['not-a-uuid', { artistId: s.nare.artistId }],
      [s.showId, {}],
      [s.showId, { artistId: 'not-a-uuid' }],
    ] as const) {
      expectProblem(await visit(showId, body), 400, 'VALIDATION_FAILED');
    }
    assert.equal((await referralsOf(s.showId)).length, 3);

    // R7: a referral keeps the artist, even once it is off the lineup and every segment.
    assert.equal((await call('DELETE', `/studio/shows/${s.showId}/artists/${s.nare.artistId}`, s.president)).statusCode, 200);
    await db().delete(appearances).where(eq(appearances.artistId, s.nare.artistId));
    expectProblem(await call('DELETE', `/studio/clubs/${s.clubId}/artists/${s.nare.artistId}`, s.president), 409, 'ARTIST_IN_USE');
    const [kept] = await db().select({ id: artists.id }).from(artists).where(and(eq(artists.id, s.nare.artistId)));
    assert.ok(kept);
  });
});

test('UC-22: one client address records the limit of visits a minute; past it 429 keeps no row', async () => {
  await rolledBack(async () => {
    const s = await stage();
    await publish(s);
    const from = (remoteAddress: string) =>
      app.inject({
        method: 'POST',
        url: `/public/shows/${s.showId}/visit-referrals`,
        payload: { artistId: s.nare.artistId },
        remoteAddress,
      });
    for (let i = 0; i < visitReferral.limit; i++) assert.equal((await from('203.0.113.9')).statusCode, 204);
    const held = await from('203.0.113.9');
    expectProblem(held, 429, 'RATE_LIMITED');
    const wait = Number(held.headers['retry-after']);
    assert.ok(wait > 0 && wait <= 60, String(wait));
    assert.equal((await referralsOf(s.showId)).length, visitReferral.limit);
    // Another address behind the same show is counted on its own.
    assert.equal((await from('198.51.100.9')).statusCode, 204);
    assert.equal((await referralsOf(s.showId)).length, visitReferral.limit + 1);
  });
});

test('UC-21 step 3, D12, decision 18: before publishing, the member of a profile in the lineup sees its segments and link', async () => {
  await rolledBack(async () => {
    const s = await stage();
    const member = await staff('나래');
    await db().insert(clubMembers).values({ clubId: s.clubId, accountId: member.accountId, role: 'MEMBER' });
    // A member is no artist of the show until its linked profile is in the lineup; no role is given.
    expectProblem(await call('GET', `/studio/shows/${s.showId}/preview`, member), 403, 'FORBIDDEN');
    await db().update(artists).set({ accountId: member.accountId }).where(eq(artists.id, s.nare.artistId));

    // The draft's preview is the audience page, nothing staff-only.
    const preview = await call('GET', `/studio/shows/${s.showId}/preview`, member);
    assert.equal(preview.statusCode, 200, preview.body);
    assert.ok(!preview.body.includes(s.secret));
    const { setlist, clubSlug, slug } = preview.json() as { setlist: SetlistSegment[]; clubSlug: string; slug: string };
    // The club's artist list says which profile is the member's own; its segments and link follow.
    const listed = (await call('GET', `/studio/clubs/${s.clubId}/artists`, member)).json() as {
      artistId: string;
      slug: string;
      account: { accountId: string } | null;
    }[];
    const own = listed.find(({ account }) => account?.accountId === member.accountId)!;
    assert.equal(own.artistId, s.nare.artistId);
    const mine = setlist.filter((segment) => segment.artists.some(({ artistId }) => artistId === own.artistId));
    assert.deepEqual(mine.map(({ position }) => position), [1, 3]);
    assert.equal(`/public/clubs/${clubSlug}/shows/${slug}/performers/${own.slug}`, performerUrl(s, s.nare.slug));

    // Its staff-only plan stays out of reach.
    const cueSheet = await call('GET', `/studio/shows/${s.showId}/cue-sheet`, member);
    assert.equal(cueSheet.statusCode, 403, cueSheet.body);

    // Taken off the lineup, the member is no artist of the show any more.
    assert.equal((await call('DELETE', `/studio/shows/${s.showId}/artists/${s.nare.artistId}`, s.president)).statusCode, 200);
    expectProblem(await call('GET', `/studio/shows/${s.showId}/preview`, member), 403, 'FORBIDDEN');
  });
});
