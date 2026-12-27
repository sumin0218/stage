// UC-04 without a database: who may use a show route and why a show update is refused (R10).
// test/db/show.test.ts covers the routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowsShow } from '../src/auth/domain/show-roles.js';
import { refusal, updateGuard } from '../src/show/domain/show-update.js';

test('a show route needs one of its x-stage-roles in this show; SHOW_STAFF is any show role', () => {
  assert.equal(allowsShow(['DOOR_STAFF'], ['SHOW_STAFF']), true);
  assert.equal(allowsShow([], ['SHOW_STAFF']), false);
  assert.equal(allowsShow(['LEAD'], ['LEAD']), true);
  assert.equal(allowsShow(['STAGE_MANAGER', 'DOOR_STAFF'], ['LEAD']), false);
  // One listed role is enough.
  assert.equal(allowsShow(['DOOR_STAFF'], ['LEAD', 'DOOR_STAFF']), true);
  // A lead does not stand in for the other roles (docs/architecture/contexts.md, 역할별 운영 API).
  assert.equal(allowsShow(['LEAD'], ['STAGE_MANAGER']), false);
});

test('only clearing the date or the venue limits an update to draft shows', () => {
  assert.deepEqual(updateGuard({ name: '정기공연' }), { ticketingMode: undefined, draftOnly: false });
  assert.deepEqual(updateGuard({ startsAt: null }), { ticketingMode: undefined, draftOnly: true });
  assert.deepEqual(updateGuard({ venueName: null }), { ticketingMode: undefined, draftOnly: true });
  assert.deepEqual(updateGuard({ venueName: '학생회관', startsAt: new Date() }), { ticketingMode: undefined, draftOnly: false });
  assert.deepEqual(updateGuard({ ticketingMode: 'NONE' }), { ticketingMode: 'NONE', draftOnly: false });
});

test('R10: a published show keeps its mode, date and venue; an ended show takes no change', () => {
  const draft = { status: 'DRAFT', ticketingMode: 'FREE_GENERAL_ADMISSION' } as const;
  const published = { status: 'PUBLISHED', ticketingMode: 'FREE_GENERAL_ADMISSION' } as const;
  const ended = { status: 'ENDED', ticketingMode: 'NONE' } as const;

  assert.equal(refusal(draft, { ticketingMode: 'NONE', startsAt: null }), undefined);
  assert.equal(refusal(published, { ticketingMode: 'NONE' }), 'TICKETING_MODE_LOCKED');
  // Sending the mode it already has is no change.
  assert.equal(refusal(published, { ticketingMode: 'FREE_GENERAL_ADMISSION', name: '새 이름' }), undefined);
  assert.equal(refusal(published, { startsAt: null }), 'PUBLISH_REQUIREMENTS_MISSING');
  assert.equal(refusal(published, { venueName: null }), 'PUBLISH_REQUIREMENTS_MISSING');
  assert.equal(refusal(published, { ticketingMode: 'NONE', venueName: null }), 'TICKETING_MODE_LOCKED');
  assert.equal(refusal(ended, { name: '새 이름' }), 'INVALID_SHOW_STATUS');
  assert.equal(refusal(ended, { ticketingMode: 'FREE_GENERAL_ADMISSION' }), 'INVALID_SHOW_STATUS');
});
