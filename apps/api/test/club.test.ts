// UC-02, UC-03 and UC-30 without a database: who may change members, the president and officer rules, member order, artist profile rules, value formats and application decisions. School emails are in test/school.test.ts.
// test/db/club.test.ts, test/db/artist.test.ts and test/db/club-application.test.ts cover the routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareMembers,
  expelRefusal,
  filterMembers,
  handOverRefusal,
  isOfficer,
  leaveRefusal,
  mayAct,
  memberListFor,
  memberPageSize,
  pageOf,
  setRoleRefusal,
  type ClubRoleName,
} from '../src/auth/domain/club-roles.js';
import { needsSession } from '../src/auth/session.guard.js';
import {
  compareArtists,
  guestFieldsAfter,
  instagramHandleOf,
  instagramHandlePattern,
  ownerFieldsIn,
  ownerFieldsRefusal,
} from '../src/club/domain/artist.js';
import { compareClubs, decisionRefusal, isInstagramProfile, reapplyRefusal } from '../src/club/domain/club-application.js';
import { emailField, slugField } from '../src/common/validation.js';

test('officers add and expel members; only the president names officers and hands over', () => {
  // 임원진 includes the president when rights are talked about (docs/domain/glossary.md).
  assert.equal(isOfficer('PRESIDENT'), true);
  assert.equal(isOfficer('OFFICER'), true);
  assert.equal(isOfficer('MEMBER'), false);
  assert.equal(isOfficer(undefined), false);
  for (const [actor, officer, president] of [
    ['PRESIDENT', true, true],
    ['OFFICER', true, false],
    ['MEMBER', false, false],
    [undefined, false, false],
  ] as const) {
    assert.equal(mayAct(actor, 'OFFICER'), officer, `${actor} OFFICER`);
    assert.equal(mayAct(actor, 'PRESIDENT'), president, `${actor} PRESIDENT`);
  }
});

test('R2: the president changes only by a hand-over and is never expelled', () => {
  assert.equal(setRoleRefusal('PRESIDENT'), 'TARGET_IS_PRESIDENT');
  assert.equal(setRoleRefusal('OFFICER'), undefined);
  assert.equal(setRoleRefusal('MEMBER'), undefined);
  assert.equal(expelRefusal('PRESIDENT'), 'TARGET_IS_PRESIDENT');
});

test('R38: the president hands over only to an officer', () => {
  assert.equal(handOverRefusal('OFFICER'), undefined);
  assert.equal(handOverRefusal('MEMBER'), 'TARGET_NOT_OFFICER');
  // Handing over to oneself changes nothing and is refused the same way.
  assert.equal(handOverRefusal('PRESIDENT'), 'TARGET_NOT_OFFICER');
});

test('R39: expelling reaches members only; an officer is taken back first', () => {
  assert.equal(expelRefusal('OFFICER'), 'TARGET_IS_OFFICER');
  assert.equal(expelRefusal('MEMBER'), undefined);
});

test('D43, R2: members and officers leave on their own; the president hands over first', () => {
  assert.equal(leaveRefusal('PRESIDENT'), 'PRESIDENT_CANNOT_LEAVE');
  assert.equal(leaveRefusal('OFFICER'), undefined);
  assert.equal(leaveRefusal('MEMBER'), undefined);
});

test('members list the president, then officers, then members, each by Korean name and account', () => {
  const member = (name: string, role: ClubRoleName, accountId = name) => ({ name, role, accountId });
  const members = [
    member('하늘', 'MEMBER'),
    member('나래', 'OFFICER'),
    member('가람', 'MEMBER', 'b'),
    member('하람', 'PRESIDENT'),
    member('가람', 'MEMBER', 'a'),
    member('다온', 'OFFICER'),
  ];
  assert.deepEqual(
    members.sort(compareMembers).map((m) => `${m.role} ${m.name} ${m.accountId}`),
    [
      'PRESIDENT 하람 하람',
      'OFFICER 나래 나래',
      'OFFICER 다온 다온',
      'MEMBER 가람 a',
      'MEMBER 가람 b',
      'MEMBER 하늘 하늘',
    ],
  );
});

test('D43: a member reads the member list starting with itself, then the president, officers and members', () => {
  const member = (name: string, role: ClubRoleName) => ({ name, role, accountId: name });
  const members = [member('하늘', 'MEMBER'), member('나래', 'OFFICER'), member('가람', 'MEMBER'), member('하람', 'PRESIDENT')];
  const order = (viewer: string) => memberListFor(members, viewer).map((m) => m.name);
  assert.deepEqual(order('하늘'), ['하늘', '하람', '나래', '가람']);
  assert.deepEqual(order('하람'), ['하람', '나래', '가람', '하늘']);
  assert.deepEqual(order('나래'), ['나래', '하람', '가람', '하늘']);
  // A viewer who is not in the list leaves the order as it is; the input is not changed.
  assert.deepEqual(order('없음'), ['하람', '나래', '가람', '하늘']);
  assert.deepEqual(members.map((m) => m.name), ['하늘', '나래', '가람', '하람']);
});

test('D28: the member filters keep the order; a name part ignores case, outer spaces and composed forms', () => {
  const member = (name: string, role: ClubRoleName) => ({ name, role, accountId: name });
  const members = [member('하람', 'PRESIDENT'), member('나래', 'OFFICER'), member('Kim Sohee', 'MEMBER'), member('가람', 'MEMBER'), member('하늘', 'MEMBER')];
  const names = (filter: Parameters<typeof filterMembers>[1]) => filterMembers(members, filter).map((m) => m.name);
  assert.deepEqual(names({}), ['하람', '나래', 'Kim Sohee', '가람', '하늘']);
  assert.deepEqual(names({ query: ' 람 ' }), ['하람', '가람']);
  assert.deepEqual(names({ query: 'SOHEE' }), ['Kim Sohee']);
  assert.deepEqual(names({ query: '하'.normalize('NFD') }), ['하람', '하늘']);
  assert.deepEqual(names({ query: '   ' }), names({}));
  assert.deepEqual(names({ role: 'MEMBER' }), ['Kim Sohee', '가람', '하늘']);
  assert.deepEqual(names({ role: 'OFFICER', query: '람' }), []);
  assert.deepEqual(names({ role: 'MEMBER', query: '하' }), ['하늘']);
});

test('D28: pages hold ten, counted from 1; a page past the end is empty', () => {
  const items = Array.from({ length: 23 }, (_, i) => i);
  assert.equal(memberPageSize, 10);
  assert.deepEqual(pageOf(items, 1), items.slice(0, 10));
  assert.deepEqual(pageOf(items, 3), [20, 21, 22]);
  assert.deepEqual(pageOf(items, 4), []);
  assert.deepEqual(pageOf([], 1), []);
});

test('slugs are lowercase words joined by single hyphens, at most 60 characters', () => {
  for (const slug of ['rap-in', 'a', 'club2027', `${'a'.repeat(60)}`]) assert.ok(slugField.safeParse(slug).success, slug);
  for (const slug of ['', 'Rap-In', 'rap_in', '-rap', 'rap-', 'rap--in', 'rap in', '랩인', 'a'.repeat(61)]) {
    assert.ok(!slugField.safeParse(slug).success, slug);
  }
});

test('emails are trimmed and lowercased', () => {
  assert.equal(emailField.parse('  Staff@Example.COM '), 'staff@example.com');
  assert.ok(!emailField.safeParse('not-an-email').success);
});

test('R44: only a pending application is decided', () => {
  assert.equal(decisionRefusal('PENDING'), undefined);
  assert.equal(decisionRefusal('APPROVED'), 'APPLICATION_DECIDED');
  assert.equal(decisionRefusal('REJECTED'), 'APPLICATION_DECIDED');
});

test('R54: only a rejected application is filed again', () => {
  assert.equal(reapplyRefusal('REJECTED'), undefined);
  assert.equal(reapplyRefusal('PENDING'), 'APPLICATION_PENDING');
  assert.equal(reapplyRefusal('APPROVED'), 'APPLICATION_NOT_REJECTED');
});

test('D51: the Instagram address is a profile page on instagram.com over https', () => {
  assert.equal(isInstagramProfile('https://instagram.com/rapin_official'), true);
  assert.equal(isInstagramProfile('https://www.instagram.com/rapin.official/'), true);
  // A share code from the app stays.
  assert.equal(isInstagramProfile('https://www.instagram.com/rapin_official?igsh=abc'), true);
  assert.equal(isInstagramProfile('http://instagram.com/rapin_official'), false);
  assert.equal(isInstagramProfile('https://instagram.com/'), false);
  // A post or a reel is not the club's account.
  assert.equal(isInstagramProfile('https://instagram.com/p/C1abc'), false);
  assert.equal(isInstagramProfile('https://instagram.com.evil.example/rapin'), false);
  assert.equal(isInstagramProfile('https://rapin.example.com'), false);
  assert.equal(isInstagramProfile(`https://instagram.com/${'a'.repeat(31)}`), false);
  assert.equal(isInstagramProfile('instagram.com/rapin'), false);
});

test('the admin club list goes by Korean name, then by slug', () => {
  const list = [
    { name: '랩인', slug: 'rap-in-b' },
    { name: '밴드부', slug: 'band' },
    { name: '랩인', slug: 'rap-in-a' },
    { name: '가람', slug: 'garam' },
  ].sort(compareClubs);
  assert.deepEqual(list.map((club) => club.slug), ['garam', 'rap-in-a', 'rap-in-b', 'band']);
});

test('studio and admin routes need a session; public and health routes do not', () => {
  for (const url of ['/studio', '/studio/me', '/admin', '/admin/club-applications', '/admin/clubs']) {
    assert.equal(needsSession(url), true, url);
  }
  for (const url of [undefined, '/public/clubs/:clubSlug/shows/:showSlug', '/readyz', '/administer', '/studios']) {
    assert.equal(needsSession(url), false, String(url));
  }
});

test('R45: an officer sets the bio, handle and consents of a profile linked to no one or to itself, not to another account', () => {
  const all = ['bio', 'profilePublicConsent', 'instagramHandle', 'instagramPublicConsent'] as const;
  // A guest profile is the officers' to fill in.
  assert.equal(ownerFieldsRefusal(null, 'officer', all), undefined);
  // The linked account sets its own fields, also when it is an officer.
  assert.equal(ownerFieldsRefusal('officer', 'officer', all), undefined);
  for (const field of all) assert.equal(ownerFieldsRefusal('member', 'officer', [field]), 'ARTIST_LINKED', field);
  // The name, the slug and the link stay the officers'.
  assert.equal(ownerFieldsRefusal('member', 'officer', []), undefined);
});

test('R45: a field sent as null or false counts as sent; one left out does not', () => {
  assert.deepEqual(ownerFieldsIn({ bio: null, profilePublicConsent: false }), ['bio', 'profilePublicConsent']);
  assert.deepEqual(ownerFieldsIn({ bio: undefined, instagramHandle: null, instagramPublicConsent: true }), ['instagramHandle', 'instagramPublicConsent']);
  assert.deepEqual(ownerFieldsIn({}), []);
});

test('decision 20: an Instagram handle is stored without one @ and spaces, in lowercase; empty is none', () => {
  assert.equal(instagramHandleOf(' @Na.Rae_02 '), 'na.rae_02');
  assert.equal(instagramHandleOf('na.rae'), 'na.rae');
  assert.equal(instagramHandleOf('   '), null);
  assert.equal(instagramHandleOf('@'), null);
  // Only one @ goes, so "@@x" keeps one and then breaks the pattern.
  assert.equal(instagramHandleOf('@@x'), '@x');
  for (const handle of ['na.rae', 'a', '_x_', 'a'.repeat(30), 'rap.in_2027']) assert.ok(instagramHandlePattern.test(handle), handle);
  for (const handle of ['', 'a'.repeat(31), 'na rae', 'na-rae', '나래', '@x', 'Na.Rae', 'https://instagram.com/x']) {
    assert.ok(!instagramHandlePattern.test(handle), handle);
  }
});

test('R59: a new guest is from outside unless it names another school; a new linked profile has neither', () => {
  assert.deepEqual(guestFieldsAfter(null, false, {}), { fields: { guestType: 'EXTERNAL', schoolName: null } });
  assert.deepEqual(guestFieldsAfter(null, false, { guestType: 'OTHER_SCHOOL', schoolName: '연세대학교' }), {
    fields: { guestType: 'OTHER_SCHOOL', schoolName: '연세대학교' },
  });
  assert.deepEqual(guestFieldsAfter(null, true, {}), { fields: { guestType: null, schoolName: null } });
  assert.deepEqual(guestFieldsAfter(null, true, { schoolName: null }), { fields: { guestType: null, schoolName: null } });
  const fields = (result: ReturnType<typeof guestFieldsAfter>) => ('errors' in result ? result.errors.map(({ field }) => field) : []);
  assert.deepEqual(fields(guestFieldsAfter(null, false, { guestType: 'OTHER_SCHOOL' })), ['schoolName']);
  assert.deepEqual(fields(guestFieldsAfter(null, false, { guestType: 'EXTERNAL', schoolName: '연세대학교' })), ['schoolName']);
  assert.deepEqual(fields(guestFieldsAfter(null, false, { schoolName: '연세대학교' })), ['schoolName']);
  assert.deepEqual(fields(guestFieldsAfter(null, true, { guestType: 'EXTERNAL' })), ['guestType']);
  assert.deepEqual(fields(guestFieldsAfter(null, true, { guestType: 'OTHER_SCHOOL', schoolName: '연세대학교' })), ['guestType', 'schoolName']);
});

test('R59: an edit keeps what it does not send, and the link and the type decide the rest', () => {
  const other = { guestType: 'OTHER_SCHOOL' as const, schoolName: '고려대학교' };
  const outside = { guestType: 'EXTERNAL' as const, schoolName: null };
  const none = { guestType: null, schoolName: null };
  assert.deepEqual(guestFieldsAfter(other, false, {}), { fields: other });
  assert.deepEqual(guestFieldsAfter(other, false, { schoolName: '연세대학교' }), { fields: { ...other, schoolName: '연세대학교' } });
  // Changing the type away from OTHER_SCHOOL takes the school name with it.
  assert.deepEqual(guestFieldsAfter(other, false, { guestType: 'EXTERNAL' }), { fields: outside });
  assert.equal('errors' in guestFieldsAfter(outside, false, { guestType: 'OTHER_SCHOOL' }), true);
  assert.equal('errors' in guestFieldsAfter(other, false, { schoolName: null }), true);
  // Linking clears both; losing the link leaves no type, which officers set later.
  assert.deepEqual(guestFieldsAfter(other, true, {}), { fields: none });
  assert.deepEqual(guestFieldsAfter(none, false, {}), { fields: none });
  assert.deepEqual(guestFieldsAfter(none, false, { guestType: 'EXTERNAL' }), { fields: outside });
  assert.equal('errors' in guestFieldsAfter(none, false, { schoolName: '연세대학교' }), true);
});

// The Korean collation, as for members: Hangul names come before Latin ones.
test('artists list by Korean name, then by slug', () => {
  const artists = [
    { name: '하늘', slug: 'b' },
    { name: '가람', slug: 'z' },
    { name: '하늘', slug: 'a' },
    { name: 'DJ 나래', slug: 'dj' },
  ];
  assert.deepEqual(artists.sort(compareArtists).map(({ name, slug }) => `${name} ${slug}`), [
    '가람 z',
    '하늘 a',
    '하늘 b',
    'DJ 나래 dj',
  ]);
});
