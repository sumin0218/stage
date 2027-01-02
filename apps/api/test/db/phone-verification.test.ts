// D49, R56, R64, R65 and the account profile against a migrated, isolated PostgreSQL (pnpm db:migrate,
// then pnpm test:db). Texts go to an in-memory sender. Requests go through app.inject inside one run()
// that ends by throwing, so nothing is left behind. Races need committed rows: those tests delete what
// they made. Every request comes from its own client address unless a test says otherwise, so the
// in-memory address limit does not carry from one test to the next.
import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';
import { after, test } from 'node:test';
import { Global, Module } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { appModules } from '../../src/app.module.js';
import { PhoneSendThrottle } from '../../src/auth/domain/phone-send-throttle.js';
import { SMS_LIMITS, type SmsLimits } from '../../src/auth/phone-verification.service.js';
import { newVerificationToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { accounts, accountSessions, campuses, departments, emailVerifications, phoneVerifications, schools } from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import { uuidv7 } from '../../src/database/uuid.js';
import { SMS_SENDER, SmsSendError, type SmsSender } from '../../src/notification/sms-sender.js';
import { StorageModule } from '../../src/storage/storage.module.js';

class MemorySms implements SmsSender {
  readonly sent: { to: string; text: string }[] = [];
  failWith: string | undefined;

  async send(to: string, text: string) {
    if (this.failWith) throw new SmsSendError(this.failWith);
    this.sent.push({ to, text });
  }

  codeFor(phone: string): string {
    const last = this.sent.filter((message) => message.to === phone).at(-1);
    assert.ok(last, `no text to ${phone}`);
    const code = /인증번호 ([0-9]{6}) /.exec(last.text)?.[1];
    assert.ok(code, last.text);
    return code;
  }

  sentTo(phone: string): number {
    return this.sent.filter((message) => message.to === phone).length;
  }
}

const sms = new MemorySms();

@Global()
@Module({ providers: [{ provide: SMS_SENDER, useValue: sms }], exports: [SMS_SENDER] })
class MemorySmsModule {}

@Module({ imports: [...appModules, StorageModule, MemorySmsModule] })
class TestModule {}

requireDatabaseUrl();
const app = await createApp(TestModule, { logger: false });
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

const newEmail = () => `d49-${randomBytes(5).toString('hex')}@example.com`;
const newPhone = () => `010${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
const newClient = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
const dashed = (phone: string) => `${phone.slice(0, 3)}-${phone.slice(3, 7)}-${phone.slice(7)}`;
const password = 'correct horse battery';
const birthDate = '2000-01-01';

type Method = 'GET' | 'POST' | 'PATCH';
function call(method: Method, url: string, payload?: object, options: { session?: string; client?: string } = {}) {
  const headers: Record<string, string> = {};
  if (options.session) headers.authorization = `Bearer ${options.session}`;
  return app.inject({ method, url, payload, headers, remoteAddress: options.client ?? newClient() });
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  const body = response.json() as Record<string, unknown>;
  assert.equal(body.code, code);
  return body;
}

// A confirmed account verification, as if the sign-up had typed the mailed code.
async function emailToken(email = newEmail()) {
  const id = uuidv7();
  const token = newVerificationToken(id);
  await db().insert(emailVerifications).values({
    id,
    purpose: 'ACCOUNT',
    email,
    secretHash: tokenHash(token),
    verifiedAt: sql`statement_timestamp()`,
    expiresAt: sql`statement_timestamp() + interval '30 minutes'`,
  });
  return { email, token };
}

const requestText = (phone: string, verificationToken: string, client?: string) =>
  call('POST', '/studio/phone-verifications', { phone, verificationToken }, { client });
const requestMyText = (session: string, phone: string) => call('POST', '/studio/me/phone-verifications', { phone }, { session });
const confirmText = (verificationId: string, verificationCode: string) =>
  call('POST', `/studio/phone-verifications/${verificationId}/confirm`, { verificationCode });
const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const seconds = (a: string | Date, b: string | Date) => (new Date(a).getTime() - new Date(b).getTime()) / 1000;

// Texts a code to the number and confirms it. Returns the phone token.
async function phoneToken(phone: string, email: { token: string } | { session: string }) {
  const started = 'token' in email ? await requestText(phone, email.token) : await requestMyText(email.session, phone);
  assert.equal(started.statusCode, 202, started.body);
  const confirmed = await confirmText(started.json().verificationId, sms.codeFor(phone));
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  return confirmed.json().verificationToken as string;
}

function createAccount(verificationToken: string, extra: object = {}) {
  return call('POST', '/studio/accounts', { verificationToken, name: '손수민', password, birthDate, ...extra });
}

async function signUp(extra: object = {}) {
  const { email, token } = await emailToken();
  const created = await createAccount(token, extra);
  assert.equal(created.statusCode, 201, created.body);
  const body = created.json() as { sessionToken: string; account: { accountId: string } };
  return { email, session: body.sessionToken, accountId: body.account.accountId };
}

const profile = async (session: string) => {
  const response = await call('GET', '/studio/me/profile', undefined, { session });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
};

async function backdate(phone: string, interval: string) {
  await db().execute(sql`UPDATE phone_verifications SET created_at = created_at - ${interval}::interval WHERE phone = ${phone}`);
}

// 경희대학교 국제캠퍼스 and one of its seeded departments (0021).
async function seededAffiliation() {
  const [row] = await db()
    .select({ campusId: campuses.id })
    .from(campuses)
    .innerJoin(schools, eq(schools.id, campuses.schoolId))
    .innerJoin(departments, and(eq(departments.campusId, campuses.id), eq(departments.name, '국제학과')))
    .where(and(eq(schools.name, '경희대학교'), eq(campuses.name, '국제캠퍼스')));
  assert.ok(row, 'run the 0021 seed');
  return row.campusId;
}

test('D49: a texted code confirms the number and sign-up saves it with the birth date and school', async () => {
  await rolledBack(async () => {
    const { email, token } = await emailToken();
    const phone = newPhone();
    const started = await requestText(dashed(phone), token);
    assert.equal(started.statusCode, 202, started.body);
    const body = started.json();
    assert.deepEqual(Object.keys(body).sort(), ['expiresAt', 'resendAvailableAt', 'verificationId']);
    // The code lives three minutes; the next text to the number is allowed after 60 seconds.
    assert.ok(Math.abs(seconds(body.expiresAt, body.resendAvailableAt) - 120) < 2);

    // The row keeps the digits, the sign-up's email and an argon2id hash; the text has the code.
    const code = sms.codeFor(phone);
    assert.match(sms.sent.at(-1)!.text, /^\[STAGE\] 인증번호 [0-9]{6} \(3분 안에 입력해 주세요\)$/);
    const [row] = await db().select().from(phoneVerifications).where(eq(phoneVerifications.id, body.verificationId));
    assert.equal(row!.phone, phone);
    assert.equal(row!.email, email);
    assert.match(row!.secretHash, /^\$argon2id\$/);
    assert.ok(!row!.secretHash.includes(code));

    const mismatch = expectProblem(await confirmText(body.verificationId, wrongCode(code)), 422, 'VERIFICATION_CODE_MISMATCH');
    assert.equal(mismatch.remainingAttempts, 4);
    const confirmed = await confirmText(body.verificationId, code);
    assert.equal(confirmed.statusCode, 200, confirmed.body);
    const { verificationToken: phoneVerificationToken, expiresAt } = confirmed.json();
    assert.match(phoneVerificationToken, /^[A-Za-z0-9_-]{64}$/);
    const [verified] = await db().select().from(phoneVerifications).where(eq(phoneVerifications.id, body.verificationId));
    assert.equal(verified!.secretHash, tokenHash(phoneVerificationToken));
    assert.ok(Math.abs(seconds(expiresAt, verified!.verifiedAt!) - 1800) < 2);
    expectProblem(await confirmText(body.verificationId, code), 410, 'VERIFICATION_EXPIRED');

    const campusId = await seededAffiliation();
    const created = await createAccount(token, {
      birthDate: '2001-03-15',
      phoneVerificationToken,
      school: { campusId, department: '  국제학과 ', admissionYear: 2024 },
    });
    assert.equal(created.statusCode, 201, created.body);
    const { sessionToken, account } = created.json();
    assert.deepEqual(await profile(sessionToken), {
      accountId: account.accountId,
      email,
      name: '손수민',
      photoUrl: null,
      phone,
      birthDate: '2001-03-15',
      school: {
        campusId,
        schoolName: '경희대학교',
        campusName: '국제캠퍼스',
        name: '경희대학교 국제캠퍼스',
        department: '국제학과',
        admissionYear: 2024,
      },
      needsProfileSetup: false,
    });
    const me = await call('GET', '/studio/me', undefined, { session: sessionToken });
    assert.equal(me.json().needsProfileSetup, false);

    // R56: the token was used by the sign-up.
    const reused = expectProblem(await call('PATCH', '/studio/me/profile', { phoneVerificationToken }, { session: sessionToken }), 410, 'VERIFICATION_EXPIRED');
    assert.equal(reused.field, 'phoneVerificationToken');
  });
});

test('ADR 0018: sign-up without a number needs profile setup, and the signed-in account adds one', async () => {
  await rolledBack(async () => {
    const { session, accountId } = await signUp();
    const before = await profile(session);
    assert.equal(before.phone, null);
    assert.equal(before.school, null);
    assert.equal(before.needsProfileSetup, true);
    assert.equal((await call('GET', '/studio/me', undefined, { session })).json().needsProfileSetup, true);

    const phone = newPhone();
    const phoneVerificationToken = await phoneToken(phone, { session });
    const saved = await call('PATCH', '/studio/me/profile', { phoneVerificationToken }, { session });
    assert.equal(saved.statusCode, 200, saved.body);
    assert.equal(saved.json().phone, phone);
    assert.equal(saved.json().needsProfileSetup, false);
    assert.equal((await call('GET', '/studio/me', undefined, { session })).json().needsProfileSetup, false);

    // The account's own number has nothing to change, and no text goes out.
    const texts = sms.sentTo(phone);
    const same = expectProblem(await requestMyText(session, phone), 400, 'VALIDATION_FAILED');
    assert.equal((same.errors as { field: string }[])[0]!.field, 'phone');
    // R64: another account, signed in or signing up, cannot ask for a code to it.
    const other = await signUp();
    expectProblem(await requestMyText(other.session, dashed(phone)), 409, 'PHONE_ALREADY_REGISTERED');
    expectProblem(await requestText(phone, (await emailToken()).token), 409, 'PHONE_ALREADY_REGISTERED');
    assert.equal(sms.sentTo(phone), texts);
    const [stored] = await db().select({ phone: accounts.phone }).from(accounts).where(eq(accounts.id, accountId));
    assert.equal(stored!.phone, phone);
  });
});

test('UC-31: the profile changes only what is sent, and a school comes with a department and year', async () => {
  await rolledBack(async () => {
    const { session } = await signUp();
    const patch = (body: object) => call('PATCH', '/studio/me/profile', body, { session });
    const campusId = await seededAffiliation();

    const renamed = await patch({ name: '  손수민B ', birthDate: '1999-12-31' });
    assert.equal(renamed.statusCode, 200, renamed.body);
    assert.equal(renamed.json().name, '손수민B');
    assert.equal(renamed.json().birthDate, '1999-12-31');
    const joined = await patch({ school: { campusId, department: '국제학과', admissionYear: 2019 } });
    assert.equal(joined.statusCode, 200, joined.body);
    assert.equal(joined.json().school.name, '경희대학교 국제캠퍼스');
    assert.equal(joined.json().name, '손수민B');

    const missingCampus = expectProblem(await patch({ school: { campusId: uuidv7(), department: '국제학과', admissionYear: 2019 } }), 422, 'REFERENCE_NOT_FOUND');
    assert.equal(missingCampus.field, 'school.campusId');
    const missingDepartment = expectProblem(await patch({ school: { campusId, department: '없는학과', admissionYear: 2019 } }), 422, 'REFERENCE_NOT_FOUND');
    assert.equal(missingDepartment.field, 'school.department');
    for (const body of [{}, { birthDate: null }, { school: { campusId } }, { phoneVerificationToken: 'x'.repeat(201) }]) {
      expectProblem(await patch(body), 400, 'VALIDATION_FAILED');
    }
    expectProblem(await patch({ phoneVerificationToken: 'not-a-token' }), 410, 'VERIFICATION_EXPIRED');

    const left = await patch({ school: null });
    assert.equal(left.statusCode, 200, left.body);
    assert.equal(left.json().school, null);
    // R51: the three columns are set together or not at all.
    const [row] = await db()
      .select({ campusId: accounts.campusId, department: accounts.department, admissionYear: accounts.admissionYear })
      .from(accounts)
      .where(eq(accounts.id, joined.json().accountId));
    assert.deepEqual(row, { campusId: null, department: null, admissionYear: null });
    expectProblem(await call('GET', '/studio/me/profile'), 401, 'UNAUTHENTICATED');
  });
});

test('R56: five attempts for three minutes and one success; a new code ends the one before', async () => {
  await rolledBack(async () => {
    const { token } = await emailToken();
    const phone = newPhone();
    const first = (await requestText(phone, token)).json().verificationId as string;
    const firstCode = sms.codeFor(phone);
    const remaining = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      remaining.push(expectProblem(await confirmText(first, wrongCode(firstCode)), 422, 'VERIFICATION_CODE_MISMATCH').remainingAttempts);
    }
    assert.deepEqual(remaining, [4, 3, 2, 1, 0]);
    expectProblem(await confirmText(first, firstCode), 410, 'VERIFICATION_EXPIRED');

    await backdate(phone, '61 seconds');
    const second = (await requestText(phone, token)).json().verificationId as string;
    const secondCode = sms.codeFor(phone);
    await backdate(phone, '61 seconds');
    const third = (await requestText(phone, token)).json().verificationId as string;
    expectProblem(await confirmText(second, secondCode), 410, 'VERIFICATION_EXPIRED');
    await db().update(phoneVerifications).set({ expiresAt: sql`statement_timestamp()` }).where(eq(phoneVerifications.id, third));
    expectProblem(await confirmText(third, sms.codeFor(phone)), 410, 'VERIFICATION_EXPIRED');
    expectProblem(await confirmText(uuidv7(), '123456'), 404, 'NOT_FOUND');
  });
});

test('R56: a phone token works once, only for the email it was asked with, and not after it ends', async () => {
  await rolledBack(async () => {
    const asker = await emailToken();
    const phone = newPhone();
    const phoneVerificationToken = await phoneToken(phone, asker);

    // Another sign-up cannot use it.
    const other = await emailToken();
    const stolen = expectProblem(await createAccount(other.token, { phoneVerificationToken }), 410, 'VERIFICATION_EXPIRED');
    assert.equal(stolen.field, 'phoneVerificationToken');
    expectProblem(await createAccount(asker.token, { phoneVerificationToken: newVerificationToken(uuidv7()) }), 410, 'VERIFICATION_EXPIRED');

    const [row] = await db().select({ id: phoneVerifications.id }).from(phoneVerifications).where(eq(phoneVerifications.phone, phone));
    await db().update(phoneVerifications).set({ expiresAt: sql`statement_timestamp()` }).where(eq(phoneVerifications.id, row!.id));
    expectProblem(await createAccount(asker.token, { phoneVerificationToken }), 410, 'VERIFICATION_EXPIRED');
    // An unknown email token is 401, before anything is sent.
    expectProblem(await requestText(newPhone(), newVerificationToken(uuidv7())), 401, 'UNAUTHENTICATED');
  });
});

test('R65: one text a minute and five a day to a number, ten a day for an email', async () => {
  await rolledBack(async () => {
    const { token } = await emailToken();
    const phone = newPhone();
    assert.equal((await requestText(phone, token)).statusCode, 202);
    const soon = expectProblem(await requestText(phone, token), 429, 'RATE_LIMITED');
    assert.ok(soon);
    const again = await requestText(phone, (await emailToken()).token);
    assert.equal(again.statusCode, 429);
    const retry = Number(again.headers['retry-after']);
    assert.ok(retry > 55 && retry <= 60, String(retry));

    for (let sent = 1; sent < 5; sent++) {
      await backdate(phone, '61 seconds');
      assert.equal((await requestText(phone, token)).statusCode, 202);
    }
    await backdate(phone, '61 seconds');
    const daily = await requestText(phone, token);
    assert.equal(daily.statusCode, 429);
    assert.ok(Number(daily.headers['retry-after']) > 3600);

    // The same email has now asked five times; five more numbers reach ten.
    for (let sent = 5; sent < 10; sent++) assert.equal((await requestText(newPhone(), token)).statusCode, 202);
    const other = newPhone();
    expectProblem(await requestText(other, token), 429, 'RATE_LIMITED');
    assert.equal(sms.sentTo(other), 0);
  });
});

test('R65: twenty requests an hour from one client address, counted in memory', async () => {
  await rolledBack(async () => {
    const throttle = app.get(PhoneSendThrottle);
    const client = newClient();
    for (let taken = 0; taken < 20; taken++) assert.equal(throttle.take(client), 0);
    const { token } = await emailToken();
    const phone = newPhone();
    const limited = await requestText(phone, token, client);
    expectProblem(limited, 429, 'RATE_LIMITED');
    assert.ok(Number(limited.headers['retry-after']) > 3500);
    assert.equal((await db().select().from(phoneVerifications).where(eq(phoneVerifications.phone, phone))).length, 0);
    assert.equal((await requestText(phone, token)).statusCode, 202);
  });
});

test('ADR 0018: a text that cannot be sent is 503, leaves no row and is not counted', async () => {
  await rolledBack(async () => {
    const { token } = await emailToken();
    const phone = newPhone();
    const first = await requestText(phone, token);
    const firstCode = sms.codeFor(phone);
    await backdate(phone, '61 seconds');
    sms.failWith = 'HTTP_500';
    try {
      expectProblem(await requestText(phone, token), 503, 'SMS_UNAVAILABLE');
    } finally {
      sms.failWith = undefined;
    }
    // The failed request left no row and did not end the code before it.
    assert.equal((await db().select().from(phoneVerifications).where(eq(phoneVerifications.phone, phone))).length, 1);
    assert.equal((await confirmText(first.json().verificationId, firstCode)).statusCode, 200);
    assert.equal((await requestText(phone, token)).statusCode, 202);

    // SMS_DAILY_LIMIT: once today's texts reach it, no more are sent.
    const limits = app.get<SmsLimits>(SMS_LIMITS);
    const [{ today }] = (
      await db().execute<{ today: number }>(sql`
        SELECT count(*)::int AS today FROM phone_verifications WHERE created_at >= date_trunc('day', statement_timestamp(), 'UTC')`)
    ).rows;
    limits.daily = today;
    try {
      const capped = newPhone();
      expectProblem(await requestText(capped, token), 503, 'SMS_UNAVAILABLE');
      assert.equal(sms.sentTo(capped), 0);
      limits.daily = today + 1;
      assert.equal((await requestText(capped, token)).statusCode, 202);
    } finally {
      limits.daily = undefined;
    }

    // Sign-up goes on without a number.
    const created = await createAccount(token);
    assert.equal(created.statusCode, 201, created.body);
    assert.equal((await profile(created.json().sessionToken)).needsProfileSetup, true);
  });
});

// Committed rows for the race tests, removed afterwards.
async function committedSignUps(count: number) {
  const signUps = [];
  for (let made = 0; made < count; made++) signUps.push(await emailToken());
  return signUps;
}

async function committedPhoneToken(email: string, phone: string) {
  const id = uuidv7();
  const token = newVerificationToken(id);
  await db().insert(phoneVerifications).values({
    id,
    email,
    phone,
    secretHash: tokenHash(token),
    verifiedAt: sql`statement_timestamp()`,
    expiresAt: sql`statement_timestamp() + interval '30 minutes'`,
  });
  return token;
}

async function removeCommitted(emails: string[], phones: string[]) {
  const made = await db().select({ id: accounts.id }).from(accounts).where(inArray(accounts.email, emails));
  if (made.length > 0) {
    await db().delete(accountSessions).where(inArray(accountSessions.accountId, made.map((row) => row.id)));
    await db().delete(accounts).where(inArray(accounts.id, made.map((row) => row.id)));
  }
  await db().delete(emailVerifications).where(inArray(emailVerifications.email, emails));
  await db().delete(phoneVerifications).where(inArray(phoneVerifications.phone, phones));
}

const statuses = (responses: { statusCode: number }[]) => responses.map((response) => response.statusCode).sort((a, b) => a - b);

test('R64: two sign-ups saving one number at once leave it on one account', async (t) => {
  const phone = newPhone();
  const [a, b] = await committedSignUps(2);
  t.after(() => removeCommitted([a!.email, b!.email], [phone]));
  const tokens = [await committedPhoneToken(a!.email, phone), await committedPhoneToken(b!.email, phone)];
  const responses = await Promise.all([
    createAccount(a!.token, { phoneVerificationToken: tokens[0] }),
    createAccount(b!.token, { phoneVerificationToken: tokens[1] }),
  ]);
  assert.deepEqual(statuses(responses), [201, 409]);
  assert.equal(responses.find((response) => response.statusCode === 409)!.json().code, 'PHONE_ALREADY_REGISTERED');
  assert.equal((await db().select().from(accounts).where(eq(accounts.phone, phone))).length, 1);
  // The losing sign-up rolled back, so its token is still good for a try without the number.
  const loser = responses[0]!.statusCode === 409 ? a! : b!;
  assert.equal((await createAccount(loser.token)).statusCode, 201);
});

test('R65: two requests for one number at once send one text', async (t) => {
  const phone = newPhone();
  const [a, b] = await committedSignUps(2);
  t.after(() => removeCommitted([a!.email, b!.email], [phone]));
  const responses = await Promise.all([requestText(phone, a!.token), requestText(phone, b!.token)]);
  assert.deepEqual(statuses(responses), [202, 429]);
  assert.equal((await db().select().from(phoneVerifications).where(eq(phoneVerifications.phone, phone))).length, 1);
});

test('R56: one phone token used twice at once saves the number once', async (t) => {
  const phone = newPhone();
  const [signUp] = await committedSignUps(1);
  t.after(() => removeCommitted([signUp!.email], [phone]));
  const created = await createAccount(signUp!.token);
  const session = created.json().sessionToken as string;
  const phoneVerificationToken = await committedPhoneToken(signUp!.email, phone);
  const responses = await Promise.all([
    call('PATCH', '/studio/me/profile', { phoneVerificationToken }, { session }),
    call('PATCH', '/studio/me/profile', { phoneVerificationToken }, { session }),
  ]);
  assert.deepEqual(statuses(responses), [200, 410]);
});

test('R64: the database keeps one account per number and digits only', async () => {
  await rolledBack(async () => {
    const phone = newPhone();
    const hash = await slowHash(password);
    await db().insert(accounts).values({ email: newEmail(), name: '가', passwordHash: hash, phone });
    await assert.rejects(
      db().insert(accounts).values({ email: newEmail(), name: '나', passwordHash: hash, phone }),
      (error: { cause?: { constraint?: string } }) => error.cause?.constraint === 'accounts_phone_key',
    );
  });
  for (const phone of ['010-1234-5678', '0212345678', '0101234567890']) {
    await rolledBack(async () => {
      await assert.rejects(
        db().insert(accounts).values({ email: newEmail(), name: '가', passwordHash: 'x', phone }),
        (error: { cause?: { constraint?: string } }) => error.cause?.constraint === 'accounts_phone_check',
      );
    });
  }
  await rolledBack(async () => {
    const campusId = await seededAffiliation();
    await assert.rejects(
      db().insert(accounts).values({ email: newEmail(), name: '가', passwordHash: 'x', campusId, department: '국제학과' }),
      (error: { cause?: { constraint?: string } }) => error.cause?.constraint === 'accounts_affiliation_check',
    );
  });
  await rolledBack(async () => {
    const campusId = await seededAffiliation();
    await assert.rejects(
      db().insert(accounts).values({ email: newEmail(), name: '가', passwordHash: 'x', campusId, department: '없는학과', admissionYear: 2020 }),
      (error: { cause?: { constraint?: string } }) => error.cause?.constraint === 'accounts_department_fkey',
    );
  });
});
