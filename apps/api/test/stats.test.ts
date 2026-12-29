// stats without a database: the visit referral limit (docs/architecture/api.md, 통계).
// test/db/performer-page.test.ts records visits against PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import { uuidv7 } from '../src/database/uuid.js';
import { visitReferral, VisitThrottle } from '../src/stats/domain/visit-throttle.js';

const at = (iso: string) => new Date(iso);

test('twenty visits a minute from one client to one show, then the wait until the oldest leaves', () => {
  let now = at('2026-12-29T12:00:00Z');
  const throttle = new VisitThrottle(() => now);
  const show = uuidv7();
  for (let i = 0; i < visitReferral.limit; i++) {
    assert.equal(throttle.take('203.0.113.5', show), 0);
    now = new Date(now.getTime() + 1000);
  }
  // The first visit was 20 seconds ago, so it leaves the window in 40.
  assert.equal(throttle.take('203.0.113.5', show), 40);
  // A refused visit is not counted: the wait does not grow.
  assert.equal(throttle.take('203.0.113.5', show), 40);
  assert.equal(throttle.take('198.51.100.7', show), 0);
  assert.equal(throttle.take('203.0.113.5', uuidv7()), 0);
  // Forty seconds on, only the first visit has left: one more fits, and the next waits for the
  // second visit, sent a second after the first.
  now = new Date(now.getTime() + 40_000);
  assert.equal(throttle.take('203.0.113.5', show), 0);
  assert.equal(throttle.take('203.0.113.5', show), 1);
});

test('the least recently used keys go past the limit, so memory stays bounded', () => {
  const throttle = new VisitThrottle(() => at('2026-12-29T12:00:00Z'), 3);
  const show = uuidv7();
  for (const client of ['a', 'b', 'c']) throttle.take(client, show);
  throttle.take('a', show);
  throttle.take('d', show);
  assert.equal(throttle.size, 3);
  // b was used least recently, so it went first: its visit is forgotten and it has the whole limit again.
  for (let i = 0; i < visitReferral.limit; i++) assert.equal(throttle.take('b', show), 0);
  assert.ok(throttle.take('b', show) > 0);
  assert.equal(throttle.size, 3);
});

// The app as the API runs it, without a database: a visit that reaches the database answers 503.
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
  t.after(() => app.close());
  await app.init();
  await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
  return app;
}

test('the 21st visit from one forwarded client is 429 with Retry-After; other clients and shows go on', async (t) => {
  const app = await appWithoutDatabase(t, { TRUST_PROXY: '127.0.0.1' });
  const show = uuidv7();
  const visit = (client: string, showId = show, payload: object = { artistId: uuidv7() }) =>
    app.inject({
      method: 'POST',
      url: `/public/shows/${showId}/visit-referrals`,
      headers: { 'x-forwarded-for': client },
      payload,
    });
  // Without a database each visit fails as 503 after it is counted.
  for (let i = 0; i < visitReferral.limit; i++) assert.equal((await visit('203.0.113.5')).statusCode, 503);
  const held = await visit('203.0.113.5');
  assert.equal(held.statusCode, 429, held.body);
  assert.equal(held.json().code, 'RATE_LIMITED');
  const wait = Number(held.headers['retry-after']);
  assert.ok(wait > 0 && wait <= 60, String(wait));
  // The request is checked first: a broken one is 400 even past the limit.
  assert.equal((await visit('203.0.113.5', show, {})).statusCode, 400);
  assert.equal((await visit('198.51.100.7')).statusCode, 503);
  assert.equal((await visit('203.0.113.5', uuidv7())).statusCode, 503);
});
