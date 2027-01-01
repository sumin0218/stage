// UC-08 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db): the inventory of
// a show with free general admission, who may set it, R22–R24 and the lineup rule for quotas (R50).
// Most tests run inside one run() that ends by throwing, so nothing is left behind. Races need committed
// rows and separate transactions: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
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
  clubMembers,
  clubs,
  cueSheets,
  inventories,
  inviteLinks,
  inviteQuotas,
  showArtists,
  showParticipants,
  shows,
  ticketAllocations,
  tickets,
} from '../../src/database/schema.js';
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
  token: string;
}

async function staff(name: string): Promise<Staff> {
  const [row] = await db()
    .insert(accounts)
    .values({ email: `uc08-${hex()}@example.com`, name, passwordHash })
    .returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row!.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row!.id, token };
}

type Method = 'GET' | 'PUT' | 'POST';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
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

// A club with its president, an officer and a member, a draft show with free general admission whose
// lineup holds 하늘 트리오 and 이나래, assigned in that order, and DJ SO, an artist of the club off the
// lineup. The lineup reads by name (decision 28), so 이나래 comes first whatever the assigning order.
async function stage(ticketingMode: 'FREE_GENERAL_ADMISSION' | 'NONE' = 'FREE_GENERAL_ADMISSION'): Promise<Stage> {
  const president = await staff('손수민');
  const officer = await staff('임원');
  const member = await staff('정다온');
  const [club] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc08-${hex()}`, name: '랩인' }).returning({ id: clubs.id });
  const clubId = club!.id;
  await db().insert(clubMembers).values([
    { clubId, accountId: president.accountId, role: 'PRESIDENT' },
    { clubId, accountId: officer.accountId, role: 'OFFICER' },
    { clubId, accountId: member.accountId, role: 'MEMBER' },
  ]);
  const created = await call('POST', `/studio/clubs/${clubId}/shows`, president, {
    slug: `show-${hex()}`,
    name: '봄 정기공연',
    ticketingMode,
  });
  assert.equal(created.statusCode, 201, created.body);
  const showId = (created.json() as { showId: string }).showId;
  const profile = async (name: string) => {
    const [row] = await db().insert(artists).values({ clubId, slug: `artist-${hex()}`, name }).returning({ id: artists.id });
    return row!.id;
  };
  const nare = await profile('이나래');
  const sky = await profile('하늘 트리오');
  const guest = await profile('DJ SO');
  for (const artistId of [sky, nare]) {
    const assigned = await call('PUT', `/studio/shows/${showId}/artists/${artistId}`, officer);
    assert.equal(assigned.statusCode, 200, assigned.body);
  }
  return { clubId, president, officer, member, showId, nare, sky, guest };
}

const inventoryUrl = (showId: string) => `/studio/shows/${showId}/inventory`;

const body = (
  allocations: [number, number, number, number],
  inviteQuotas: { artistId: string; quota: number }[] = [],
  capacity = 100,
  bookingOpensAt: string | null = '2027-03-01T19:00:00+09:00',
) => ({
  capacity,
  bookingOpensAt,
  allocations: (['GENERAL', 'PERFORMER_INVITE', 'GUEST_INVITE', 'WALK_IN'] as const).map((ticketType, index) => ({
    ticketType,
    allocation: allocations[index],
  })),
  inviteQuotas,
});

async function save(s: Stage, payload: object, who: Staff = s.officer) {
  const response = await call('PUT', inventoryUrl(s.showId), who, payload);
  assert.equal(response.statusCode, 200, response.body);
  return response.json() as Inventory;
}

interface Status {
  validCount: number;
  held: number;
  remaining: number;
}

interface Inventory {
  showId: string;
  capacity: number;
  bookingOpensAt: string | null;
  allocations: ({ ticketType: string; allocation: number } & Status)[];
  inviteQuotas: ({ artistId: string; name: string; quota: number } & Status)[];
  updatedAt: string;
}

const allocationsOf = (inventory: Inventory) =>
  inventory.allocations.map(({ ticketType, allocation, validCount, held, remaining }) => [ticketType, allocation, validCount, held, remaining]);
const quotasOf = (inventory: Inventory) =>
  inventory.inviteQuotas.map(({ name, quota, validCount, held, remaining }) => [name, quota, validCount, held, remaining]);

async function quotaRows(showId: string) {
  const rows = await db().select().from(inviteQuotas).where(eq(inviteQuotas.showId, showId));
  return new Map(rows.map((row) => [row.artistId, row.quota]));
}

test('UC-08: an officer sets the inventory; the first save makes it and reading it gives it back', async () => {
  await rolledBack(async () => {
    const s = await stage();
    expectProblem(await call('GET', inventoryUrl(s.showId), s.officer), 404, 'NOT_FOUND');

    const saved = await save(s, body([60, 20, 10, 10], [{ artistId: s.sky, quota: 8 }, { artistId: s.nare, quota: 12 }]));
    assert.deepEqual(Object.keys(saved).sort(), ['allocations', 'bookingOpensAt', 'capacity', 'inviteQuotas', 'showId', 'updatedAt']);
    assert.equal(saved.showId, s.showId);
    assert.equal(saved.capacity, 100);
    assert.equal(saved.bookingOpensAt, '2027-03-01T10:00:00.000Z');
    assert.deepEqual(allocationsOf(saved), [
      ['GENERAL', 60, 0, 0, 60],
      ['PERFORMER_INVITE', 20, 0, 0, 20],
      ['GUEST_INVITE', 10, 0, 0, 10],
      ['WALK_IN', 10, 0, 0, 10],
    ]);
    // By name in 가나다 order, whatever order the artists were assigned or the quotas came in (decision 28).
    assert.deepEqual(quotasOf(saved), [
      ['이나래', 12, 0, 0, 12],
      ['하늘 트리오', 8, 0, 0, 8],
    ]);
    assert.deepEqual((await call('GET', inventoryUrl(s.showId), s.president)).json(), saved);
    assert.equal((await db().select().from(inventories).where(eq(inventories.showId, s.showId))).length, 1);
    assert.equal((await db().select().from(ticketAllocations).where(eq(ticketAllocations.showId, s.showId))).length, 4);

    // A performer left out has no quota; its row goes, as no invite link points at it.
    const again = await save(s, body([70, 12, 8, 10], [{ artistId: s.nare, quota: 12 }], 100, null));
    assert.equal(again.bookingOpensAt, null);
    assert.deepEqual(quotasOf(again), [
      ['이나래', 12, 0, 0, 12],
      ['하늘 트리오', 0, 0, 0, 0],
    ]);
    assert.deepEqual([...(await quotaRows(s.showId))], [[s.nare, 12]]);
    // An empty lineup and no quotas are fine too.
    const empty = await save(s, body([0, 0, 0, 0], [], 0));
    assert.deepEqual(allocationsOf(empty).map((row) => row[1]), [0, 0, 0, 0]);
  });
});

test('UC-08: only officers of the club that runs a show with tickets set its inventory, before it ends', async () => {
  await rolledBack(async () => {
    const s = await stage();
    const payload = body([60, 20, 10, 10]);
    // A member and an officer of another club are refused.
    for (const who of [s.member, (await stage()).officer]) {
      expectProblem(await call('PUT', inventoryUrl(s.showId), who, payload), 403, 'FORBIDDEN');
      expectProblem(await call('GET', inventoryUrl(s.showId), who), 403, 'FORBIDDEN');
    }
    expectProblem(await call('PUT', inventoryUrl(uuidv7()), s.officer, payload), 404, 'NOT_FOUND');
    expectProblem(await call('GET', inventoryUrl('not-a-uuid'), s.officer), 400, 'VALIDATION_FAILED');
    assert.equal((await db().select().from(inventories).where(eq(inventories.showId, s.showId))).length, 0);

    // A show without tickets has no inventory.
    const free = await stage('NONE');
    expectProblem(await call('PUT', inventoryUrl(free.showId), free.officer, payload), 409, 'TICKETING_DISABLED');
    expectProblem(await call('GET', inventoryUrl(free.showId), free.officer), 409, 'TICKETING_DISABLED');

    // Decision 16: once the show has ended by its schedule the inventory still reads but does not change.
    await save(s, payload, s.president);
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
    const refused = expectProblem(await call('PUT', inventoryUrl(s.showId), s.officer, body([50, 20, 10, 10])), 409, 'INVALID_SHOW_STATUS');
    assert.deepEqual([refused.showStatus, refused.showPhase], ['PUBLISHED', 'ENDED']);
    assert.equal((await call('GET', inventoryUrl(s.showId), s.officer)).json().allocations[0].allocation, 60);
  });
});

test('R22, R24, R50: totals over the capacity or the invite allocation and quotas for strangers change nothing', async () => {
  await rolledBack(async () => {
    const s = await stage();
    const before = await save(s, body([60, 20, 10, 10], [{ artistId: s.nare, quota: 10 }]));

    expectProblem(await call('PUT', inventoryUrl(s.showId), s.officer, body([60, 20, 10, 11])), 422, 'CAPACITY_EXCEEDED');
    expectProblem(await call('PUT', inventoryUrl(s.showId), s.officer, body([60, 20, 10, 10], [], 99)), 422, 'CAPACITY_EXCEEDED');
    expectProblem(
      await call('PUT', inventoryUrl(s.showId), s.officer, body([60, 20, 10, 10], [{ artistId: s.nare, quota: 15 }, { artistId: s.sky, quota: 6 }])),
      422,
      'INVITE_QUOTA_OVER_ALLOCATION',
    );
    // DJ SO is the club's but off the lineup; another club's artist and an unknown id are no artists of the show.
    const elsewhere = await stage();
    for (const artistId of [s.guest, elsewhere.nare, uuidv7()]) {
      const problem = expectProblem(
        await call('PUT', inventoryUrl(s.showId), s.officer, body([60, 20, 10, 10], [{ artistId, quota: 1 }])),
        422,
        'REFERENCE_NOT_FOUND',
      );
      assert.deepEqual([problem.field, problem.artistId], ['artistId', artistId]);
    }
    assert.deepEqual((await call('GET', inventoryUrl(s.showId), s.officer)).json(), before);
  });
});

test('malformed saves are 400', async () => {
  await rolledBack(async () => {
    const s = await stage();
    const four = body([1, 1, 1, 1]).allocations;
    const cases: [object, string][] = [
      [{ ...body([1, 1, 1, 1]), allocations: four.slice(0, 3) }, 'allocations'],
      [{ ...body([1, 1, 1, 1]), allocations: [...four.slice(0, 3), { ticketType: 'GENERAL', allocation: 1 }] }, 'allocations[3]'],
      [{ ...body([1, 1, 1, 1]), allocations: [...four.slice(0, 3), { ticketType: 'VIP', allocation: 1 }] }, 'allocations[3].ticketType'],
      [body([-1, 1, 1, 1]), 'allocations[0].allocation'],
      [body([1.5, 1, 1, 1]), 'allocations[0].allocation'],
      [body([100_001, 1, 1, 1], [], 200_000), 'allocations[0].allocation'],
      [body([1, 1, 1, 1], [], -1), 'capacity'],
      [body([1, 1, 1, 1], [{ artistId: s.nare, quota: 1 }, { artistId: s.nare, quota: 2 }]), 'inviteQuotas[1]'],
      [body([1, 1, 1, 1], [{ artistId: 'nare', quota: 1 }]), 'inviteQuotas[0].artistId'],
      [body([1, 1, 1, 1], [], 10, '2027-03-01T19:00:00'), 'bookingOpensAt'],
      [{ capacity: 10, allocations: four, inviteQuotas: [] }, 'bookingOpensAt'],
    ];
    for (const [payload, field] of cases) {
      const problem = expectProblem(await call('PUT', inventoryUrl(s.showId), s.officer, payload), 400, 'VALIDATION_FAILED');
      const fields = (problem.errors as { field: string }[]).map((error) => error.field);
      assert.ok(fields.includes(field), `${JSON.stringify(payload)}: ${fields.join(', ')}`);
    }
    assert.equal((await db().select().from(inventories).where(eq(inventories.showId, s.showId))).length, 0);
  });
});

// Issued tickets and invite links put in directly: UC-09, UC-24 and UC-25 come later. The valid counts
// follow the tickets as R25 asks.
async function link(s: Stage, ticketType: 'PERFORMER_INVITE' | 'GUEST_INVITE', state: 'held' | 'expired' | 'revoked' | 'used', artistId?: string) {
  const id = uuidv7();
  const times =
    state === 'expired'
      ? { createdAt: sql`now() - interval '2 days'`, expiresAt: sql`now() - interval '1 day'` }
      : { expiresAt: sql`now() + interval '7 days'` };
  await db().insert(inviteLinks).values({
    id,
    showId: s.showId,
    ticketType,
    artistId: artistId ?? null,
    token: `token-${hex()}`,
    createdByAccountId: s.officer.accountId,
    ...times,
    ...(state === 'revoked' ? { status: 'REVOKED' as const, revokedAt: sql`now()` } : {}),
    ...(state === 'used' ? { status: 'USED' as const, usedAt: sql`now()` } : {}),
  });
  if (state === 'used') await ticket(s, ticketType, id);
}

async function ticket(s: Stage, ticketType: 'GENERAL' | 'PERFORMER_INVITE' | 'GUEST_INVITE', inviteLinkId?: string) {
  await db().insert(tickets).values({
    showId: s.showId,
    ticketType,
    verifiedEmail: `fan-${hex()}@example.com`,
    qrToken: `qr-${hex()}`,
    inviteLinkId: inviteLinkId ?? null,
  });
  await db()
    .update(ticketAllocations)
    .set({ validCount: sql`${ticketAllocations.validCount} + 1` })
    .where(and(eq(ticketAllocations.showId, s.showId), eq(ticketAllocations.ticketType, ticketType)));
}

test('R23: allocations never go below the valid tickets and the unused, unexpired links of their type', async () => {
  await rolledBack(async () => {
    const s = await stage();
    await save(s, body([10, 6, 4, 0], [{ artistId: s.nare, quota: 4 }, { artistId: s.sky, quota: 2 }]));
    for (let n = 0; n < 3; n++) await ticket(s, 'GENERAL');
    await link(s, 'GUEST_INVITE', 'held');
    await link(s, 'GUEST_INVITE', 'used');
    await link(s, 'GUEST_INVITE', 'expired');
    await link(s, 'GUEST_INVITE', 'revoked');
    await link(s, 'PERFORMER_INVITE', 'held', s.nare);
    await link(s, 'PERFORMER_INVITE', 'held', s.nare);
    await link(s, 'PERFORMER_INVITE', 'used', s.nare);

    const read = (await call('GET', inventoryUrl(s.showId), s.officer)).json() as Inventory;
    assert.deepEqual(allocationsOf(read), [
      ['GENERAL', 10, 3, 0, 7],
      ['PERFORMER_INVITE', 6, 1, 2, 3],
      ['GUEST_INVITE', 4, 1, 1, 2],
      ['WALK_IN', 0, 0, 0, 0],
    ]);
    assert.deepEqual(quotasOf(read), [
      ['이나래', 4, 1, 2, 1],
      ['하늘 트리오', 2, 0, 0, 2],
    ]);

    for (const [allocations, ticketType, minimum] of [
      [[2, 6, 4, 0], 'GENERAL', 3],
      [[10, 2, 4, 0], 'PERFORMER_INVITE', 3],
      [[10, 6, 1, 0], 'GUEST_INVITE', 2],
    ] as const) {
      const problem = expectProblem(await call('PUT', inventoryUrl(s.showId), s.officer, body([...allocations])), 409, 'ALLOCATION_BELOW_USAGE');
      assert.deepEqual([problem.ticketType, problem.minimum], [ticketType, minimum]);
    }
    // Down to exactly what is used is fine. A quota below what its performer uses leaves it nothing.
    const tight = await save(s, body([3, 3, 2, 0], [{ artistId: s.nare, quota: 1 }]));
    assert.deepEqual(allocationsOf(tight).map((row) => row.slice(1)), [[3, 3, 0, 0], [3, 1, 2, 0], [2, 1, 1, 0], [0, 0, 0, 0]]);
    assert.deepEqual(quotasOf(tight), [
      ['이나래', 1, 1, 2, 0],
      ['하늘 트리오', 0, 0, 0, 0],
    ]);

    // Left out, a performer with invite links keeps its row at zero, and off the lineup it is still
    // listed after the lineup and may be sent back.
    await save(s, body([3, 3, 2, 0]));
    assert.deepEqual([...(await quotaRows(s.showId))], [[s.nare, 0]]);
    assert.equal((await call('PUT', `/studio/shows/${s.showId}/artists/${s.guest}`, s.officer)).statusCode, 200);
    const removed = await app.inject({
      method: 'DELETE',
      url: `/studio/shows/${s.showId}/artists/${s.nare}`,
      headers: { authorization: `Bearer ${s.officer.token}` },
    });
    assert.equal(removed.statusCode, 200, removed.body);
    const after = (await call('GET', inventoryUrl(s.showId), s.officer)).json() as Inventory;
    assert.deepEqual(quotasOf(after).map((row) => row[0]), ['하늘 트리오', 'DJ SO', '이나래']);
    const back = await save(s, body([3, 3, 2, 0], [{ artistId: s.nare, quota: 3 }]));
    assert.deepEqual(quotasOf(back)[2], ['이나래', 3, 1, 2, 0]);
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
    if (showIds.length > 0) {
      await db().delete(tickets).where(inArray(tickets.showId, showIds));
      await db().delete(inviteLinks).where(inArray(inviteLinks.showId, showIds));
      await db().delete(inviteQuotas).where(inArray(inviteQuotas.showId, showIds));
      await db().delete(ticketAllocations).where(inArray(ticketAllocations.showId, showIds));
      await db().delete(inventories).where(inArray(inventories.showId, showIds));
      await db().delete(cueSheets).where(inArray(cueSheets.showId, showIds));
    }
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

const statuses = (responses: { statusCode: number }[]) => responses.map((response) => response.statusCode).sort((a, b) => a - b);

test('R22: two officers saving the first inventory at once leave one root, four type rows and the later save', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 4; round++) {
    const s = await committedStage();
    const first = body([60, 20, 10, 10], [{ artistId: s.nare, quota: 20 }]);
    const second = body([50, 10, 20, 20], [{ artistId: s.sky, quota: 10 }]);
    const responses = await Promise.all([call('PUT', inventoryUrl(s.showId), s.officer, first), call('PUT', inventoryUrl(s.showId), s.president, second)]);
    assert.deepEqual(statuses(responses), [200, 200], responses.map((r) => r.body).join(' '));
    assert.equal((await db().select().from(inventories).where(eq(inventories.showId, s.showId))).length, 1);
    assert.equal((await db().select().from(ticketAllocations).where(eq(ticketAllocations.showId, s.showId))).length, 4);
    const final = (await call('GET', inventoryUrl(s.showId), s.officer)).json() as Inventory;
    const general = final.allocations[0]!.allocation;
    assert.ok(general === 60 || general === 50, `round ${round}`);
    // The quotas are those of the same save as the allocations.
    assert.deepEqual([...(await quotaRows(s.showId))], general === 60 ? [[s.nare, 20]] : [[s.sky, 10]]);
  }
});

// A general booking takes a seat with the conditional UPDATE of R23 (docs/domain/aggregates.md, 마지막 한
// 장 경합), here sent directly since UC-24 comes later. Sent at once it always wins against the save, which
// asks more before it locks; a short wait lets the save lock first in some rounds.
const book = async (showId: string, waitMs: number) => {
  await sleep(waitMs);
  return transactions.run(async () => {
    const rows = await db()
      .update(ticketAllocations)
      .set({ validCount: sql`${ticketAllocations.validCount} + 1` })
      .where(
        and(
          eq(ticketAllocations.showId, showId),
          eq(ticketAllocations.ticketType, 'GENERAL'),
          sql`${ticketAllocations.validCount} < ${ticketAllocations.allocation}`,
        ),
      )
      .returning({ validCount: ticketAllocations.validCount });
    return rows.length > 0;
  });
};

test('R23: lowering the general allocation while its last seat is booked leaves one of the two', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 8; round++) {
    const s = await committedStage();
    await save(s, body([5, 0, 0, 0]));
    await db()
      .update(ticketAllocations)
      .set({ validCount: 4 })
      .where(and(eq(ticketAllocations.showId, s.showId), eq(ticketAllocations.ticketType, 'GENERAL')));
    const [lowered, booked] = await Promise.all([call('PUT', inventoryUrl(s.showId), s.officer, body([4, 0, 0, 0])), book(s.showId, [0, 5, 15, 40][round % 4]!)]);
    const [row] = await db()
      .select()
      .from(ticketAllocations)
      .where(and(eq(ticketAllocations.showId, s.showId), eq(ticketAllocations.ticketType, 'GENERAL')));
    if (booked) {
      const problem = expectProblem(lowered, 409, 'ALLOCATION_BELOW_USAGE');
      assert.equal(problem.minimum, 5);
      assert.deepEqual([row!.allocation, row!.validCount], [5, 5], `round ${round}`);
    } else {
      assert.equal(lowered.statusCode, 200, lowered.body);
      assert.deepEqual([row!.allocation, row!.validCount], [4, 4], `round ${round}`);
    }
  }
});
