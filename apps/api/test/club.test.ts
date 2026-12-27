// UC-02 without a database: the last-admin and last-lead rules, member order and value formats.
// test/db/club.test.ts covers the routes against PostgreSQL, races included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareMembers, leavesNoAdmin, showsLedOnlyBy, type ClubRoleName } from '../src/auth/domain/club-roles.js';
import { emailField, slugField } from '../src/common/validation.js';

test('R2: only taking ADMIN from the one remaining admin leaves the club without one', () => {
  assert.equal(leavesNoAdmin(['a'], 'a'), true);
  assert.equal(leavesNoAdmin(['a', 'b'], 'a'), false);
  // A member who is not an admin can always be changed.
  assert.equal(leavesNoAdmin(['a'], 'b'), false);
  assert.equal(leavesNoAdmin([], 'a'), false);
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

test('members list admins first, then by Korean name and email', () => {
  const member = (name: string, role: ClubRoleName, email = `${name}@example.com`) => ({ name, role, email });
  const members = [
    member('하늘', 'MEMBER'),
    member('나래', 'ADMIN'),
    member('가람', 'MEMBER', 'b@example.com'),
    member('가람', 'MEMBER', 'a@example.com'),
    member('다온', 'ADMIN'),
  ];
  assert.deepEqual(
    members.sort(compareMembers).map((m) => `${m.role} ${m.name} ${m.email}`),
    [
      'ADMIN 나래 나래@example.com',
      'ADMIN 다온 다온@example.com',
      'MEMBER 가람 a@example.com',
      'MEMBER 가람 b@example.com',
      'MEMBER 하늘 하늘@example.com',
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
