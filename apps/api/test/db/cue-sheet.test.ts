// UC-06 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db). Clubs, shows, roles
// and artists are inserted directly; their routes have their own tests. Most tests run inside one run()
// that ends by throwing, so nothing is left behind. Races need committed rows and separate
// transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { CommitEvents, type CommitEvent } from '../../src/common/commit-events.js';
import { requireDatabaseUrl } from '../../src/config.js';
import {
  accounts,
  accountSessions,
  appearances,
  artists,
  clubMembers,
  clubs,
  cueSheets,
  segments,
  showParticipants,
  shows,
} from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';

requireDatabaseUrl();
const app = await createApp(undefined, { logger: false });
await app.init();
await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
const transactions = app.get(TransactionService);
const events = app.get(CommitEvents);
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

const made = { accounts: [] as string[], clubs: [] as string[] };
let committing = false;

// An account with an open session. Sign-up and login are UC-01's tests; here the rows are made directly.
async function staff(name: string): Promise<Staff> {
  const email = `uc06-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  if (committing) made.accounts.push(row.id);
  return { accountId: row.id, token };
}

function call(method: 'GET' | 'PUT', url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

const cueSheetUrl = (showId: string) => `/studio/shows/${showId}/cue-sheet`;

interface Cast {
  clubId: string;
  showId: string;
  president: Staff;
  officer: Staff;
  lead: Staff;
  stage: Staff;
  artist: Staff;
  member: Staff;
  // Artists of the club: 하늘, 나래.
  sky: string;
  nare: string;
}

// A club with a president and an officer, and a show whose lead, staff and artist are members. The lead
// is only the lead, so the cue sheet routes do not let them in (x-stage-roles OFFICER, STAFF).
async function cast(): Promise<Cast> {
  const [president, officer, lead, stage, artist, member] = [
    await staff('손수민'),
    await staff('가람'),
    await staff('다온'),
    await staff('라온'),
    await staff('마루'),
    await staff('바다'),
  ];
  const [club] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc06-${hex()}`, name: '랩인' }).returning({ id: clubs.id });
  if (committing) made.clubs.push(club.id);
  await db().insert(clubMembers).values([
    { clubId: club.id, accountId: president.accountId, role: 'PRESIDENT' },
    { clubId: club.id, accountId: officer.accountId, role: 'OFFICER' },
    ...[lead, stage, artist, member].map((who) => ({ clubId: club.id, accountId: who.accountId, role: 'MEMBER' as const })),
  ]);
  const [show] = await db()
    .insert(shows)
    .values({
      clubId: club.id,
      slug: 'spring',
      name: '봄 공연',
      ticketingMode: 'NONE',
      startsAt: new Date('2027-03-02T10:00:00Z'),
      venueName: '학생회관',
    })
    .returning({ id: shows.id });
  await db().insert(cueSheets).values({ showId: show.id });
  await db().insert(showParticipants).values([
    { showId: show.id, clubId: club.id, accountId: lead.accountId, role: 'LEAD' },
    { showId: show.id, clubId: club.id, accountId: stage.accountId, role: 'STAFF' },
    { showId: show.id, clubId: club.id, accountId: artist.accountId, role: 'ARTIST' },
  ]);
  const [sky, nare] = await db()
    .insert(artists)
    .values([
      { clubId: club.id, slug: 'sky', name: '하늘' },
      { clubId: club.id, slug: 'nare', name: '나래' },
    ])
    .returning({ id: artists.id });
  return { clubId: club.id, showId: show.id, president, officer, lead, stage, artist, member, sky: sky.id, nare: nare.id };
}

async function committedCast(): Promise<Cast> {
  committing = true;
  try {
    return await cast();
  } finally {
    committing = false;
  }
}

// Registered with t.after in each race test, so it runs before the app closes.
async function removeCommitted() {
  const clubIds = made.clubs.splice(0);
  if (clubIds.length > 0) {
    const showIds = (await db().select({ id: shows.id }).from(shows).where(inArray(shows.clubId, clubIds))).map((row) => row.id);
    if (showIds.length > 0) {
      await db().delete(segments).where(inArray(segments.showId, showIds));
      await db().delete(cueSheets).where(inArray(cueSheets.showId, showIds));
      await db().delete(showParticipants).where(inArray(showParticipants.showId, showIds));
      await db().delete(shows).where(inArray(shows.id, showIds));
    }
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

interface Segment {
  segmentId: string;
  position: number;
  title: string;
  artists: { artistId: string; name: string }[];
  expectedDuration: number;
  changeoverDuration: number;
  status: string;
  plannedStartAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  micCount: number | null;
  soundFileName: string | null;
  lightingRequest: string | null;
  changeoverNote: string | null;
  staffNote: string | null;
  rehearsalPosition: number | null;
  performerReady: boolean;
}

interface CueSheet {
  showId: string;
  cueSheetVersion: number;
  updatedAt: string;
  segments: Segment[];
}

// A new segment for a save. Lengths in seconds.
const segment = (title: string, artistIds: string[] = [], expectedDuration = 600, changeoverDuration = 60) => ({
  title,
  artistIds,
  expectedDuration,
  changeoverDuration,
  performerReady: false,
});

// A segment of a cue sheet sent back as it is.
const back = ({ segmentId, title, artists: cast, expectedDuration, changeoverDuration, ...rest }: Segment) => ({
  segmentId,
  title,
  artistIds: cast.map((artist) => artist.artistId),
  expectedDuration,
  changeoverDuration,
  micCount: rest.micCount,
  soundFileName: rest.soundFileName,
  lightingRequest: rest.lightingRequest,
  changeoverNote: rest.changeoverNote,
  staffNote: rest.staffNote,
  rehearsalPosition: rest.rehearsalPosition,
  performerReady: rest.performerReady,
});

async function read(showId: string, who: Staff): Promise<CueSheet> {
  const response = await call('GET', cueSheetUrl(showId), who);
  assert.equal(response.statusCode, 200, response.body);
  return response.json() as CueSheet;
}

async function save(showId: string, who: Staff, cueSheetVersion: number, list: object[]): Promise<CueSheet> {
  const response = await call('PUT', cueSheetUrl(showId), who, { cueSheetVersion, segments: list });
  assert.equal(response.statusCode, 200, response.body);
  return response.json() as CueSheet;
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

async function version(showId: string) {
  const [row] = await db().select({ version: cueSheets.version }).from(cueSheets).where(eq(cueSheets.showId, showId));
  return row.version;
}

// The live command a later issue builds, done directly: the next segment starts (UC-14).
const start = (segmentId: string) =>
  db().update(segments).set({ status: 'LIVE', startedAt: sql`now()` }).where(eq(segments.id, segmentId));

test('UC-06: an officer builds the cue sheet; each save raises the version, keeps segment ids and replans', async () => {
  await rolledBack(async () => {
    const { showId, officer, sky, nare } = await cast();
    const empty = await read(showId, officer);
    assert.deepEqual([empty.cueSheetVersion, empty.segments], [0, []]);

    const first = await save(showId, officer, 0, [
      segment('오프닝', [sky, nare], 300, 60),
      // D2: an intermission is a segment with no cast.
      segment('인터미션', [], 900, 0),
      segment('앵콜', [nare], 240, 0),
    ]);
    assert.equal(first.cueSheetVersion, 1);
    assert.deepEqual(
      first.segments.map(({ position, title, artists: cast, plannedStartAt, status }) => [
        position,
        title,
        cast.map((artist) => artist.name),
        plannedStartAt,
        status,
      ]),
      [
        [1, '오프닝', ['나래', '하늘'], '2027-03-02T10:00:00.000Z', 'SCHEDULED'],
        [2, '인터미션', [], '2027-03-02T10:06:00.000Z', 'SCHEDULED'],
        [3, '앵콜', ['나래'], '2027-03-02T10:21:00.000Z', 'SCHEDULED'],
      ],
    );

    // Step 2: dragging moves positions; the segment ids stay.
    const [opening, intermission, encore] = first.segments;
    const moved = await save(showId, officer, 1, [back(intermission), back(opening), back(encore)]);
    assert.equal(moved.cueSheetVersion, 2);
    assert.deepEqual(
      moved.segments.map(({ segmentId, position, plannedStartAt }) => [segmentId, position, plannedStartAt]),
      [
        [intermission.segmentId, 1, '2027-03-02T10:00:00.000Z'],
        [opening.segmentId, 2, '2027-03-02T10:15:00.000Z'],
        [encore.segmentId, 3, '2027-03-02T10:21:00.000Z'],
      ],
    );
    assert.deepEqual(await read(showId, officer), moved);

    // Deleting a segment drops its cast; a save with nothing changed still counts as one (UC-06 step 3).
    const shorter = await save(showId, officer, 2, [back(moved.segments[0]), back(moved.segments[2])]);
    assert.deepEqual(shorter.segments.map(({ title, position }) => [title, position]), [
      ['인터미션', 1],
      ['앵콜', 2],
    ]);
    const left = await db().select().from(appearances).where(eq(appearances.segmentId, opening.segmentId));
    assert.deepEqual(left, []);
    assert.equal((await save(showId, officer, 3, shorter.segments.map(back))).cueSheetVersion, 4);
  });
});

test('roles: officers and staff of the show use the cue sheet; the lead alone, artists and members do not', async () => {
  await rolledBack(async () => {
    const { showId, president, officer, lead, stage, artist, member } = await cast();
    for (const who of [president, officer, stage]) assert.equal((await read(showId, who)).cueSheetVersion, 0);
    for (const who of [lead, artist, member]) {
      expectProblem(await call('GET', cueSheetUrl(showId), who), 403, 'FORBIDDEN');
      expectProblem(await call('PUT', cueSheetUrl(showId), who, { cueSheetVersion: 0, segments: [] }), 403, 'FORBIDDEN');
    }
    // An officer of another club is no officer here.
    const other = await cast();
    expectProblem(await call('GET', cueSheetUrl(showId), other.officer), 403, 'FORBIDDEN');
    expectProblem(await call('GET', cueSheetUrl('00000000-0000-4000-8000-000000000000'), officer), 404, 'NOT_FOUND');
    assert.equal(await version(showId), 0);
  });
});

test('D9, D10: staff save the stage plan; adding, deleting, moving or recasting is FORBIDDEN and writes nothing', async () => {
  await rolledBack(async () => {
    const { showId, officer, stage, sky } = await cast();
    const built = await save(showId, officer, 0, [segment('오프닝', [sky]), segment('밴드')]);
    const [opening, band] = built.segments;
    const planned = await save(showId, stage, 1, [
      { ...back(opening), micCount: 4, soundFileName: 'opening.wav', lightingRequest: '블루', staffNote: '무선', performerReady: true },
      { ...back(band), rehearsalPosition: 1, changeoverNote: '드럼 세팅' },
    ]);
    assert.equal(planned.cueSheetVersion, 2);
    assert.deepEqual(
      [planned.segments[0].micCount, planned.segments[0].soundFileName, planned.segments[0].performerReady, planned.segments[1].changeoverNote],
      [4, 'opening.wav', true, '드럼 세팅'],
    );

    for (const list of [
      [back(opening), back(band), segment('앵콜')],
      [back(opening)],
      [back(band), back(opening)],
      [{ ...back(opening), title: '새 오프닝' }, back(band)],
      [{ ...back(opening), artistIds: [] }, back(band)],
      [{ ...back(opening), expectedDuration: 601 }, back(band)],
    ]) {
      expectProblem(await call('PUT', cueSheetUrl(showId), stage, { cueSheetVersion: 2, segments: list }), 403, 'FORBIDDEN');
    }
    assert.equal(await version(showId), 2);
  });
});

test('R14: a save from an old version gets CUE_SHEET_VERSION_CONFLICT with the latest cue sheet and changes nothing', async () => {
  await rolledBack(async () => {
    const { showId, officer, president } = await cast();
    const latest = await save(showId, officer, 0, [segment('오프닝')]);
    const problem = expectProblem(
      await call('PUT', cueSheetUrl(showId), president, { cueSheetVersion: 0, segments: [segment('덮어쓰기')] }),
      409,
      'CUE_SHEET_VERSION_CONFLICT',
    );
    assert.deepEqual(problem.cueSheet, latest);
    assert.deepEqual(await read(showId, officer), latest);
  });
});

test('R13, D11: once a segment starts, a save keeps the order; later segments are still added, deleted and edited', async () => {
  await rolledBack(async () => {
    const { showId, officer } = await cast();
    const built = await save(showId, officer, 0, [segment('첫 무대'), segment('둘째'), segment('셋째')]);
    const [first, second, third] = built.segments;
    await start(first.segmentId);
    for (const list of [
      [back(first), back(third), back(second)],
      [back(second), back(third)],
      [segment('오프닝 영상'), back(first), back(second), back(third)],
      // Leaving out every segment would delete the started one too (#130 review).
      [],
    ]) {
      expectProblem(await call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 1, segments: list }), 409, 'SEGMENT_ORDER_LOCKED');
    }
    const later = await save(showId, officer, 1, [{ ...back(first), expectedDuration: 900 }, segment('게스트'), back(third)]);
    assert.deepEqual(
      later.segments.map(({ title, position, status, expectedDuration }) => [title, position, status, expectedDuration]),
      [
        ['첫 무대', 1, 'LIVE', 900],
        ['게스트', 2, 'SCHEDULED', 600],
        ['셋째', 3, 'SCHEDULED', 600],
      ],
    );
  });
});

test('R17: an artist of another club or a segment of another show is REFERENCE_NOT_FOUND', async () => {
  await rolledBack(async () => {
    const { showId, officer } = await cast();
    const other = await cast();
    const elsewhere = await save(other.showId, other.officer, 0, [segment('남의 무대')]);
    const artistProblem = expectProblem(
      await call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 0, segments: [segment('오프닝', [other.sky])] }),
      422,
      'REFERENCE_NOT_FOUND',
    );
    assert.equal(artistProblem.field, 'artistIds');
    const segmentProblem = expectProblem(
      await call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 0, segments: [back(elsewhere.segments[0])] }),
      422,
      'REFERENCE_NOT_FOUND',
    );
    assert.equal(segmentProblem.field, 'segmentId');
    assert.equal(await version(showId), 0);
  });
});

// An ended show, with what publishing left on it (R58).
const ended = {
  status: 'ENDED' as const,
  publishedAt: sql`now()`,
  endedAt: sql`now()`,
  endsAt: new Date('2027-03-02T12:00:00Z'),
  description: '봄을 여는 무대', venueGuide: '정문에서 오른쪽', notice: '음식물 반입 금지',
};

test('R16: the cue sheet of an ended show is read but not saved', async () => {
  await rolledBack(async () => {
    const { showId, officer } = await cast();
    await db().update(shows).set(ended).where(eq(shows.id, showId));
    assert.equal((await read(showId, officer)).cueSheetVersion, 0);
    const problem = expectProblem(
      await call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 0, segments: [segment('오프닝')] }),
      409,
      'INVALID_SHOW_STATUS',
    );
    assert.equal(problem.showStatus, 'ENDED');
  });
});

test('a save is checked whole: one segment id twice, one artist twice or values out of range are VALIDATION_FAILED', async () => {
  await rolledBack(async () => {
    const { showId, officer, sky } = await cast();
    const built = await save(showId, officer, 0, [
      { ...segment('오프닝'), micCount: 2, soundFileName: 'a.wav', staffNote: '메모', rehearsalPosition: 3 },
    ]);
    const [opening] = built.segments;
    const invalid = async (list: object[], field: string) => {
      const problem = expectProblem(
        await call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 1, segments: list }),
        400,
        'VALIDATION_FAILED',
      );
      assert.ok((problem.errors as { field: string }[]).some((error) => error.field === field), JSON.stringify(problem.errors));
    };
    await invalid([back(opening), back(opening)], 'segments[1].segmentId');
    await invalid([segment('둘', [sky, sky])], 'segments[0].artistIds');
    await invalid([{ ...segment('셋'), micCount: 101 }], 'segments[0].micCount');
    await invalid([{ ...segment('넷'), title: '   ' }], 'segments[0].title');
    await invalid([segment('다섯', [], 0)], 'segments[0].expectedDuration');
    // The save sends the whole cue sheet: a stage plan field left out is cleared, an empty note too.
    const { segmentId, title, artistIds, expectedDuration, changeoverDuration, rehearsalPosition, performerReady } = back(opening);
    const cleared = await save(showId, officer, 1, [
      { segmentId, title, artistIds, expectedDuration, changeoverDuration, rehearsalPosition, performerReady, staffNote: '  ' },
    ]);
    assert.deepEqual(
      [cleared.segments[0].micCount, cleared.segments[0].soundFileName, cleared.segments[0].staffNote, cleared.segments[0].rehearsalPosition],
      [null, null, null, 3],
    );
  });
});

const statuses = (responses: { statusCode: number }[]) =>
  responses.map((response) => response.statusCode).sort((a, b) => a - b);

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

const lockRoot = (showId: string) =>
  db().select({ version: cueSheets.version }).from(cueSheets).where(eq(cueSheets.showId, showId)).for('no key update');

test('검증 시나리오 "두 사람이 같은 큐시트 버전에서 저장한다": one save and one conflict; the version rises by one', async (t) => {
  t.after(removeCommitted);
  const seen: CommitEvent[] = [];
  const unsubscribe = events.subscribe((event) => void seen.push(event));
  t.after(unsubscribe);
  for (let round = 0; round < 6; round++) {
    const { showId, officer, president } = await committedCast();
    const responses = await Promise.all([
      call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 0, segments: [segment('가람의 오프닝')] }),
      call('PUT', cueSheetUrl(showId), president, { cueSheetVersion: 0, segments: [segment('수민의 오프닝'), segment('앵콜')] }),
    ]);
    assert.deepEqual(statuses(responses), [200, 409], `round ${round}: ${responses.map((r) => r.body).join(' ')}`);
    const saved = responses.find((response) => response.statusCode === 200)!.json() as CueSheet;
    const conflict = responses.find((response) => response.statusCode === 409)!.json() as { cueSheet: CueSheet };
    assert.deepEqual(conflict.cueSheet, saved, 'the loser gets the cue sheet the winner saved');
    assert.equal(await version(showId), 1);
    assert.deepEqual(
      seen.filter((event) => event.showId === showId),
      [{ kind: 'CUE_SHEET_CHANGED', showId, cueSheetVersion: 1 }],
      'one event, after the commit of the save that won',
    );
  }
});

test('R13: a save waiting on the root lock while a segment starts is judged on the started segment', async (t) => {
  t.after(removeCommitted);
  const { showId, officer } = await committedCast();
  const built = await save(showId, officer, 0, [segment('첫 무대'), segment('둘째')]);
  const [first, second] = built.segments;
  // A live command holds the root lock and starts the first segment; it does not raise the version.
  const commit = await hold(async () => {
    await lockRoot(showId);
    await start(first.segmentId);
  });
  const reorder = call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 1, segments: [back(second), back(first)] });
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await reorder, 409, 'SEGMENT_ORDER_LOCKED');
  assert.equal(await version(showId), 1);
});

test('R16: a save waiting on the root lock while the show ends is refused', async (t) => {
  t.after(removeCommitted);
  const { showId, officer } = await committedCast();
  const commit = await hold(async () => {
    await lockRoot(showId);
    await db().update(shows).set(ended).where(eq(shows.id, showId));
  });
  const saving = call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 0, segments: [segment('오프닝')] });
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await saving, 409, 'INVALID_SHOW_STATUS');
  assert.equal(await version(showId), 0);
});

test('R7, R17: an artist deleted while a save casts it leaves the save REFERENCE_NOT_FOUND and nothing written', async (t) => {
  t.after(removeCommitted);
  const { showId, officer, sky } = await committedCast();
  // The delete holds the artist row; the save finds the artist, then its appearance waits on the row.
  const commit = await hold(async () => {
    await db().delete(artists).where(eq(artists.id, sky));
  });
  const saving = call('PUT', cueSheetUrl(showId), officer, { cueSheetVersion: 0, segments: [segment('오프닝', [sky])] });
  await someoneWaitsOnLock();
  await commit();
  const problem = expectProblem(await saving, 422, 'REFERENCE_NOT_FOUND');
  assert.equal(problem.field, 'artistIds');
  assert.equal(await version(showId), 0);
  assert.deepEqual(await db().select().from(segments).where(eq(segments.showId, showId)), []);
});

// R11–R13 from the consistency queries in docs/architecture/erd.md, for the show this test committed.
test('R11–R13: positions run 1..n, at most one segment is live, and nothing started follows a segment that has not', async (t) => {
  t.after(removeCommitted);
  const { showId, officer, sky, nare } = await committedCast();
  const built = await save(showId, officer, 0, [segment('하나', [sky]), segment('둘'), segment('셋', [nare]), segment('넷')]);
  const [one, , three, four] = built.segments;
  await save(showId, officer, 1, [back(three), back(one), segment('새 무대'), back(four)]);
  await start(three.segmentId);
  await save(showId, officer, 2, [back((await read(showId, officer)).segments[0]), back(four)]);
  const gaps = await db().execute(
    sql`SELECT show_id FROM segments WHERE show_id = ${showId} GROUP BY show_id HAVING max(position) <> count(*)`,
  );
  const live = await db().execute(
    sql`SELECT show_id FROM segments WHERE show_id = ${showId} AND status = 'LIVE' GROUP BY show_id HAVING count(*) > 1`,
  );
  const outOfOrder = await db().execute(sql`
    SELECT later.id FROM segments AS later
    JOIN segments AS earlier ON earlier.show_id = later.show_id AND earlier.position < later.position
    WHERE later.show_id = ${showId} AND earlier.status = 'SCHEDULED' AND later.status <> 'SCHEDULED'`);
  assert.deepEqual([gaps.rows, live.rows, outOfOrder.rows], [[], [], []]);
  const final = await read(showId, officer);
  assert.deepEqual(final.segments.map(({ title, position }) => [title, position]), [
    ['셋', 1],
    ['넷', 2],
  ]);
});
