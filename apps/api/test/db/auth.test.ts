// UC-01 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db).
// Requests go through app.inject inside one run() that ends by throwing, so the service joins that
// transaction and nothing is left behind. Races need committed rows: those tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PgInsertValue } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { slowHash, tokenHash, newVerificationToken } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import {
  accounts,
  accountSessions,
  artists,
  clubMembers,
  clubs,
  emailVerifications,
  outboxEvents,
  showArtists,
  shows,
  showParticipants,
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

const newEmail = (label = 'staff') => `uc01-${label}-${randomBytes(5).toString('hex')}@example.com`;
const password = 'correct horse battery';

type Method = 'GET' | 'POST' | 'DELETE';
function call(method: Method, url: string, payload?: object, token?: string, client?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (client) headers['x-forwarded-for'] = client;
  return app.inject({ method, url, payload, headers });
}

const requestCode = (email: string) => call('POST', '/studio/email-verifications', { email });
const confirm = (verificationId: string, verificationCode: string) =>
  call('POST', `/studio/email-verifications/${verificationId}/confirm`, { verificationCode });
const birthDate = '2000-01-01';
const createAccount = (verificationToken: string, name = '손수민') =>
  call('POST', '/studio/accounts', { verificationToken, name, password, birthDate });
const logIn = (email: string, pass = password) => call('POST', '/studio/sessions', { email, password: pass });

// The code in the newest verification mail event for this address, as the worker would send it.
async function mailedCode(email: string): Promise<string> {
  const [row] = await db()
    .select({ payload: outboxEvents.payload })
    .from(outboxEvents)
    .where(and(eq(outboxEvents.kind, 'EMAIL_VERIFICATION'), sql`${outboxEvents.payload}->>'to' = ${email}`))
    .orderBy(sql`${outboxEvents.id} DESC`)
    .limit(1);
  assert.ok(row, `no mail event for ${email}`);
  return (row.payload as { verificationCode: string }).verificationCode;
}

async function signUp(email = newEmail()) {
  const started = await requestCode(email);
  assert.equal(started.statusCode, 202, started.body);
  const { verificationId } = started.json();
  const confirmed = await confirm(verificationId, await mailedCode(email));
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  const created = await createAccount(confirmed.json().verificationToken);
  assert.equal(created.statusCode, 201, created.body);
  return created.json() as { sessionToken: string; expiresAt: string; account: { accountId: string; email: string } };
}

const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const seconds = (a: string | Date, b: string | Date) => (new Date(a).getTime() - new Date(b).getTime()) / 1000;

async function backdate(email: string, interval: string) {
  await db().execute(sql`
    UPDATE email_verifications SET created_at = created_at - ${interval}::interval
    WHERE email = ${email}`);
}

test('UC-01: a mailed code confirms the email, makes the account and signs it in', async () => {
  await rolledBack(async () => {
    const email = newEmail();
    const started = await requestCode(`  ${email.toUpperCase()} `);
    assert.equal(started.statusCode, 202, started.body);
    const body = started.json();
    assert.deepEqual(Object.keys(body).sort(), ['expiresAt', 'resendAvailableAt', 'verificationId']);
    // The code lives ten minutes; the next request is allowed after 60 seconds.
    assert.ok(Math.abs(seconds(body.expiresAt, body.resendAvailableAt) - 540) < 2);

    // The row keeps an argon2id hash of the code and the lowercased email; the mail event has the code.
    const [row] = await db().select().from(emailVerifications).where(eq(emailVerifications.id, body.verificationId));
    const code = await mailedCode(email);
    assert.equal(row.email, email);
    assert.equal(row.purpose, 'ACCOUNT');
    assert.match(row.secretHash, /^\$argon2id\$/);
    assert.ok(!row.secretHash.includes(code));

    const confirmed = await confirm(body.verificationId, code);
    assert.equal(confirmed.statusCode, 200, confirmed.body);
    const { verificationToken, expiresAt } = confirmed.json();
    assert.match(verificationToken, /^[A-Za-z0-9_-]{64}$/);
    const [verified] = await db().select().from(emailVerifications).where(eq(emailVerifications.id, body.verificationId));
    assert.equal(verified.secretHash, tokenHash(verificationToken));
    assert.ok(verified.verifiedAt);
    assert.ok(Math.abs(seconds(expiresAt, verified.verifiedAt) - 1800) < 2);

    const created = await createAccount(verificationToken, '  손수민 ');
    assert.equal(created.statusCode, 201, created.body);
    const session = created.json();
    assert.match(session.sessionToken, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(Object.keys(session.account).sort(), ['accountId', 'email', 'name', 'photoUrl']);
    assert.equal(session.account.photoUrl, null);
    assert.equal(session.account.email, email);
    assert.equal(session.account.name, '손수민');

    const [account] = await db().select().from(accounts).where(eq(accounts.email, email));
    assert.match(account.passwordHash, /^\$argon2id\$/);
    const [stored] = await db().select().from(accountSessions).where(eq(accountSessions.accountId, account.id));
    assert.equal(stored.tokenHash, tokenHash(session.sessionToken));
    // A new session ends 7 days after its first use.
    assert.ok(Math.abs(seconds(session.expiresAt, stored.lastUsedAt) - 7 * 86_400) < 1);

    const me = await call('GET', '/studio/me', undefined, session.sessionToken);
    assert.equal(me.statusCode, 200, me.body);
    assert.deepEqual(me.json(), { account: session.account, isStageAdmin: false, needsProfileSetup: true, clubs: [], shows: [] });
  });
});

test('an email that has an account is sent to login: requesting a code and signing up again are 409', async () => {
  await rolledBack(async () => {
    const email = newEmail();
    const started = await requestCode(email);
    const { verificationToken } = (await confirm(started.json().verificationId, await mailedCode(email))).json();
    assert.equal((await createAccount(verificationToken)).statusCode, 201);

    const again = await requestCode(email.toUpperCase());
    assert.equal(again.statusCode, 409);
    assert.equal(again.json().code, 'EMAIL_ALREADY_REGISTERED');
    // The token works until it expires, but the email is taken (R1).
    const twice = await createAccount(verificationToken);
    assert.equal(twice.statusCode, 409);
    assert.equal(twice.json().code, 'EMAIL_ALREADY_REGISTERED');
    assert.equal((await db().select().from(accounts).where(eq(accounts.email, email))).length, 1);
  });
});

test('R5: each wrong code counts down, and after five even the right code is expired', async () => {
  await rolledBack(async () => {
    const email = newEmail();
    const { verificationId } = (await requestCode(email)).json();
    const code = await mailedCode(email);
    for (const remaining of [4, 3, 2, 1, 0]) {
      const response = await confirm(verificationId, wrongCode(code));
      assert.equal(response.statusCode, 422);
      assert.deepEqual(
        [response.json().code, response.json().remainingAttempts],
        ['VERIFICATION_CODE_MISMATCH', remaining],
      );
    }
    const late = await confirm(verificationId, code);
    assert.equal(late.statusCode, 410);
    assert.equal(late.json().code, 'VERIFICATION_EXPIRED');
    const [row] = await db().select().from(emailVerifications).where(eq(emailVerifications.id, verificationId));
    assert.equal(row.attemptCount, 5);

    const unknown = await confirm(uuidv7(), code);
    assert.equal(unknown.statusCode, 404);
    assert.equal(unknown.json().code, 'NOT_FOUND');
  });
});

test('R5: a code succeeds once, ends after ten minutes, and a new code ends the open one', async () => {
  await rolledBack(async () => {
    const email = newEmail();
    const first = (await requestCode(email)).json().verificationId;
    const firstCode = await mailedCode(email);
    assert.equal((await confirm(first, firstCode)).statusCode, 200);
    assert.equal((await confirm(first, firstCode)).statusCode, 410);

    await backdate(email, '2 minutes');
    const second = (await requestCode(email)).json().verificationId;
    const secondCode = await mailedCode(email);
    await backdate(email, '2 minutes');
    const third = (await requestCode(email)).json().verificationId;
    // The second code was never confirmed, so the third one ended it. The confirmed first one stays.
    assert.equal((await confirm(second, secondCode)).statusCode, 410);

    await db().execute(sql`
      UPDATE email_verifications SET expires_at = statement_timestamp() - interval '1 second' WHERE id = ${third}`);
    assert.equal((await confirm(third, await mailedCode(email))).statusCode, 410);
    // An attempt on an ended code is not counted.
    const [row] = await db().select().from(emailVerifications).where(eq(emailVerifications.id, third));
    assert.equal(row.attemptCount, 0);
  });
});

test('one email gets a code every 60 seconds and ten a day, counted per purpose', async () => {
  await rolledBack(async () => {
    const email = newEmail();
    assert.equal((await requestCode(email)).statusCode, 202);
    const soon = await requestCode(email);
    assert.equal(soon.statusCode, 429);
    assert.equal(soon.json().code, 'RATE_LIMITED');
    const wait = Number(soon.headers['retry-after']);
    assert.ok(wait >= 59 && wait <= 60, String(wait));

    // Nine more spread over the last day make ten: the next waits until the oldest is a day old.
    await backdate(email, '23 hours');
    for (let i = 0; i < 9; i++) {
      await db().insert(emailVerifications).values({
        purpose: 'ACCOUNT',
        email,
        secretHash: 'x',
        expiresAt: sql`statement_timestamp()`,
        createdAt: sql`statement_timestamp() - make_interval(mins => ${10 + i})`,
      });
    }
    const full = await requestCode(email);
    assert.equal(full.statusCode, 429);
    const untilOldest = Number(full.headers['retry-after']);
    assert.ok(untilOldest > 3500 && untilOldest <= 3600, String(untilOldest));

    // A day later the oldest is out of the window.
    await backdate(email, '1 hour');
    assert.equal((await requestCode(email)).statusCode, 202);

    // Attendee codes for the same email do not use up account requests.
    const other = newEmail('attendee');
    for (let i = 0; i < 10; i++) {
      await db().insert(emailVerifications).values({
        purpose: 'ATTENDEE',
        email: other,
        secretHash: 'x',
        expiresAt: sql`statement_timestamp()`,
      });
    }
    assert.equal((await requestCode(other)).statusCode, 202);
  });
});

test('only a confirmed, unexpired ACCOUNT token with the right secret makes an account', async () => {
  await rolledBack(async () => {
    const insertVerified = async (purpose: 'ACCOUNT' | 'ATTENDEE', expires = "interval '30 minutes'") => {
      const id = uuidv7();
      const token = newVerificationToken(id);
      await db().insert(emailVerifications).values({
        id,
        purpose,
        email: newEmail(purpose.toLowerCase()),
        secretHash: tokenHash(token),
        verifiedAt: sql`statement_timestamp()`,
        expiresAt: sql`statement_timestamp() + ${sql.raw(expires)}`,
      });
      return { id, token };
    };
    const attendee = await insertVerified('ATTENDEE');
    const expired = await insertVerified('ACCOUNT', "interval '-1 second'");
    const valid = await insertVerified('ACCOUNT');
    const forged = newVerificationToken(valid.id);
    for (const token of [attendee.token, expired.token, forged, newVerificationToken(uuidv7())]) {
      const response = await createAccount(token);
      assert.equal(response.statusCode, 401);
      assert.equal(response.json().code, 'UNAUTHENTICATED');
    }
    // Not yet confirmed: the code hash is no token.
    const email = newEmail();
    const { verificationId } = (await requestCode(email)).json();
    assert.equal((await createAccount(newVerificationToken(verificationId))).statusCode, 401);
    assert.equal((await createAccount(valid.token)).statusCode, 201);
  });
});

test('login: a wrong password and an unknown email are the same 401; the right one opens a session', async () => {
  await rolledBack(async () => {
    const { account } = await signUp();
    for (const response of [await logIn(account.email, 'wrong password'), await logIn(newEmail('nobody'))]) {
      assert.equal(response.statusCode, 401);
      assert.equal(response.json().code, 'INVALID_CREDENTIALS');
    }

    // An ended session of this account is cleared on the next login; a live one stays.
    await db().execute(sql`
      UPDATE account_sessions SET last_used_at = statement_timestamp() - interval '8 days',
        created_at = statement_timestamp() - interval '8 days'
      WHERE account_id = ${account.accountId}`);
    const second = await logIn(account.email.toUpperCase());
    assert.equal(second.statusCode, 201, second.body);
    assert.deepEqual(second.json().account, account);
    const third = await logIn(account.email);
    const rows = await db().select().from(accountSessions).where(eq(accountSessions.accountId, account.accountId));
    assert.deepEqual(
      rows.map((row) => row.tokenHash).sort(),
      [tokenHash(second.json().sessionToken), tokenHash(third.json().sessionToken)].sort(),
    );
  });
});

test('a session ends 7 days after last use or 30 days after login, and is touched at most hourly', async () => {
  await rolledBack(async () => {
    const { sessionToken, account } = await signUp();
    const me = () => call('GET', '/studio/me', undefined, sessionToken);
    const lastUsed = async () =>
      (await db().select().from(accountSessions).where(eq(accountSessions.accountId, account.accountId)))[0].lastUsedAt;
    const setSession = (set: ReturnType<typeof sql>) =>
      db().execute(sql`UPDATE account_sessions SET ${set} WHERE account_id = ${account.accountId}`);

    await setSession(sql`last_used_at = statement_timestamp() - interval '30 minutes'`);
    const recent = await lastUsed();
    assert.equal((await me()).statusCode, 200);
    assert.deepEqual(await lastUsed(), recent);

    await setSession(sql`last_used_at = statement_timestamp() - interval '6 days 23 hours'`);
    const old = await lastUsed();
    assert.equal((await me()).statusCode, 200);
    assert.ok((await lastUsed()).getTime() - old.getTime() > 6 * 86_400_000);

    await setSession(sql`last_used_at = statement_timestamp() - interval '7 days'`);
    assert.equal((await me()).statusCode, 401);

    await setSession(sql`created_at = statement_timestamp() - interval '30 days', last_used_at = statement_timestamp(),
      expires_at = statement_timestamp() - interval '1 second'`);
    const ended = await me();
    assert.equal(ended.statusCode, 401);
    assert.equal(ended.json().code, 'UNAUTHENTICATED');
  });
});

test('logout ends that session only', async () => {
  await rolledBack(async () => {
    const { sessionToken, account } = await signUp();
    const other = (await logIn(account.email)).json().sessionToken;
    assert.equal((await call('DELETE', '/studio/sessions/current', undefined, sessionToken)).statusCode, 204);
    assert.equal((await call('GET', '/studio/me', undefined, sessionToken)).statusCode, 401);
    assert.equal((await call('DELETE', '/studio/sessions/current', undefined, sessionToken)).statusCode, 401);
    assert.equal((await call('GET', '/studio/me', undefined, other)).statusCode, 200);
  });
});

test('/studio/me lists clubs by name, the shows where the account has a role and every show of its officer clubs', async () => {
  await rolledBack(async () => {
    const { sessionToken, account } = await signUp();
    const tag = randomBytes(4).toString('hex');
    const [drama, band] = await db()
      .insert(clubs)
      .values([
        { slug: `drama-${tag}`, name: '연극부', genre: 'THEATER' },
        { slug: `band-${tag}`, name: '밴드부', genre: 'BAND' },
      ])
      .returning({ id: clubs.id });
    await db().insert(clubMembers).values([
      { clubId: drama.id, accountId: account.accountId, role: 'OFFICER' },
      { clubId: band.id, accountId: account.accountId, role: 'MEMBER' },
    ]);
    // A published show whose planned end has passed has ended by the API's clock and goes last (R49).
    const hour = 3600 * 1000;
    const pastStart = new Date(Math.floor(Date.now() / 1000) * 1000 - 3 * hour);
    const pastEnd = new Date(pastStart.getTime() + 2 * hour);
    const [spring, winter, other, unassigned, past] = await db()
      .insert(shows)
      .values([
        {
          clubId: drama.id, slug: 'spring', name: '봄 정기공연', ticketingMode: 'FREE_GENERAL_ADMISSION',
          startsAt: new Date('2027-04-01T10:00:00Z'), endsAt: new Date('2027-04-01T12:00:00Z'),
          venueName: '학생회관 소극장', accentColor: '#FFB5D6',
        },
        { clubId: band.id, slug: 'winter', name: '겨울 공연', ticketingMode: 'NONE' },
        { clubId: drama.id, slug: 'other', name: '역할 없는 공연', ticketingMode: 'NONE' },
        { clubId: band.id, slug: 'unassigned', name: '부원 공연', ticketingMode: 'NONE' },
        {
          clubId: drama.id, slug: 'past', name: '가을 공연', ticketingMode: 'NONE', status: 'PUBLISHED',
          publishedAt: new Date(pastStart.getTime() - 24 * hour), startsAt: pastStart, endsAt: pastEnd, venueName: '강당',
          // What publishing needs (R58).
          description: '봄을 여는 무대', venueGuide: '정문에서 오른쪽', notice: '음식물 반입 금지',
        },
      ])
      .returning({ id: shows.id });
    // The artist role is never stored: the account's linked profile is in the lineup (decision 18).
    const [profile] = await db()
      .insert(artists)
      .values({ clubId: drama.id, slug: `me-${tag}`, name: '나', accountId: account.accountId })
      .returning({ id: artists.id });
    await db().insert(showArtists).values({ showId: spring.id, clubId: drama.id, artistId: profile.id });
    await db().insert(showParticipants).values([
      { showId: spring.id, clubId: drama.id, accountId: account.accountId, role: 'LEAD' },
      { showId: winter.id, clubId: band.id, accountId: account.accountId, role: 'STAFF' },
    ]);

    const me = await call('GET', '/studio/me', undefined, sessionToken);
    assert.equal(me.statusCode, 200, me.body);
    const body = me.json();
    assert.deepEqual(body.clubs, [
      { clubId: band.id, slug: `band-${tag}`, name: '밴드부', genre: 'BAND', role: 'MEMBER' },
      { clubId: drama.id, slug: `drama-${tag}`, name: '연극부', genre: 'THEATER', role: 'OFFICER' },
    ]);
    assert.deepEqual(body.shows, [
      {
        showId: spring.id, clubId: drama.id, clubSlug: `drama-${tag}`, slug: 'spring', name: '봄 정기공연',
        status: 'DRAFT', startsAt: '2027-04-01T10:00:00.000Z', endsAt: '2027-04-01T12:00:00.000Z', phase: null,
        ticketingMode: 'FREE_GENERAL_ADMISSION', venueName: '학생회관 소극장', accentColor: '#FFB5D6',
        // R55: an officer is staff in every show of its club, with no stored row. ARTIST comes from the lineup.
        roles: ['LEAD', 'STAFF', 'ARTIST'],
      },
      {
        showId: winter.id, clubId: band.id, clubSlug: `band-${tag}`, slug: 'winter', name: '겨울 공연',
        status: 'DRAFT', startsAt: null, endsAt: null, phase: null, ticketingMode: 'NONE', venueName: null, accentColor: null,
        roles: ['STAFF'],
      },
      // Every show of an officer's club is listed, with the staff role at least (D48).
      {
        showId: other.id, clubId: drama.id, clubSlug: `drama-${tag}`, slug: 'other', name: '역할 없는 공연',
        status: 'DRAFT', startsAt: null, endsAt: null, phase: null, ticketingMode: 'NONE', venueName: null, accentColor: null,
        roles: ['STAFF'],
      },
      // Ended: after every show not ended, though its date is the earliest. Its status stays PUBLISHED.
      {
        showId: past.id, clubId: drama.id, clubSlug: `drama-${tag}`, slug: 'past', name: '가을 공연',
        status: 'PUBLISHED', startsAt: pastStart.toISOString(), endsAt: pastEnd.toISOString(), phase: 'ENDED',
        ticketingMode: 'NONE', venueName: '강당', accentColor: null, roles: ['STAFF'],
      },
    ]);
    // In a club where it is a member, a show without a show role is not its show.
    assert.ok(!JSON.stringify(body).includes(unassigned.id));
  });
});

// The races below commit, so they make their own rows and delete them afterwards.
async function committedVerification(email: string, values: Partial<PgInsertValue<typeof emailVerifications>>) {
  const id = uuidv7();
  await db().insert(emailVerifications).values({
    id,
    purpose: 'ACCOUNT',
    email,
    secretHash: 'x',
    expiresAt: sql`statement_timestamp() + interval '10 minutes'`,
    ...values,
  });
  return id;
}

async function removeCommitted(emails: string[]) {
  const made = await db().select({ id: accounts.id }).from(accounts).where(inArray(accounts.email, emails));
  if (made.length > 0) {
    await db().delete(accountSessions).where(inArray(accountSessions.accountId, made.map((row) => row.id)));
    await db().delete(accounts).where(inArray(accounts.id, made.map((row) => row.id)));
  }
  await db().delete(emailVerifications).where(inArray(emailVerifications.email, emails));
  await db().delete(outboxEvents).where(inArray(sql`${outboxEvents.payload}->>'to'`, emails));
}

const statuses = (responses: { statusCode: number }[]) =>
  responses.map((response) => response.statusCode).sort((a, b) => a - b);

test('R5: guesses sent at once are counted one by one and never pass five', async (t) => {
  const email = newEmail('race');
  t.after(() => removeCommitted([email]));
  const id = await committedVerification(email, { secretHash: await slowHash('111111') });
  const responses = await Promise.all(Array.from({ length: 8 }, () => confirm(id, '222222')));
  assert.deepEqual(statuses(responses), [410, 410, 410, 422, 422, 422, 422, 422]);
  const remaining = responses.filter((r) => r.statusCode === 422).map((r) => r.json().remainingAttempts);
  assert.deepEqual(remaining.sort(), [0, 1, 2, 3, 4]);
});

test('R5: the right code sent at once succeeds once', async (t) => {
  const email = newEmail('race');
  t.after(() => removeCommitted([email]));
  const id = await committedVerification(email, { secretHash: await slowHash('333333') });
  const responses = await Promise.all(Array.from({ length: 4 }, () => confirm(id, '333333')));
  assert.deepEqual(statuses(responses), [200, 410, 410, 410]);
});

test('R1: two sign-ups with one token at once make one account', async (t) => {
  const email = newEmail('race');
  t.after(() => removeCommitted([email]));
  const id = uuidv7();
  const token = newVerificationToken(id);
  await committedVerification(email, {
    id,
    secretHash: tokenHash(token),
    verifiedAt: sql`statement_timestamp()`,
    expiresAt: sql`statement_timestamp() + interval '30 minutes'`,
  });
  const responses = await Promise.all([createAccount(token), createAccount(token)]);
  assert.deepEqual(statuses(responses), [201, 409]);
  assert.equal((await db().select().from(accounts).where(eq(accounts.email, email))).length, 1);
});

test('two code requests for one email at once send one code', async (t) => {
  const email = newEmail('race');
  t.after(() => removeCommitted([email]));
  const responses = await Promise.all([requestCode(email), requestCode(email)]);
  assert.deepEqual(statuses(responses), [202, 429]);
  const rows = await db().select().from(emailVerifications).where(eq(emailVerifications.email, email));
  assert.equal(rows.length, 1);
});
