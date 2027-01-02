// UC-01 without a database: limits, tokens, the login throttle, request validation and the
// session guard. test/db/auth.test.ts covers the same routes against PostgreSQL.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { parse } from 'yaml';
import { createApp } from '../src/app.js';
import { login, needsTouch, retryAfterSeconds, session, sessionEndsAt, verification } from '../src/auth/domain/limits.js';
import { LoginThrottle } from '../src/auth/domain/login-throttle.js';
import {
  hashesEqual,
  newSessionToken,
  newVerificationCode,
  newVerificationToken,
  slowHash,
  slowHashMatches,
  tokenHash,
  verificationIdOf,
} from '../src/auth/secrets.js';
import { readConfig } from '../src/config.js';
import { uuidv7 } from '../src/database/uuid.js';
import { compareMyShows, type Orderable } from '../src/show/domain/my-shows.js';

const at = (iso: string) => new Date(iso);
const minutes = (n: number) => n * 60_000;

test('a code request waits 60 seconds after the last one and 24 hours after ten', () => {
  const now = at('2026-12-26T12:00:00Z');
  assert.equal(retryAfterSeconds([], now, verification.windows), 0);
  assert.equal(retryAfterSeconds([new Date(now.getTime() - 15_000)], now, verification.windows), 45);
  assert.equal(retryAfterSeconds([new Date(now.getTime() - 60_000)], now, verification.windows), 0);
  // Ten in the last day, the oldest five hours ago: the next one fits when that one is a day old.
  const ten = Array.from({ length: 10 }, (_, i) => new Date(now.getTime() - minutes(300 - i * 10)));
  assert.equal(retryAfterSeconds(ten, now, verification.windows), 19 * 3600);
  assert.equal(retryAfterSeconds(ten.slice(1), now, verification.windows), 0);
  // Order does not matter and a partial second rounds up.
  assert.equal(retryAfterSeconds([new Date(now.getTime() - 59_500)], now, verification.windows), 1);
});

test('a session ends 7 days after its last use, never past 30 days after login', () => {
  const login = at('2026-12-01T00:00:00Z');
  const absolute = new Date(login.getTime() + session.absoluteMs);
  assert.deepEqual(sessionEndsAt(login, absolute), at('2026-12-08T00:00:00Z'));
  assert.deepEqual(sessionEndsAt(at('2026-12-28T00:00:00Z'), absolute), absolute);
  assert.equal(needsTouch(login, new Date(login.getTime() + minutes(59))), false);
  assert.equal(needsTouch(login, new Date(login.getTime() + minutes(60))), true);
});

test('five tries hold one email and client for 15 minutes, other clients and emails go on', () => {
  let now = at('2026-12-26T12:00:00Z');
  const throttle = new LoginThrottle(() => now);
  for (let i = 0; i < login.limit; i++) {
    assert.equal(throttle.take('staff@example.com', '203.0.113.5'), 0);
    now = new Date(now.getTime() + 60_000);
  }
  // The first try was five minutes ago, so it leaves the window in ten.
  assert.equal(throttle.take('staff@example.com', '203.0.113.5'), 600);
  assert.equal(throttle.take('staff@example.com', '198.51.100.7'), 0);
  assert.equal(throttle.take('other@example.com', '203.0.113.5'), 0);
  now = new Date(now.getTime() + minutes(10));
  assert.equal(throttle.take('staff@example.com', '203.0.113.5'), 0);
});

test('a correct password forgets the tries, and the oldest keys go past the limit', () => {
  const throttle = new LoginThrottle(() => at('2026-12-26T12:00:00Z'), 3);
  for (let i = 0; i < login.limit; i++) throttle.take('staff@example.com', 'a');
  throttle.succeeded('staff@example.com', 'a');
  assert.equal(throttle.take('staff@example.com', 'a'), 0);
  for (const client of ['b', 'c', 'd']) throttle.take('staff@example.com', client);
  assert.equal(throttle.size, 3);
});

test('codes, tokens and hashes have the documented shape', async () => {
  for (let i = 0; i < 50; i++) assert.match(newVerificationCode(), /^[0-9]{6}$/);
  assert.match(newSessionToken(), /^[A-Za-z0-9_-]{43}$/);
  const id = uuidv7();
  const token = newVerificationToken(id);
  assert.match(token, /^[A-Za-z0-9_-]{64}$/);
  assert.equal(verificationIdOf(token), id);
  assert.notEqual(newVerificationToken(id), token);
  for (const malformed of ['', 'x'.repeat(63), `${token}=`, `${token.slice(0, 63)}+`]) {
    assert.equal(verificationIdOf(malformed), undefined, malformed);
  }
  assert.match(tokenHash(token), /^[0-9a-f]{64}$/);
  assert.equal(hashesEqual(tokenHash(token), tokenHash(token)), true);
  assert.equal(hashesEqual(tokenHash(token), tokenHash(`${token}x`)), false);
  assert.equal(hashesEqual(tokenHash(token), 'abcd'), false);

  const stored = await slowHash('123456');
  assert.match(stored, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await slowHashMatches(stored, '123456'), true);
  assert.equal(await slowHashMatches(stored, '123457'), false);
  assert.equal(await slowHashMatches('not-a-hash', '123456'), false);
});

test('shows not ended come by nearest date, then undated drafts, then ended shows latest first', () => {
  const show = (name: string, phase: Orderable['phase'], startsAt: string | null): Orderable => ({
    name,
    phase,
    startsAt: startsAt ? at(startsAt) : null,
  });
  const shows = [
    show('지난 공연', 'ENDED', '2026-06-01T10:00:00Z'),
    show('나중 공연', 'SCHEDULED', '2027-05-01T10:00:00Z'),
    show('날짜 없음', null, null),
    show('최근 끝난 공연', 'ENDED', '2026-11-01T10:00:00Z'),
    show('다음 공연', null, '2027-01-10T10:00:00Z'),
    show('가나다', null, null),
    // In progress is not ended: it stays with the shows to come, by its start.
    show('지금 공연', 'IN_PROGRESS', '2026-12-30T10:00:00Z'),
  ];
  assert.deepEqual(shows.sort(compareMyShows).map((s) => s.name), [
    '지금 공연', '다음 공연', '나중 공연', '가나다', '날짜 없음', '최근 끝난 공연', '지난 공연',
  ]);
});

test('TRUST_PROXY takes addresses and ranges only', () => {
  assert.equal(readConfig({ TRUST_PROXY: '127.0.0.1, 10.0.0.0/8' }).TRUST_PROXY, '127.0.0.1, 10.0.0.0/8');
  assert.throws(() => readConfig({ TRUST_PROXY: 'true' }), /TRUST_PROXY/);
  assert.throws(() => readConfig({ TRUST_PROXY: '127.0.0.1\nX: y' }), /TRUST_PROXY/);
});

// The app as the API runs it, without a database: routes that reach the database answer 503.
async function appWithoutDatabase(t: TestContext, env: Record<string, string> = {}) {
  const saved = { DATABASE_URL: process.env.DATABASE_URL, TRUST_PROXY: process.env.TRUST_PROXY };
  delete process.env.DATABASE_URL;
  delete process.env.TRUST_PROXY;
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const app = await createApp(undefined, { logger: false });
  const routes: { method: string; url: string }[] = [];
  const fastify = app.getHttpAdapter().getInstance() as FastifyInstance;
  fastify.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) routes.push({ method, url: route.url });
  });
  t.after(() => app.close());
  await app.init();
  await fastify.ready();
  return { app, routes };
}

const thisYear = new Date().getUTCFullYear();
// YYYY-MM-DD of the day n years ago plus one day, so the person is not yet n.
function yearsAgo(years: number) {
  const day = new Date(Date.now() + 9 * 3600_000);
  day.setUTCFullYear(day.getUTCFullYear() - years);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}
const signUpBody = { verificationToken: 'x', name: '수민', password: 'password1', birthDate: '2000-01-01' };
const affiliation = { campusId: uuidv7(), department: '경영학과', admissionYear: 2024 };

test('requests that break the contract are 400 VALIDATION_FAILED before anything else', async (t) => {
  const { app } = await appWithoutDatabase(t);
  const cases: [string, string, object, string][] = [
    ['POST', '/studio/email-verifications', { email: 'not-an-email' }, 'email'],
    ['POST', '/studio/email-verifications', { email: `${'a'.repeat(250)}@x.kr` }, 'email'],
    ['POST', `/studio/email-verifications/${uuidv7()}/confirm`, { verificationCode: '12345' }, 'verificationCode'],
    ['POST', '/studio/email-verifications/not-a-uuid/confirm', { verificationCode: '123456' }, 'verificationId'],
    ['POST', '/studio/accounts', { ...signUpBody, name: '   ' }, 'name'],
    ['POST', '/studio/accounts', { ...signUpBody, password: 'short' }, 'password'],
    ['POST', '/studio/accounts', { ...signUpBody, name: 'a'.repeat(51) }, 'name'],
    ['POST', '/studio/accounts', { verificationToken: 'x', name: '수민', password: 'password1' }, 'birthDate'],
    ['POST', '/studio/accounts', { ...signUpBody, birthDate: '2000-02-30' }, 'birthDate'],
    ['POST', '/studio/accounts', { ...signUpBody, birthDate: '1899-12-31' }, 'birthDate'],
    ['POST', '/studio/accounts', { ...signUpBody, birthDate: yearsAgo(13) }, 'birthDate'],
    ['POST', '/studio/accounts', { ...signUpBody, school: { campusId: uuidv7(), department: '경영학과' } }, 'school.admissionYear'],
    ['POST', '/studio/accounts', { ...signUpBody, school: { ...affiliation, department: '   ' } }, 'school.department'],
    ['POST', '/studio/accounts', { ...signUpBody, school: { ...affiliation, admissionYear: 1899 } }, 'school.admissionYear'],
    ['POST', '/studio/accounts', { ...signUpBody, school: { ...affiliation, admissionYear: thisYear + 2 } }, 'school.admissionYear'],
    ['POST', '/studio/phone-verifications', { phone: '010-1234-56', verificationToken: 'x' }, 'phone'],
    ['POST', '/studio/phone-verifications', { phone: '+82 10 1234 5678', verificationToken: 'x' }, 'phone'],
    ['POST', '/studio/phone-verifications', { phone: '02-123-4567', verificationToken: 'x' }, 'phone'],
    ['POST', '/studio/phone-verifications', { phone: '01012345678' }, 'verificationToken'],
    ['POST', `/studio/phone-verifications/${uuidv7()}/confirm`, { verificationCode: 'abcdef' }, 'verificationCode'],
    ['POST', '/studio/sessions', { email: 'staff@example.com', password: 'p'.repeat(129) }, 'password'],
  ];
  for (const [method, url, payload, field] of cases) {
    const response = await app.inject({ method: method as 'POST', url, payload });
    assert.equal(response.statusCode, 400, `${url} ${field}`);
    assert.equal(response.json().code, 'VALIDATION_FAILED');
    assert.ok(response.json().errors.some((error: { field: string }) => error.field === field), `${url} ${field}`);
  }
});

test('a malformed verification token is 401 without a database lookup', async (t) => {
  const { app } = await appWithoutDatabase(t);
  const response = await app.inject({
    method: 'POST',
    url: '/studio/accounts',
    payload: { ...signUpBody, verificationToken: 'not-a-token' },
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().code, 'UNAUTHENTICATED');
});

const spec = parse(readFileSync(new URL('../../../docs/architecture/openapi.yaml', import.meta.url), 'utf8')) as {
  paths: Record<string, Record<string, { security?: unknown[]; 'x-stage-status'?: string }>>;
};

// ADR 0010: an operation marked implemented is served, and a served route is never marked planned.
// Retiring operations may still be served until #153 removes them.
test('the served routes are the implemented operations, plus retiring ones not yet removed', async (t) => {
  const { routes } = await appWithoutDatabase(t);
  const served = new Set(
    routes.filter((route) => route.method !== 'HEAD').map(({ method, url }) => `${method} ${url.replaceAll(/:(\w+)/g, '{$1}')}`),
  );
  const declared = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.entries(item).map(([method, operation]) => ({ key: `${method.toUpperCase()} ${path}`, status: operation['x-stage-status'] })),
  );
  for (const key of served) {
    const operation = declared.find((entry) => entry.key === key);
    assert.ok(operation, `${key} is served but not in openapi.yaml`);
    assert.notEqual(operation.status, 'planned', `${key} is served but marked planned`);
  }
  for (const { key, status } of declared) {
    if (status === 'implemented') assert.ok(served.has(key), `${key} is marked implemented but not served`);
  }
});

test('every studio and admin route is in openapi.yaml and needs a session unless the spec says security: []', async (t) => {
  const { app, routes } = await appWithoutDatabase(t);
  const studio = routes.filter((route) => /^\/(studio|admin)\//.test(route.url) && route.method !== 'HEAD');
  assert.ok(studio.length >= 6);
  assert.ok(studio.some((route) => route.url.startsWith('/admin/')));
  for (const { method, url } of studio) {
    const path = url.replaceAll(/:(\w+)/g, '{$1}');
    const operation = spec.paths[path]?.[method.toLowerCase()];
    assert.ok(operation, `${method} ${path} is not in openapi.yaml`);
    const anonymous = Array.isArray(operation.security) && operation.security.length === 0;
    const response = await app.inject({ method: method as 'GET', url: url.replaceAll(/:\w+/g, uuidv7()), payload: {} });
    if (anonymous) assert.notEqual(response.statusCode, 401, `${method} ${path} must not need a session`);
    else {
      assert.equal(response.statusCode, 401, `${method} ${path} must need a session`);
      assert.equal(response.json().code, 'UNAUTHENTICATED');
    }
  }
});

test('a missing, malformed or other-scheme session token is 401 UNAUTHENTICATED', async (t) => {
  const { app } = await appWithoutDatabase(t);
  for (const authorization of [undefined, 'Bearer', 'Bearer short', `Basic ${newSessionToken()}`, `Bearer ${newSessionToken()}x`]) {
    const response = await app.inject({ method: 'GET', url: '/studio/me', headers: authorization ? { authorization } : {} });
    assert.equal(response.statusCode, 401, String(authorization));
    assert.equal(response.json().code, 'UNAUTHENTICATED');
  }
  // A well-formed token is looked up, so without a database it is 503.
  const lookedUp = await app.inject({ method: 'GET', url: '/studio/me', headers: { authorization: `Bearer ${newSessionToken()}` } });
  assert.equal(lookedUp.statusCode, 503);
});

test('the sixth login try from one client is 429 with Retry-After, another forwarded client is not', async (t) => {
  const { app } = await appWithoutDatabase(t, { TRUST_PROXY: '127.0.0.1' });
  const tryLogin = (client: string) =>
    app.inject({
      method: 'POST',
      url: '/studio/sessions',
      headers: { 'x-forwarded-for': client },
      payload: { email: 'Staff@Example.com', password: 'wrong-password' },
    });
  // Without a database each try fails as 503 after it is counted.
  for (let i = 0; i < login.limit; i++) assert.equal((await tryLogin('203.0.113.5')).statusCode, 503);
  const held = await tryLogin('203.0.113.5');
  assert.equal(held.statusCode, 429);
  assert.equal(held.json().code, 'RATE_LIMITED');
  assert.ok(Number(held.headers['retry-after']) > 0 && Number(held.headers['retry-after']) <= 900);
  assert.equal((await tryLogin('198.51.100.7')).statusCode, 503);
});
