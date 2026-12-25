import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';

test('invalid configuration fails without disclosing credentials', () => {
  assert.throws(() => readConfig({ PORT: '0' }), /PORT/);
  assert.throws(() => readConfig({ DATABASE_URL: 'not-a-url-secret' }), {
    message: 'Invalid environment variables: DATABASE_URL',
  });
});

test('Fastify reports liveness independently of database readiness', async (t) => {
  const original = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  t.after(() => {
    if (original !== undefined) process.env.DATABASE_URL = original;
  });
  const app = await createApp();
  t.after(() => app.close());
  await app.init();
  assert.equal(app.getHttpAdapter().getType(), 'fastify');
  const live = await app.inject({ method: 'GET', url: '/actuator/health' });
  assert.equal(live.statusCode, 200);
  assert.deepEqual(live.json(), { status: 'UP' });
  const ready = await app.inject({ method: 'GET', url: '/readyz' });
  assert.equal(ready.statusCode, 503);
  assert.deepEqual(ready.json(), { status: 'DOWN' });
});
