import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uuidv7 } from '../src/database/uuid.js';

test('uuidv7 encodes the millisecond timestamp, version and variant', () => {
  const now = Date.UTC(2026, 11, 26, 12, 0, 0, 123);
  const id = uuidv7(now);
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(parseInt(id.slice(0, 8) + id.slice(9, 13), 16), now);
});

test('uuidv7 sorts by creation time and stays unique within a millisecond', () => {
  const earlier = uuidv7(1_000);
  const later = uuidv7(1_001);
  assert.ok(earlier < later);
  const sameMillisecond = new Set(Array.from({ length: 1_000 }, () => uuidv7(1_000)));
  assert.equal(sameMillisecond.size, 1_000);
});
