// UC-04–UC-07 without a database: who may use a show route, how participants are listed, why a show
// update or a publish is refused (R9, R10, R58), the publish readiness (D41), what a cue sheet save changes (R13, D9–D11) and how the show
// page and the cue sheet are put together. test/db/show.test.ts, show-participant.test.ts,
// show-page.test.ts and cue-sheet.test.ts cover the routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allowsShow,
  heldAccess,
  participantsOf,
  sortRoles,
  staffChangeFor,
  withLineupRole,
  withOfficerStaff,
} from '../src/auth/domain/show-roles.js';
import {
  planSave,
  studioCueSheet,
  type SavePlan,
  type SegmentInput,
  type StoredSegment,
} from '../src/show/domain/cue-sheet.js';
import { scheduleIsValid, showPhase } from '../src/show/domain/show-phase.js';
import { hasPhotoRoom, maxShowPhotos, nextPhotoPosition } from '../src/show/domain/show-photos.js';
import { byPerformerName } from '../src/show/domain/show-artists.js';
import { bookingInfo, lineupProfiles, pageSetlist, plannedStarts } from '../src/show/domain/show-page.js';
import { missingBooking, publishRefusal, readiness, type PublishValues } from '../src/show/domain/publish.js';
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
  assert.equal(allowsShow([], 'OFFICER', ['PRESIDENT']), false);
  assert.equal(allowsShow([], 'PRESIDENT', ['PRESIDENT']), true);
});

test('R55: an officer of the club that runs the show is its staff without a stored row; a member needs the row', () => {
  // Check-in, walk-in, manual entry, entry status and the roster take the lead or staff (D48).
  assert.equal(allowsShow([], 'OFFICER', ['LEAD', 'STAFF']), true);
  assert.equal(allowsShow([], 'PRESIDENT', ['LEAD', 'STAFF']), true);
  assert.equal(allowsShow([], 'MEMBER', ['LEAD', 'STAFF']), false);
  assert.equal(allowsShow(['STAFF'], 'MEMBER', ['LEAD', 'STAFF']), true);
  // An officer elsewhere is no officer here.
  assert.equal(allowsShow([], undefined, ['LEAD', 'STAFF']), false);
  // Staff is a show role, so an officer is a show participant too.
  assert.equal(allowsShow([], 'OFFICER', ['SHOW_PARTICIPANT']), true);
  // An officer is staff but not the lead.
  assert.equal(allowsShow([], 'OFFICER', ['LEAD']), false);
  assert.deepEqual(heldAccess([], 'OFFICER', ['OFFICER', 'STAFF']), ['OFFICER', 'STAFF']);

  assert.deepEqual(withOfficerStaff(['ARTIST', 'LEAD'], 'PRESIDENT'), ['LEAD', 'STAFF', 'ARTIST']);
  // A staff row stored for an officer (ADR 0013) gives the role once.
  assert.deepEqual(withOfficerStaff(['STAFF'], 'OFFICER'), ['STAFF']);
  assert.deepEqual(withOfficerStaff(['ARTIST'], 'MEMBER'), ['ARTIST']);
  assert.deepEqual(withOfficerStaff([], undefined), []);

  assert.equal(staffChangeFor('OFFICER', 'GRANT'), 'NOTHING');
  assert.equal(staffChangeFor('PRESIDENT', 'GRANT'), 'NOTHING');
  assert.equal(staffChangeFor('OFFICER', 'REMOVE'), 'OFFICER_IS_STAFF');
  assert.equal(staffChangeFor('PRESIDENT', 'REMOVE'), 'OFFICER_IS_STAFF');
  assert.equal(staffChangeFor('MEMBER', 'GRANT'), 'STORE');
  assert.equal(staffChangeFor('MEMBER', 'REMOVE'), 'STORE');
});

test('participants list the lead first, then by Korean name; each account has roles in the order LEAD, STAFF, ARTIST', () => {
  const row = (name: string, role: 'LEAD' | 'STAFF' | 'ARTIST') => ({ accountId: name, role });
  const member = (name: string, role: 'PRESIDENT' | 'OFFICER' | 'MEMBER' = 'MEMBER') => ({
    accountId: name,
    email: `${name}@example.com`,
    name,
    role,
  });
  const members = [member('하늘'), member('가람'), member('나래'), member('다온'), member('마루', 'OFFICER'), member('바다', 'PRESIDENT')];
  assert.deepEqual(
    participantsOf([row('하늘', 'ARTIST'), row('가람', 'STAFF'), row('하늘', 'STAFF'), row('나래', 'ARTIST'), row('나래', 'LEAD')], members).map(
      ({ name, clubRole, roles }) => [name, clubRole, roles],
    ),
    [
      ['나래', 'MEMBER', ['LEAD', 'ARTIST']],
      ['가람', 'MEMBER', ['STAFF']],
      // R55: officers are staff with no stored row. A member with no role is left out.
      ['마루', 'OFFICER', ['STAFF']],
      ['바다', 'PRESIDENT', ['STAFF']],
      ['하늘', 'MEMBER', ['STAFF', 'ARTIST']],
    ],
  );
  assert.deepEqual(participantsOf([], [member('다온')]), []);
  assert.deepEqual(participantsOf([], []), []);
  assert.deepEqual(sortRoles(['ARTIST', 'LEAD', 'STAFF']), ['LEAD', 'STAFF', 'ARTIST']);
});

// A 19:00–21:00 show in Korean time (docs/architecture/api.md, 공연 일정과 상태).
const showStart = new Date('2027-03-01T19:00:00+09:00');
const showEnd = new Date('2027-03-01T21:00:00+09:00');
const second = (offset: number, from: Date) => new Date(from.getTime() + offset * 1000);

test('R49: the phase is the half-open [startsAt, endsAt): the start second is in progress, the end second ended', () => {
  const show = { status: 'PUBLISHED', startsAt: showStart, endsAt: showEnd } as const;
  assert.equal(showPhase(show, second(-1, showStart)), 'SCHEDULED');
  assert.equal(showPhase(show, showStart), 'IN_PROGRESS');
  assert.equal(showPhase(show, second(-1, showEnd)), 'IN_PROGRESS');
  assert.equal(showPhase(show, showEnd), 'ENDED');
  assert.equal(showPhase(show, second(3600, showEnd)), 'ENDED');
  // One millisecond before the start is still before it.
  assert.equal(showPhase(show, new Date(showStart.getTime() - 1)), 'SCHEDULED');
  // A draft has no phase, whatever its dates; a stored ENDED (retiring, #153) reads as ended. A published
  // show without an end is in progress from its start on.
  assert.equal(showPhase({ ...show, status: 'DRAFT' }, showStart), null);
  assert.equal(showPhase({ ...show, endsAt: null }, second(-1, showStart)), 'SCHEDULED');
  assert.equal(showPhase({ ...show, endsAt: null }, second(86400, showEnd)), 'IN_PROGRESS');
  assert.equal(showPhase({ ...show, status: 'ENDED' }, second(-1, showStart)), 'ENDED');
});

test('R49: instants are compared, not local dates: the same moment in +09:00 and Z is one phase, across midnight too', () => {
  // 23:00 on 31 December in Korea to 01:00 on 1 January: 14:00–16:00 UTC on 31 December.
  const startsAt = new Date('2026-12-31T23:00:00+09:00');
  const endsAt = new Date('2027-01-01T01:00:00+09:00');
  const show = { status: 'PUBLISHED', startsAt, endsAt } as const;
  assert.equal(startsAt.getTime(), new Date('2026-12-31T14:00:00Z').getTime());
  assert.equal(showPhase(show, new Date('2027-01-01T00:30:00+09:00')), 'IN_PROGRESS');
  assert.equal(showPhase(show, new Date('2026-12-31T15:30:00Z')), 'IN_PROGRESS');
  assert.equal(showPhase(show, new Date('2027-01-01T01:00:00+09:00')), 'ENDED');
  assert.equal(showPhase(show, new Date('2026-12-31T16:00:00Z')), 'ENDED');
  assert.equal(showPhase(show, new Date('2026-12-31T22:59:59+09:00')), 'SCHEDULED');
});

test('R48: the end is after the start; the same instant is refused; a half not set is not judged', () => {
  assert.equal(scheduleIsValid(showStart, showEnd), true);
  assert.equal(scheduleIsValid(showStart, showStart), false);
  assert.equal(scheduleIsValid(showEnd, showStart), false);
  assert.equal(scheduleIsValid(showStart, second(1, showStart)), true);
  // +09:00 and Z of one instant are the same instant.
  assert.equal(scheduleIsValid(new Date('2027-03-01T19:00:00+09:00'), new Date('2027-03-01T10:00:00Z')), false);
  assert.equal(scheduleIsValid(null, showEnd), true);
  assert.equal(scheduleIsValid(showStart, null), true);
});

test('clearing a publish value limits an update to drafts (R58); one half of the schedule is judged with the stored other', () => {
  const now = new Date('2027-02-01T00:00:00Z');
  const guard = (over: object) => ({ now, ticketingMode: undefined, draftOnly: false, startsBefore: undefined, endsAfter: undefined, ...over });
  assert.deepEqual(updateGuard({ name: '정기공연' }, now), guard({}));
  assert.deepEqual(updateGuard({ startsAt: null }, now), guard({ draftOnly: true }));
  // Every value publishing needs, the end included (decision 15), and none it does not.
  for (const field of ['endsAt', 'venueName', 'description', 'venueGuide', 'notice'] as const) {
    assert.deepEqual(updateGuard({ [field]: null }, now), guard({ draftOnly: true }), field);
  }
  assert.deepEqual(updateGuard({ venueLocation: null, accentColor: null }, now), guard({}));
  assert.deepEqual(updateGuard({ description: '새 소개' }, now), guard({}));
  assert.deepEqual(updateGuard({ ticketingMode: 'NONE' }, now), guard({ ticketingMode: 'NONE' }));
  // Only the start sent: the stored end must come after it. Only the end sent: the stored start before it.
  assert.deepEqual(updateGuard({ startsAt: showStart }, now), guard({ endsAfter: showStart }));
  assert.deepEqual(updateGuard({ endsAt: showEnd }, now), guard({ startsBefore: showEnd }));
  // Both sent: the request is checked on its own.
  assert.deepEqual(updateGuard({ venueName: '학생회관', startsAt: showStart, endsAt: showEnd }, now), guard({}));
  assert.deepEqual(updateGuard({ startsAt: showStart, endsAt: null }, now), guard({ draftOnly: true }));
});

test('R10, R48, R58, decision 16: a published show keeps its mode and publish values; an ended show takes no change', () => {
  const before = second(-1, showStart);
  const draft = { status: 'DRAFT', ticketingMode: 'FREE_GENERAL_ADMISSION', startsAt: null, endsAt: null } as const;
  const published = { status: 'PUBLISHED', ticketingMode: 'FREE_GENERAL_ADMISSION', startsAt: showStart, endsAt: showEnd } as const;

  const locked = { code: 'TICKETING_MODE_LOCKED' };
  assert.equal(refusal(draft, { ticketingMode: 'NONE', startsAt: null }, before), undefined);
  assert.deepEqual(refusal(published, { ticketingMode: 'NONE' }, before), locked);
  // Sending the mode it already has is no change.
  assert.equal(refusal(published, { ticketingMode: 'FREE_GENERAL_ADMISSION', name: '새 이름' }, before), undefined);
  // missingFields names what the patch clears (docs/architecture/api.md, 오류 코드).
  const missing = (...missingFields: string[]) => ({ code: 'PUBLISH_REQUIREMENTS_MISSING', missingFields });
  assert.deepEqual(refusal(published, { startsAt: null }, before), missing('startsAt'));
  assert.deepEqual(refusal(published, { endsAt: null }, before), missing('endsAt'));
  assert.deepEqual(refusal(published, { venueName: null, startsAt: showStart }, before), missing('venueName'));
  assert.deepEqual(refusal(published, { venueName: null, startsAt: null }, before), missing('startsAt', 'venueName'));
  // In the order publishing lists them, whatever order the patch sends.
  assert.deepEqual(
    refusal(published, { notice: null, description: null, venueGuide: null }, before),
    missing('description', 'venueGuide', 'notice'),
  );
  assert.equal(refusal(published, { venueLocation: null, description: '새 소개' }, before), undefined);
  // A draft clears them.
  assert.equal(refusal(draft, { description: null, notice: null, endsAt: null }, before), undefined);
  assert.deepEqual(refusal(published, { ticketingMode: 'NONE', venueName: null }, before), locked);

  // R48 with the stored half: moving the start to the stored end, or the end to the stored start.
  const schedule = { code: 'VALIDATION_FAILED', errors: [{ field: 'endsAt', message: '종료 예정 시각은 시작 예정 시각보다 늦어야 합니다.' }] };
  assert.deepEqual(refusal(published, { startsAt: showEnd }, before), schedule);
  assert.deepEqual(refusal(published, { endsAt: second(-60, showStart) }, before), schedule);
  assert.deepEqual(refusal({ ...draft, startsAt: showStart }, { endsAt: showStart }, before), schedule);
  assert.equal(refusal(published, { endsAt: second(3600, showEnd) }, before), undefined);

  // Ended by the clock: from the end second on, every change is refused, a later end included.
  const ended = { code: 'INVALID_SHOW_STATUS', showStatus: 'PUBLISHED', showPhase: 'ENDED' };
  assert.deepEqual(refusal(published, { name: '새 이름' }, showEnd), ended);
  assert.deepEqual(refusal(published, { endsAt: second(3600, showEnd) }, showEnd), ended);
  assert.equal(refusal(published, { name: '새 이름' }, second(-1, showEnd)), undefined);
  // A draft has no phase: its past dates are still changed. A published show without an end never ends.
  assert.equal(refusal({ ...draft, startsAt: showStart, endsAt: showEnd }, { name: '새 이름' }, second(3600, showEnd)), undefined);
  assert.equal(refusal({ ...published, endsAt: null }, { name: '새 이름' }, second(86400, showEnd)), undefined);
  // The stored ENDED (retiring, #153).
  assert.deepEqual(refusal({ ...published, status: 'ENDED' }, { name: '새 이름' }, before), { ...ended, showStatus: 'ENDED' });
});

// A show that meets every condition but its booking (D41).
const ready: PublishValues = {
  ticketingMode: 'NONE',
  startsAt: showStart,
  endsAt: showEnd,
  venueName: '학생회관',
  description: '정기공연',
  venueGuide: '정문 오른쪽 계단',
  notice: '음식물 반입 금지',
};
const booked = { capacity: 120, bookingOpensAt: new Date('2027-02-20T03:00:00Z') };

test('R60: a show takes photos up to eight; a new one goes after the largest position, gaps left as they are', () => {
  assert.equal(maxShowPhotos, 8);
  assert.deepEqual([0, 7, 8, 9].map(hasPhotoRoom), [true, true, false, false]);
  assert.equal(nextPhotoPosition([]), 1);
  assert.equal(nextPhotoPosition([1, 2, 3]), 4);
  // The third was taken away: the next is still last, and no position is reused.
  assert.equal(nextPhotoPosition([1, 2, 4, 5]), 6);
  assert.equal(nextPhotoPosition([9, 3]), 10);
});

test('R58: a draft is published with the schedule, venue, description, guide and notice, and a free show with its booking', () => {
  const missing = (...missingFields: string[]) => ({ code: 'PUBLISH_REQUIREMENTS_MISSING', missingFields });
  assert.equal(publishRefusal({ ...ready, status: 'DRAFT' }, undefined), undefined);
  // Each show value on its own, then all of them in publishing's order.
  for (const field of ['startsAt', 'endsAt', 'venueName', 'description', 'venueGuide', 'notice'] as const) {
    assert.deepEqual(publishRefusal({ ...ready, status: 'DRAFT', [field]: null }, undefined), missing(field), field);
  }
  const empty = { ...ready, startsAt: null, endsAt: null, venueName: null, description: null, venueGuide: null, notice: null };
  assert.deepEqual(
    publishRefusal({ ...empty, status: 'DRAFT', ticketingMode: 'FREE_GENERAL_ADMISSION' }, undefined),
    missing('startsAt', 'endsAt', 'venueName', 'description', 'venueGuide', 'notice', 'capacity', 'bookingOpensAt'),
  );
  // A show without tickets needs no booking, even one that is set (left from before a mode change).
  assert.equal(publishRefusal({ ...ready, status: 'DRAFT' }, { capacity: 0, bookingOpensAt: null }), undefined);
  // The status comes first: a published show is not published again, whatever it lacks.
  for (const status of ['PUBLISHED', 'ENDED'] as const) {
    assert.deepEqual(publishRefusal({ ...empty, status }, undefined), { code: 'INVALID_SHOW_STATUS', showStatus: status });
  }
});

test('R58: a free show needs a capacity of one or more and a booking opening', () => {
  const free = 'FREE_GENERAL_ADMISSION';
  assert.deepEqual(missingBooking('NONE', undefined), []);
  assert.deepEqual(missingBooking(free, undefined), ['capacity', 'bookingOpensAt']);
  assert.deepEqual(missingBooking(free, booked), []);
  assert.deepEqual(missingBooking(free, { ...booked, capacity: 0 }), ['capacity']);
  assert.deepEqual(missingBooking(free, { ...booked, capacity: 1 }), []);
  assert.deepEqual(missingBooking(free, { ...booked, bookingOpensAt: null }), ['bookingOpensAt']);
  assert.deepEqual(missingBooking(free, { capacity: 0, bookingOpensAt: null }), ['capacity', 'bookingOpensAt']);
});

test('D41: the five readiness items, what each lacks, how many remain and the next one', () => {
  const keys = ['BASIC', 'SCHEDULE', 'DESCRIPTION', 'GUIDE', 'BOOKING'];
  const all = readiness(ready, undefined);
  assert.deepEqual(all.items.map((item) => [item.key, item.done, item.missingFields]), keys.map((key) => [key, true, []]));
  assert.deepEqual([all.remaining, all.next], [0, null]);

  const draft = readiness({ ...ready, ticketingMode: 'FREE_GENERAL_ADMISSION', endsAt: null, description: null, notice: null }, undefined);
  assert.deepEqual(
    draft.items.map((item) => [item.key, item.done, item.missingFields]),
    [
      ['BASIC', true, []],
      ['SCHEDULE', false, ['endsAt']],
      ['DESCRIPTION', false, ['description']],
      ['GUIDE', false, ['notice']],
      ['BOOKING', false, ['capacity', 'bookingOpensAt']],
    ],
  );
  assert.deepEqual([draft.remaining, draft.next], [4, 'SCHEDULE']);

  // The next item is the first open one in the page's order, not the first value missing.
  const late = readiness({ ...ready, ticketingMode: 'FREE_GENERAL_ADMISSION', notice: null }, { capacity: 0, bookingOpensAt: null });
  assert.deepEqual([late.remaining, late.next], [2, 'GUIDE']);
  assert.deepEqual(readiness({ ...ready, ticketingMode: 'FREE_GENERAL_ADMISSION' }, booked).next, null);
});

test('booking stays closed until tickets are allocated (UC-08) and closes when the show ends; a show without booking says nothing', () => {
  const free = { ticketingMode: 'FREE_GENERAL_ADMISSION' } as const;
  assert.equal(bookingInfo({ ticketingMode: 'NONE' }, 'SCHEDULED'), null);
  assert.deepEqual(bookingInfo(free, null), { status: 'NOT_OPEN', opensAt: null });
  assert.deepEqual(bookingInfo(free, 'SCHEDULED'), { status: 'NOT_OPEN', opensAt: null });
  assert.deepEqual(bookingInfo(free, 'IN_PROGRESS'), { status: 'NOT_OPEN', opensAt: null });
  assert.deepEqual(bookingInfo(free, 'ENDED'), { status: 'CLOSED', opensAt: null });
});

test('planned starts add each length and changeover in order; a skipped segment has none and takes no time', () => {
  const startsAt = new Date('2027-03-01T10:00:00Z');
  const segment = (segmentId: string, expectedDuration: number, changeoverDuration: number, status = 'SCHEDULED' as const) => ({
    segmentId,
    status,
    expectedDuration,
    changeoverDuration,
  });
  const planned = plannedStarts(startsAt, [
    segment('a', 600, 120),
    { ...segment('b', 900, 300), status: 'SKIPPED' as const },
    segment('c', 300, 0),
    segment('d', 60, 0),
  ]);
  assert.deepEqual(
    [...planned].map(([id, at]) => [id, at?.toISOString() ?? null]),
    [
      ['a', '2027-03-01T10:00:00.000Z'],
      ['b', null],
      ['c', '2027-03-01T10:12:00.000Z'],
      ['d', '2027-03-01T10:17:00.000Z'],
    ],
  );
  assert.deepEqual([...plannedStarts(null, [segment('a', 600, 0)]).values()], [null]);
});

test('the setlist follows positions and names the artists of a segment by name, until #153', () => {
  const startsAt = new Date('2027-03-01T10:00:00Z');
  const row = (segmentId: string, position: number, title: string) => ({
    segmentId,
    position,
    title,
    status: 'SCHEDULED' as const,
    expectedDuration: 600,
    changeoverDuration: 0,
  });
  const artist = (artistId: string, name: string) => ({ artistId, slug: artistId, name, tagline: null, photoKey: null, bio: '소개' });
  const setlist = pageSetlist(
    startsAt,
    [row('s2', 2, '두 번째'), row('s1', 1, '첫 무대'), row('s3', 3, '인터미션')],
    [
      { segmentId: 's2', artistId: 'sky' },
      { segmentId: 's2', artistId: 'nare' },
      { segmentId: 's1', artistId: 'sky' },
      // An artist with no profile among the club's is left out rather than shown without a name.
      { segmentId: 's1', artistId: 'gone' },
    ],
    [artist('sky', '하늘'), artist('nare', '나래')],
  );
  assert.deepEqual(
    setlist.map(({ position, title, artists, plannedStartAt }) => [position, title, artists.map((a) => a.name), plannedStartAt?.toISOString()]),
    [
      [1, '첫 무대', ['하늘'], '2027-03-01T10:00:00.000Z'],
      [2, '두 번째', ['나래', '하늘'], '2027-03-01T10:10:00.000Z'],
      [3, '인터미션', [], '2027-03-01T10:20:00.000Z'],
    ],
  );
  assert.deepEqual(Object.keys(setlist[0]!.artists[0]!).sort(), ['artistId', 'name', 'slug']);
});

test('D27, D33: the performers are the whole lineup by name; a profile the club no longer has is left out', () => {
  const artist = (artistId: string, name: string) => ({ artistId, slug: artistId, name, tagline: '보컬', photoKey: null, bio: null });
  assert.deepEqual(
    lineupProfiles(['sky', 'gone', 'nare'], [artist('sky', '하늘'), artist('nare', '나래'), artist('other', '가람')]).map(({ name }) => name),
    ['나래', '하늘'],
  );
  assert.deepEqual(lineupProfiles([], [artist('sky', '하늘')]), []);
});

test('decision 28: the lineup reads by name in 가나다 order (digits, Hangul, then Latin, case ignored), then slug and id', () => {
  const performer = (name: string, slug: string, artistId = slug) => ({ artistId, slug, name });
  const lineup = [
    performer('band', 'b'),
    performer('하늘 트리오', 'sky'),
    performer('가람', 'zz'),
    performer('Apple', 'a'),
    performer('2호선', 'line'),
    performer('가람', 'aa'),
    performer('가람', 'aa', '0002'),
    performer('가람', 'aa', '0001'),
  ];
  assert.deepEqual(
    byPerformerName(lineup).map(({ name, slug, artistId }) => `${name} ${slug} ${artistId}`),
    ['2호선 line line', '가람 aa 0001', '가람 aa 0002', '가람 aa aa', '가람 zz zz', '하늘 트리오 sky sky', 'Apple a a', 'band b b'],
  );
  // The input is left as it was.
  assert.equal(lineup[0]!.name, 'band');
  assert.deepEqual(byPerformerName([]), []);
});

test('R52: names that differ only in case are the same name, so the slug decides', () => {
  const performer = (name: string, slug: string) => ({ artistId: slug, slug, name });
  assert.deepEqual(
    byPerformerName([performer('apple', 'z'), performer('APPLE', 'm'), performer('Apple', 'a')]).map(({ slug }) => slug),
    ['a', 'm', 'z'],
  );
});

test('decision 18: a linked profile in the lineup gives the artist role, sorted with the stored ones and never twice', () => {
  assert.deepEqual(withLineupRole([], true), ['ARTIST']);
  assert.deepEqual(withLineupRole(['STAFF', 'LEAD'], true), ['LEAD', 'STAFF', 'ARTIST']);
  assert.deepEqual(withLineupRole(['ARTIST'], true), ['ARTIST']);
  assert.deepEqual(withLineupRole(['STAFF'], false), ['STAFF']);
  // A stored artist role still counts until #153.
  assert.deepEqual(withLineupRole(['ARTIST'], false), ['ARTIST']);
  assert.equal(allowsShow(withLineupRole([], true), 'MEMBER', ['SHOW_PARTICIPANT']), true);
  assert.equal(allowsShow(withLineupRole([], true), 'MEMBER', ['LEAD', 'OFFICER']), false);
});

test('a route open to several roles learns which ones the account holds, in the order the route lists them', () => {
  assert.deepEqual(heldAccess(['STAFF'], 'OFFICER', ['OFFICER', 'STAFF']), ['OFFICER', 'STAFF']);
  assert.deepEqual(heldAccess(['STAFF', 'ARTIST'], 'MEMBER', ['OFFICER', 'STAFF']), ['STAFF']);
  assert.deepEqual(heldAccess(['ARTIST'], 'MEMBER', ['OFFICER', 'STAFF']), []);
});

// A stored segment that has not started, with an empty stage plan.
const stored = (segmentId: string, position: number, status: StoredSegment['status'] = 'SCHEDULED'): StoredSegment => ({
  segmentId,
  position,
  title: `무대 ${segmentId}`,
  expectedDuration: 300,
  changeoverDuration: 60,
  status,
  startedAt: status === 'SCHEDULED' || status === 'SKIPPED' ? null : new Date('2027-03-01T10:00:00Z'),
  endedAt: status === 'DONE' ? new Date('2027-03-01T10:05:00Z') : null,
  micCount: null,
  soundFileName: null,
  lightingRequest: null,
  changeoverNote: null,
  staffNote: null,
  rehearsalPosition: null,
  performerReady: false,
});

// The segment as the studio sends it back unchanged, with its cast.
const sent = (segment: StoredSegment, artistIds: string[] = []): SegmentInput => ({
  segmentId: segment.segmentId,
  title: segment.title,
  artistIds,
  expectedDuration: segment.expectedDuration,
  changeoverDuration: segment.changeoverDuration,
  micCount: segment.micCount,
  soundFileName: segment.soundFileName,
  lightingRequest: segment.lightingRequest,
  changeoverNote: segment.changeoverNote,
  staffNote: segment.staffNote,
  rehearsalPosition: segment.rehearsalPosition,
  performerReady: segment.performerReady,
});

const fresh = (title: string): SegmentInput => ({ ...sent(stored('new', 1)), segmentId: undefined, title });

const asPlan = (result: ReturnType<typeof planSave>): SavePlan => {
  assert.ok(!('code' in result), JSON.stringify(result));
  return result as SavePlan;
};

test('UC-06: an officer reorders, adds, deletes and recasts in one save; the request order is the positions (R11)', () => {
  const [a, b, c] = [stored('a', 1), stored('b', 2), stored('c', 3)];
  const cast = [
    { segmentId: 'a', artistId: 'sky' },
    { segmentId: 'b', artistId: 'nare' },
  ];
  const plan = asPlan(
    planSave([a, b, c], cast, [sent(b, ['nare', 'garam']), fresh('인터미션'), sent(a, [])], 'OFFICER'),
  );
  assert.deepEqual(plan.deleted, ['c']);
  assert.deepEqual(
    plan.changed.map(({ segmentId, position }) => [segmentId, position]),
    [
      ['b', 1],
      ['a', 3],
    ],
  );
  assert.deepEqual(
    plan.added.map(({ position, values, artistIds }) => [position, values.title, artistIds]),
    [[2, '인터미션', []]],
  );
  assert.deepEqual(plan.castAdded, [{ segmentId: 'b', artistId: 'garam' }]);
  assert.deepEqual(plan.castRemoved, [{ segmentId: 'a', artistId: 'sky' }]);
  assert.deepEqual(plan.artistIds.sort(), ['garam', 'nare']);
  // A segment sent back as it is stored is not written again.
  assert.deepEqual(asPlan(planSave([a, b], [], [sent(a), sent(b)], 'OFFICER')).changed, []);
});

test('UC-06: a segment id that is not in this cue sheet is refused', () => {
  const a = stored('a', 1);
  assert.deepEqual(planSave([a], [], [sent(a), sent(stored('other-show', 2))], 'OFFICER'), {
    code: 'REFERENCE_NOT_FOUND',
    field: 'segmentId',
  });
});

test('D9, D10: staff change the stage plan; adding, deleting, moving, renaming, recasting or retiming is refused', () => {
  const [a, b] = [stored('a', 1), stored('b', 2)];
  const cast = [{ segmentId: 'a', artistId: 'sky' }];
  const save = (request: SegmentInput[]) => planSave([a, b], cast, request, 'STAFF');
  const plan = asPlan(save([{ ...sent(a, ['sky']), micCount: 4, staffNote: '무선 마이크', performerReady: true }, sent(b)]));
  assert.deepEqual(plan.changed.map(({ segmentId, values }) => [segmentId, values.micCount, values.performerReady]), [['a', 4, true]]);
  const forbidden = { code: 'FORBIDDEN' };
  assert.deepEqual(save([sent(a, ['sky']), sent(b), fresh('앵콜')]), forbidden);
  assert.deepEqual(save([sent(a, ['sky'])]), forbidden);
  assert.deepEqual(save([sent(b), sent(a, ['sky'])]), forbidden);
  assert.deepEqual(save([{ ...sent(a, ['sky']), title: '새 제목' }, sent(b)]), forbidden);
  assert.deepEqual(save([sent(a, []), sent(b)]), forbidden);
  assert.deepEqual(save([{ ...sent(a, ['sky']), expectedDuration: 301 }, sent(b)]), forbidden);
  assert.deepEqual(save([sent(a, ['sky']), { ...sent(b), changeoverDuration: 0 }]), forbidden);
  // An officer may do all of it.
  assert.ok(!('code' in planSave([a, b], cast, [sent(b), fresh('앵콜')], 'OFFICER')));
});

test('R13, D11: once a segment has started, the order is fixed; later segments may be added, deleted or edited', () => {
  const [done, skipped, c, d] = [stored('done', 1, 'DONE'), stored('skipped', 2, 'SKIPPED'), stored('c', 3), stored('d', 4)];
  const save = (request: SegmentInput[]) => planSave([done, skipped, c, d], [], request, 'OFFICER');
  const locked = { code: 'SEGMENT_ORDER_LOCKED' };
  assert.deepEqual(save([sent(done), sent(skipped), sent(d), sent(c)]), locked);
  assert.deepEqual(save([sent(skipped), sent(done), sent(c), sent(d)]), locked);
  assert.deepEqual(save([fresh('오프닝'), sent(done), sent(skipped), sent(c), sent(d)]), locked);
  assert.deepEqual(save([sent(done), fresh('사이'), sent(skipped), sent(c), sent(d)]), locked);
  assert.deepEqual(save([sent(done), sent(c), sent(d)]), locked);
  // A request shorter than the started segments leaves the later ones out: still a delete (#130 review).
  assert.deepEqual(save([]), locked);
  assert.deepEqual(save([sent(done)]), locked);
  // After the started ones: a new segment anywhere, deleting one that has not started, editing any.
  const plan = asPlan(save([{ ...sent(done), title: '오프닝 (고침)' }, sent(skipped), fresh('앵콜 전'), sent(d)]));
  assert.deepEqual(plan.deleted, ['c']);
  assert.deepEqual(plan.added.map(({ position }) => position), [3]);
  // d keeps position 4: c leaves it and the new segment takes 3, so only the edited title is written.
  assert.deepEqual(plan.changed.map(({ segmentId, position }) => [segmentId, position]), [['done', 1]]);
  // A live segment counts as started.
  const live = stored('live', 1, 'LIVE');
  assert.deepEqual(planSave([live, stored('x', 2)], [], [sent(stored('x', 2)), sent(live)], 'OFFICER'), locked);
});

test('the cue sheet lists segments by position with planned starts, artists by name and the stage plan', () => {
  const startsAt = new Date('2027-03-01T10:00:00Z');
  const view = studioCueSheet(
    { showId: 'show', startsAt },
    { version: 3, updatedAt: new Date('2027-02-01T00:00:00Z') },
    [stored('b', 2), { ...stored('a', 1, 'SKIPPED'), staffNote: '취소' }, stored('c', 3)],
    [
      { segmentId: 'b', artistId: 'sky' },
      { segmentId: 'b', artistId: 'nare' },
    ],
    [
      { artistId: 'sky', name: '하늘' },
      { artistId: 'nare', name: '나래' },
    ],
  );
  assert.equal(view.cueSheetVersion, 3);
  assert.equal(view.updatedAt, '2027-02-01T00:00:00.000Z');
  assert.deepEqual(
    view.segments.map(({ segmentId, position, plannedStartAt, artists }) => [segmentId, position, plannedStartAt, artists.map((a) => a.name)]),
    [
      ['a', 1, null, []],
      ['b', 2, '2027-03-01T10:00:00.000Z', ['나래', '하늘']],
      ['c', 3, '2027-03-01T10:06:00.000Z', []],
    ],
  );
  assert.equal(view.segments[0]!.staffNote, '취소');
});
