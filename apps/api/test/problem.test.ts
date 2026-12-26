import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { Body, Controller, Get, Inject, Module, Param, Post, type LoggerService } from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { parse } from 'yaml';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { AppError, publicProblemFields, studioOnlyProblemFields } from '../src/common/app-error.js';
import { errorCatalog } from '../src/common/error-codes.js';
import { ZodPipe } from '../src/common/validation.js';
import { DatabaseService } from '../src/database/database.service.js';
import { TransactionService } from '../src/database/transaction.service.js';

type Schema = { properties?: Record<string, Schema>; allOf?: Schema[]; enum?: string[] };
const readDoc = (name: string) => readFileSync(new URL(`../../../docs/architecture/${name}`, import.meta.url), 'utf8');
const schemas = (parse(readDoc('openapi.yaml')) as { components: { schemas: Record<string, Schema> } }).components
  .schemas;
const guide = readDoc('api.md');

const secret = 'attendee@example.com';
const sqlText = 'insert into "accounts" ("email") values ($1)';

test('error codes and statuses match openapi.yaml and api.md', () => {
  assert.deepEqual(Object.keys(errorCatalog).sort(), [...(schemas.ErrorCode.enum ?? [])].sort());
  const statuses = Object.fromEntries(
    [...guide.matchAll(/^\| `([A-Z_]+)` \| (\d{3}) \|/gm)].map(([, code, status]) => [code, Number(status)]),
  );
  for (const [code, { status, title }] of Object.entries(errorCatalog)) {
    assert.equal(status, statuses[code], `${code} status`);
    assert.ok(title.endsWith('.'), `${code} title`);
  }
});

test('problem field lists match Problem and StudioProblem', () => {
  const problem = Object.keys(schemas.Problem.properties ?? {}).filter((key) => !['code', 'title', 'status'].includes(key));
  assert.deepEqual([...publicProblemFields].sort(), problem.sort());
  const studio = Object.keys(schemas.StudioProblem.allOf?.[1]?.properties ?? {});
  assert.deepEqual([...studioOnlyProblemFields].sort(), studio.sort());
});

const segments = z.object({ segments: z.array(z.object({ title: z.string().min(1) })) });
const studioConflict = () =>
  new AppError('CUE_SHEET_VERSION_CONFLICT', { detail: '다시 불러온 뒤 저장해 주세요.', cueSheet: { version: 3 } });

@Controller()
class ProbeController {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
  ) {}

  @Get('studio/probe/conflict')
  studio() {
    throw studioConflict();
  }

  @Get('public/probe/conflict')
  public() {
    throw studioConflict();
  }

  @Get('public/probe/limited')
  limited() {
    throw new AppError('RATE_LIMITED', {}, { retryAfter: 29.2 });
  }

  @Get('public/probe/crash')
  crash() {
    throw new Error(`token=${secret}`);
  }

  // A Fastify rejection that reached the filter without the adapter's HttpException mapping.
  @Get('public/probe/fastify')
  fastify() {
    throw Object.assign(new Error('Unsupported Media Type'), { code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE', statusCode: 415 });
  }

  // A failed outgoing call carries a status, but it is our fault, not the client's.
  @Get('public/probe/upstream')
  upstream() {
    throw Object.assign(new Error('upstream said no'), { statusCode: 404 });
  }

  @Get('public/probe/nothing')
  nothing() {
    throw null;
  }

  @Get('public/probe/query')
  query() {
    const cause = Object.assign(new Error(`duplicate key value (email)=(${secret})`), {
      code: '23505', constraint: 'accounts_email_key',
    });
    throw new DrizzleQueryError(sqlText, [secret], cause);
  }

  @Post('studio/probe/segments/:showId')
  validate(@Param('showId', new ZodPipe(z.uuid())) showId: string, @Body(new ZodPipe(segments)) body: z.output<typeof segments>) {
    return { showId, count: body.segments.length };
  }

  @Get('public/probe/database')
  database() {
    return this.transactions.run(async () => 'unreachable');
  }
}

@Module({
  controllers: [ProbeController],
  providers: [
    { provide: DatabaseService, useFactory: () => new DatabaseService(process.env.PROBE_DATABASE_URL) },
    TransactionService,
  ],
})
class ProbeModule {}

function captureLogs(): LoggerService & { lines: string[] } {
  const lines: string[] = [];
  const keep = (...parts: unknown[]) => {
    lines.push(parts.map(String).join(' '));
  };
  return { lines, log: keep, error: keep, warn: keep, debug: keep, verbose: keep, fatal: keep };
}

async function probe(t: TestContext, databaseUrl?: string) {
  if (databaseUrl) process.env.PROBE_DATABASE_URL = databaseUrl;
  else delete process.env.PROBE_DATABASE_URL;
  const logger = captureLogs();
  const app = await createApp(ProbeModule, { logger });
  t.after(() => app.close());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return { app, logger };
}

const problemType = 'application/problem+json; charset=utf-8';

test('a studio problem keeps studio fields and an attendee problem drops them', async (t) => {
  const { app } = await probe(t);
  const studio = await app.inject({ method: 'GET', url: '/studio/probe/conflict' });
  assert.equal(studio.statusCode, 409);
  assert.equal(studio.headers['content-type'], problemType);
  assert.deepEqual(studio.json(), {
    code: 'CUE_SHEET_VERSION_CONFLICT',
    title: errorCatalog.CUE_SHEET_VERSION_CONFLICT.title,
    status: 409,
    detail: '다시 불러온 뒤 저장해 주세요.',
    cueSheet: { version: 3 },
  });

  const attendee = await app.inject({ method: 'GET', url: '/public/probe/conflict' });
  assert.equal(attendee.statusCode, 409);
  assert.deepEqual(attendee.json(), {
    code: 'CUE_SHEET_VERSION_CONFLICT',
    title: errorCatalog.CUE_SHEET_VERSION_CONFLICT.title,
    status: 409,
    detail: '다시 불러온 뒤 저장해 주세요.',
  });
});

test('RATE_LIMITED sends Retry-After in whole seconds', async (t) => {
  const { app } = await probe(t);
  const response = await app.inject({ method: 'GET', url: '/public/probe/limited' });
  assert.equal(response.statusCode, 429);
  assert.equal(response.headers['retry-after'], '30');
  assert.equal(response.json().code, 'RATE_LIMITED');
});

test('an unexpected error is 500 INTERNAL_ERROR and its message stays out of the body and logs', async (t) => {
  const { app, logger } = await probe(t);
  for (const url of ['/public/probe/crash', '/public/probe/query?email=attendee%40example.com']) {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 500, url);
    assert.equal(response.headers['content-type'], problemType);
    assert.deepEqual(response.json(), { code: 'INTERNAL_ERROR', title: errorCatalog.INTERNAL_ERROR.title, status: 500 });
  }
  const logs = logger.lines.join('\n');
  assert.match(logs, /GET \/public\/probe\/crash/);
  assert.match(logs, /DrizzleQueryError <- Error 23505 constraint=accounts_email_key/);
  assert.doesNotMatch(logs, /attendee|example\.com|insert into|token=/);
});

test('Fastify rejections are 400 VALIDATION_FAILED, other errors with a status stay 500', async (t) => {
  const { app } = await probe(t);
  const url = '/studio/probe/segments/00000000-0000-4000-8000-000000000000';
  const rejected = [
    // Over Fastify's 1 MiB body limit (413).
    { headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ segments: [{ title: 'x'.repeat(1_100_000) }] }) },
    // No parser for the content type (415).
    { headers: { 'content-type': 'text/xml' }, payload: '<segments/>' },
    // An empty JSON body.
    { headers: { 'content-type': 'application/json' }, payload: '' },
  ];
  for (const request of rejected) {
    const response = await app.inject({ method: 'POST', url, ...request });
    assert.equal(response.statusCode, 400, request.headers['content-type']);
    assert.equal(response.headers['content-type'], problemType);
    assert.deepEqual(response.json(), { code: 'VALIDATION_FAILED', title: errorCatalog.VALIDATION_FAILED.title, status: 400 });
  }

  const unmapped = await app.inject({ method: 'GET', url: '/public/probe/fastify' });
  assert.equal(unmapped.statusCode, 400);
  assert.equal(unmapped.json().code, 'VALIDATION_FAILED');

  for (const path of ['/public/probe/upstream', '/public/probe/nothing']) {
    const response = await app.inject({ method: 'GET', url: path });
    assert.equal(response.statusCode, 500, path);
    assert.equal(response.json().code, 'INTERNAL_ERROR');
  }
});

test('malformed JSON, schema failures and unknown routes become problems', async (t) => {
  const { app } = await probe(t);
  const url = '/studio/probe/segments/00000000-0000-4000-8000-000000000000';
  const malformed = await app.inject({
    method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: '{"segments":',
  });
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.headers['content-type'], problemType);
  assert.equal(malformed.json().code, 'VALIDATION_FAILED');

  const invalid = await app.inject({ method: 'POST', url, payload: { segments: [{ title: '오프닝' }, { title: '' }] } });
  assert.equal(invalid.statusCode, 400);
  const body = invalid.json();
  assert.equal(body.code, 'VALIDATION_FAILED');
  assert.deepEqual(body.errors.map((error: { field: string }) => error.field), ['segments[1].title']);
  assert.equal(typeof body.errors[0].message, 'string');

  const badId = await app.inject({ method: 'POST', url: '/studio/probe/segments/7', payload: { segments: [] } });
  assert.equal(badId.statusCode, 400);
  assert.deepEqual(badId.json().errors.map((error: { field: string }) => error.field), ['showId']);

  const valid = await app.inject({ method: 'POST', url, payload: { segments: [{ title: '오프닝' }] } });
  assert.equal(valid.statusCode, 201);
  assert.deepEqual(valid.json(), { showId: '00000000-0000-4000-8000-000000000000', count: 1 });

  const missing = await app.inject({ method: 'GET', url: '/public/nowhere' });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.headers['content-type'], problemType);
  assert.deepEqual(missing.json(), { code: 'NOT_FOUND', title: errorCatalog.NOT_FOUND.title, status: 404 });
});

test('a missing or unreachable database is 503 SERVICE_UNAVAILABLE without the URL', async (t) => {
  const missing = await probe(t);
  const withoutUrl = await missing.app.inject({ method: 'GET', url: '/public/probe/database' });
  assert.equal(withoutUrl.statusCode, 503);
  assert.equal(withoutUrl.json().code, 'SERVICE_UNAVAILABLE');

  const unreachable = await probe(t, 'postgres://probe:hunter2@127.0.0.1:1/stage');
  const refused = await unreachable.app.inject({ method: 'GET', url: '/public/probe/database' });
  assert.equal(refused.statusCode, 503);
  assert.deepEqual(refused.json(), {
    code: 'SERVICE_UNAVAILABLE', title: errorCatalog.SERVICE_UNAVAILABLE.title, status: 503,
  });
  assert.doesNotMatch(unreachable.logger.lines.join('\n'), /hunter2/);
});
