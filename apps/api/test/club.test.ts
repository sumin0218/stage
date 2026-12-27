// UC-02 without a database: who may change members, the president, officer and last-lead rules,
// member order and value formats.
// test/db/club.test.ts covers the routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareMembers,
  expelRefusal,
  handOverRefusal,
  isOfficer,
  mayAct,
  setRoleRefusal,
  showsLedOnlyBy,
  type ClubRoleName,
} from '../src/auth/domain/club-roles.js';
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

test('R3: the shows the account leads alone, in identifier order', () => {
  const leads = [
    { showId: 's3', accountId: 'me' },
    { showId: 's1', accountId: 'me' },
    { showId: 's2', accountId: 'me' },
    { showId: 's2', accountId: 'other' },
  ];
  assert.deepEqual(showsLedOnlyBy('me', leads), ['s1', 's3']);
  assert.deepEqual(showsLedOnlyBy('me', leads.filter((lead) => lead.showId === 's2')), []);
  assert.deepEqual(showsLedOnlyBy('me', []), []);
  // A show this account does not lead is never its last-lead show.
  assert.deepEqual(showsLedOnlyBy('me', [{ showId: 's4', accountId: 'other' }]), []);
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
