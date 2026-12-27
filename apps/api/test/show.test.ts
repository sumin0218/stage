// UC-04 without a database: who may use a show route and why a show update is refused (R10).
// test/db/show.test.ts covers the routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowsShow } from '../src/auth/domain/show-roles.js';
import { refusal, updateGuard } from '../src/show/domain/show-update.js';

test('a show route needs one of its x-stage-roles in this show; SHOW_STAFF is any show role', () => {
  assert.equal(allowsShow(['DOOR_STAFF'], 'MEMBER', ['SHOW_STAFF']), true);
  assert.equal(allowsShow([], 'MEMBER', ['SHOW_STAFF']), false);
  assert.equal(allowsShow(['LEAD'], 'MEMBER', ['LEAD']), true);
  assert.equal(allowsShow(['STAGE_MANAGER', 'DOOR_STAFF'], 'MEMBER', ['LEAD']), false);
  // One listed role is enough.
  assert.equal(allowsShow(['DOOR_STAFF'], 'MEMBER', ['LEAD', 'DOOR_STAFF']), true);
  // A lead does not stand in for the other roles (docs/architecture/contexts.md, 역할별 운영 API).
  assert.equal(allowsShow(['LEAD'], 'MEMBER', ['STAGE_MANAGER']), false);
});

test('OFFICER is the club role in the club that runs the show; the president counts as one', () => {
  assert.equal(allowsShow([], 'OFFICER', ['SHOW_STAFF', 'OFFICER']), true);
  assert.equal(allowsShow([], 'PRESIDENT', ['LEAD', 'OFFICER']), true);
  assert.equal(allowsShow([], 'MEMBER', ['SHOW_STAFF', 'OFFICER']), false);
  // Not a member of the show's club, so an officer elsewhere does not count.
  assert.equal(allowsShow([], undefined, ['LEAD', 'OFFICER']), false);
  // An officer is not a show role: a route without OFFICER still needs the show role.
  assert.equal(allowsShow([], 'OFFICER', ['SHOW_STAFF']), false);
  assert.equal(allowsShow([], 'OFFICER', ['PRESIDENT']), false);
  assert.equal(allowsShow([], 'PRESIDENT', ['PRESIDENT']), true);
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

  const locked = { code: 'TICKETING_MODE_LOCKED' };
  const endedShow = { code: 'INVALID_SHOW_STATUS', showStatus: 'ENDED' };
  assert.equal(refusal(draft, { ticketingMode: 'NONE', startsAt: null }), undefined);
  assert.deepEqual(refusal(published, { ticketingMode: 'NONE' }), locked);
  // Sending the mode it already has is no change.
  assert.equal(refusal(published, { ticketingMode: 'FREE_GENERAL_ADMISSION', name: '새 이름' }), undefined);
  // missingFields names what the patch clears (docs/architecture/api.md, 오류 코드).
  const missing = (...missingFields: string[]) => ({ code: 'PUBLISH_REQUIREMENTS_MISSING', missingFields });
  assert.deepEqual(refusal(published, { startsAt: null }), missing('startsAt'));
  assert.deepEqual(refusal(published, { venueName: null, startsAt: new Date() }), missing('venueName'));
  assert.deepEqual(refusal(published, { venueName: null, startsAt: null }), missing('startsAt', 'venueName'));
  assert.deepEqual(refusal(published, { ticketingMode: 'NONE', venueName: null }), locked);
  assert.deepEqual(refusal(ended, { name: '새 이름' }), endedShow);
  assert.deepEqual(refusal(ended, { ticketingMode: 'FREE_GENERAL_ADMISSION' }), endedShow);
});
