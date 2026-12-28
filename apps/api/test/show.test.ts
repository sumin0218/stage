// UC-04 and UC-05 without a database: who may use a show route, how participants are listed and why
// a show update is refused (R10). test/db/show.test.ts and test/db/show-participant.test.ts cover the
// routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowsShow, participantsOf, sortRoles } from '../src/auth/domain/show-roles.js';
import { refusal, updateGuard } from '../src/show/domain/show-update.js';

test('a show route needs one of its x-stage-roles in this show; SHOW_PARTICIPANT is any show role', () => {
  assert.equal(allowsShow(['ARTIST'], 'MEMBER', ['SHOW_PARTICIPANT']), true);
  assert.equal(allowsShow(['STAFF'], 'MEMBER', ['SHOW_PARTICIPANT']), true);
  assert.equal(allowsShow([], 'MEMBER', ['SHOW_PARTICIPANT']), false);
  assert.equal(allowsShow(['LEAD'], 'MEMBER', ['LEAD']), true);
  assert.equal(allowsShow(['STAFF', 'ARTIST'], 'MEMBER', ['LEAD']), false);
  // One listed role is enough: live commands and check-in take the lead or staff (D10).
  assert.equal(allowsShow(['STAFF'], 'MEMBER', ['LEAD', 'STAFF']), true);
  assert.equal(allowsShow(['LEAD'], 'MEMBER', ['LEAD', 'STAFF']), true);
  // An artist runs nothing on the day, and a lead does not stand in for staff where only staff is listed.
  assert.equal(allowsShow(['ARTIST'], 'MEMBER', ['LEAD', 'STAFF']), false);
  assert.equal(allowsShow(['LEAD'], 'MEMBER', ['OFFICER', 'STAFF']), false);
});

test('OFFICER is the club role in the club that runs the show; the president counts as one', () => {
  assert.equal(allowsShow([], 'OFFICER', ['SHOW_PARTICIPANT', 'OFFICER']), true);
  assert.equal(allowsShow([], 'PRESIDENT', ['LEAD', 'OFFICER']), true);
  assert.equal(allowsShow([], 'MEMBER', ['SHOW_PARTICIPANT', 'OFFICER']), false);
  // Not a member of the show's club, so an officer elsewhere does not count.
  assert.equal(allowsShow([], undefined, ['LEAD', 'OFFICER']), false);
  // An officer is not a show role: a route without OFFICER still needs the show role.
  assert.equal(allowsShow([], 'OFFICER', ['SHOW_PARTICIPANT']), false);
  // Officers run live commands and check-in only with the staff role (D10).
  assert.equal(allowsShow([], 'OFFICER', ['LEAD', 'STAFF']), false);
  assert.equal(allowsShow([], 'OFFICER', ['PRESIDENT']), false);
  assert.equal(allowsShow([], 'PRESIDENT', ['PRESIDENT']), true);
});

test('participants list the lead first, then by Korean name; each account has roles in the order LEAD, STAFF, ARTIST', () => {
  const row = (name: string, role: 'LEAD' | 'STAFF' | 'ARTIST') => ({ accountId: name, email: `${name}@example.com`, name, role });
  assert.deepEqual(
    participantsOf([row('하늘', 'ARTIST'), row('가람', 'STAFF'), row('하늘', 'STAFF'), row('나래', 'ARTIST'), row('나래', 'LEAD')]).map(
      ({ name, roles }) => [name, roles],
    ),
    [
      ['나래', ['LEAD', 'ARTIST']],
      ['가람', ['STAFF']],
      ['하늘', ['STAFF', 'ARTIST']],
    ],
  );
  assert.deepEqual(participantsOf([]), []);
  assert.deepEqual(sortRoles(['ARTIST', 'LEAD', 'STAFF']), ['LEAD', 'STAFF', 'ARTIST']);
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
