// UC-04–UC-07 without a database: who may use a show route, how participants are listed, why a show
// update or a publish is refused (R9, R10), what a cue sheet save changes (R13, D9–D11) and how the show
// page and the cue sheet are put together. test/db/show.test.ts, show-participant.test.ts,
// show-page.test.ts and cue-sheet.test.ts cover the routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowsShow, heldAccess, participantsOf, sortRoles } from '../src/auth/domain/show-roles.js';
import {
  planSave,
  studioCueSheet,
  type SavePlan,
  type SegmentInput,
  type StoredSegment,
} from '../src/show/domain/cue-sheet.js';
import { bookingInfo, plannedStarts, publishRefusal, setlistAndPerformers } from '../src/show/domain/show-page.js';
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

test('R9: only a draft with a date and a venue is published', () => {
  const startsAt = new Date('2027-03-01T10:00:00Z');
  assert.equal(publishRefusal({ status: 'DRAFT', startsAt, venueName: '학생회관' }), undefined);
  assert.deepEqual(publishRefusal({ status: 'DRAFT', startsAt: null, venueName: null }), {
    code: 'PUBLISH_REQUIREMENTS_MISSING',
    missingFields: ['startsAt', 'venueName'],
  });
  assert.deepEqual(publishRefusal({ status: 'DRAFT', startsAt, venueName: null }), {
    code: 'PUBLISH_REQUIREMENTS_MISSING',
    missingFields: ['venueName'],
  });
  // The status comes first: a published show is not published again, whatever it lacks.
  for (const status of ['PUBLISHED', 'ENDED'] as const) {
    assert.deepEqual(publishRefusal({ status, startsAt: null, venueName: null }), { code: 'INVALID_SHOW_STATUS', showStatus: status });
  }
});

test('booking stays closed until tickets are allocated (UC-08); a show without booking says nothing', () => {
  assert.equal(bookingInfo({ status: 'PUBLISHED', ticketingMode: 'NONE' }), null);
  assert.deepEqual(bookingInfo({ status: 'DRAFT', ticketingMode: 'FREE_GENERAL_ADMISSION' }), { status: 'NOT_OPEN', opensAt: null });
  assert.deepEqual(bookingInfo({ status: 'PUBLISHED', ticketingMode: 'FREE_GENERAL_ADMISSION' }), { status: 'NOT_OPEN', opensAt: null });
  assert.deepEqual(bookingInfo({ status: 'ENDED', ticketingMode: 'FREE_GENERAL_ADMISSION' }), { status: 'CLOSED', opensAt: null });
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

test('the setlist follows positions; performers come in the order of their first segment, once each', () => {
  const startsAt = new Date('2027-03-01T10:00:00Z');
  const row = (segmentId: string, position: number, title: string) => ({
    segmentId,
    position,
    title,
    status: 'SCHEDULED' as const,
    expectedDuration: 600,
    changeoverDuration: 0,
  });
  const artist = (artistId: string, name: string) => ({ artistId, slug: artistId, name, photoKey: null, bio: '소개' });
  const { setlist, performers } = setlistAndPerformers(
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
  assert.deepEqual(
    performers.map((p) => p.name),
    ['하늘', '나래'],
  );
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
