// UC-03 against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db). Clubs and members
// are inserted directly; their routes are club.test.ts's. Most tests run inside one run() that ends by
// throwing, so nothing is left behind. Races need committed rows and separate transactions: those
// tests delete what they made.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, test } from 'node:test';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { AuthFacade } from '../../src/auth/auth.facade.js';
import { MembershipRepository } from '../../src/auth/membership.repository.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { ArtistRepository } from '../../src/club/artist.repository.js';
import { requireDatabaseUrl } from '../../src/config.js';
import { violation } from '../../src/database/constraint.js';
import {
  accounts,
  accountSessions,
  artists,
  clubMembers,
  clubs,
  departments,
  showArtists,
  shows,
} from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import { uuidv7 } from '../../src/database/uuid.js';

requireDatabaseUrl();
const app = await createApp(undefined, { logger: false });
await app.init();
await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
const transactions = app.get(TransactionService);
const db = () => transactions.executor();
after(() => app.close());

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}

async function rolledBack(work: () => Promise<void>) {
  await assert.rejects(
    transactions.run(async () => {
      await work();
      throw new Rollback();
    }),
    Rollback,
  );
}

const hex = () => randomBytes(5).toString('hex');
const passwordHash = await slowHash('correct horse battery');

interface Staff {
  accountId: string;
  name: string;
  token: string;
}

// An account with an open session. Sign-up and login are UC-01's tests; here the rows are made directly.
async function staff(name: string): Promise<Staff> {
  const email = `uc03-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row.id, name, token };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

const artistsUrl = (clubId: string) => `/studio/clubs/${clubId}/artists`;
const artistUrl = (clubId: string, artistId: string) => `${artistsUrl(clubId)}/${artistId}`;
const memberUrl = (clubId: string, accountId: string) => `/studio/clubs/${clubId}/members/${accountId}`;

interface Term {
  clubId: string;
  president: Staff;
  officer: Staff;
  member: Staff;
}

// A club with a president, an officer and a member, as approval and UC-02 leave it.
async function term(make: (name: string) => Promise<Staff> = staff): Promise<Term> {
  const [president, officer, member] = [await make('손수민'), await make('가람'), await make('나래')];
  const [club] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc03-${hex()}`, name: '랩인' }).returning({ id: clubs.id });
  await db().insert(clubMembers).values([
    { clubId: club.id, accountId: president.accountId, role: 'PRESIDENT' },
    { clubId: club.id, accountId: officer.accountId, role: 'OFFICER' },
    { clubId: club.id, accountId: member.accountId, role: 'MEMBER' },
  ]);
  return { clubId: club.id, president, officer, member };
}

type Artist = {
  artistId: string;
  slug: string;
  name: string;
  tagline: string | null;
  account: { accountId: string; name: string; school: { campusId: string; department: string; admissionYear: number; name: string } | null } | null;
  guestType: 'OTHER_SCHOOL' | 'EXTERNAL' | null;
  schoolName: string | null;
  photoUrl: string | null;
  bio: string | null;
  profilePublicConsent: boolean;
  instagramHandle: string | null;
  instagramPublicConsent: boolean;
  createdAt: string;
  updatedAt: string;
};

async function create(clubId: string, who: Staff, body: object): Promise<Artist> {
  const response = await call('POST', artistsUrl(clubId), who, body);
  assert.equal(response.statusCode, 201, response.body);
  return response.json() as Artist;
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

async function stored(artistId: string) {
  const [row] = await db()
    .select({ accountId: artists.accountId, bio: artists.bio, profilePublicConsent: artists.profilePublicConsent, name: artists.name })
    .from(artists)
    .where(eq(artists.id, artistId));
  return row;
}

test('UC-03: an officer adds a guest and a member profile; every member reads them by name', async () => {
  await rolledBack(async () => {
    const { clubId, officer, member } = await term();
    const guest = await create(clubId, officer, {
      slug: 'guest-dj',
      name: '  게스트 DJ ',
      tagline: ' 디제이 ',
      bio: '   ',
      profilePublicConsent: true,
      instagramHandle: ' @Guest.DJ ',
    });
    assert.deepEqual(Object.keys(guest).sort(), [
      'account', 'artistId', 'bio', 'createdAt', 'guestType', 'instagramHandle', 'instagramPublicConsent', 'name', 'photoUrl',
      'profilePublicConsent', 'schoolName', 'slug', 'tagline', 'updatedAt',
    ]);
    // A blank bio is stored as none; photos come with uploads (#29). The tagline is trimmed (decision 19),
    // and the Instagram handle loses its @ and capitals (decision 20).
    assert.deepEqual(
      {
        name: guest.name, tagline: guest.tagline, account: guest.account, bio: guest.bio, photoUrl: guest.photoUrl,
        consent: guest.profilePublicConsent, instagram: guest.instagramHandle, instagramConsent: guest.instagramPublicConsent,
      },
      { name: '게스트 DJ', tagline: '디제이', account: null, bio: null, photoUrl: null, consent: true, instagram: 'guest.dj', instagramConsent: false },
    );
    const badHandle = expectProblem(
      await call('POST', artistsUrl(clubId), officer, { slug: `bad-${hex()}`, name: '게스트', instagramHandle: 'guest dj' }),
      400,
      'VALIDATION_FAILED',
    );
    assert.equal((badHandle.errors as { field: string }[])[0]!.field, 'instagramHandle');

    // D12: a member's profile is linked to its account. The bio and consent stay that member's to set.
    const linked = await create(clubId, officer, { slug: 'naerae', name: '엠씨 나래', accountId: member.accountId });
    assert.deepEqual(linked.account, { accountId: member.accountId, name: '나래', school: null });
    assert.deepEqual(
      [linked.tagline, linked.bio, linked.profilePublicConsent, linked.instagramHandle, linked.instagramPublicConsent],
      [null, null, false, null, false],
    );

    // Any member reads the list, by name: ㄱ before ㅇ.
    const list = await call('GET', artistsUrl(clubId), member);
    assert.equal(list.statusCode, 200, list.body);
    assert.deepEqual(
      (list.json() as Artist[]).map((artist) => [artist.slug, artist.account?.accountId ?? null]),
      [['guest-dj', null], ['naerae', member.accountId]],
    );

    // #156, R51: the linked account carries its 학교 소속 for the club's members; the guest has no account.
    const [seeded] = await db().select({ campusId: departments.campusId, name: departments.name }).from(departments).limit(1);
    assert.ok(seeded, 'run the 0021 seed');
    await db()
      .update(accounts)
      .set({ campusId: seeded.campusId, department: seeded.name, admissionYear: 2023, birthDate: '2002-03-04' })
      .where(eq(accounts.id, member.accountId));
    const withSchool = await call('GET', artistsUrl(clubId), member);
    const [guestRow, linkedRow] = withSchool.json() as Artist[];
    assert.equal(guestRow!.account, null);
    assert.deepEqual(Object.keys(linkedRow!.account!.school!).sort(), ['admissionYear', 'campusId', 'campusName', 'department', 'name', 'schoolName']);
    assert.deepEqual(
      [linkedRow!.account!.school!.campusId, linkedRow!.account!.school!.department, linkedRow!.account!.school!.admissionYear],
      [seeded.campusId, seeded.name, 2023],
    );
    assert.ok(!withSchool.body.includes('2002-03-04'), 'no birth date');
  });
});

test('UC-03: members read but do not change artists; outsiders are 403 and an unknown club is 404', async () => {
  await rolledBack(async () => {
    const { clubId, officer, member } = await term();
    const outsider = await staff('다온');
    const artist = await create(clubId, officer, { slug: 'guest', name: '게스트' });
    expectProblem(await call('POST', artistsUrl(clubId), member, { slug: 'mine', name: '나' }), 403, 'FORBIDDEN');
    expectProblem(await call('PATCH', artistUrl(clubId, artist.artistId), member, { name: '바꿈' }), 403, 'FORBIDDEN');
    expectProblem(await call('DELETE', artistUrl(clubId, artist.artistId), member), 403, 'FORBIDDEN');
    expectProblem(await call('GET', artistsUrl(clubId), outsider), 403, 'FORBIDDEN');
    expectProblem(await call('GET', artistsUrl(uuidv7()), officer), 404, 'NOT_FOUND');
    expectProblem(await call('POST', artistsUrl(uuidv7()), officer, { slug: 'x', name: 'x' }), 404, 'NOT_FOUND');
  });
});

test('UC-03: PATCH changes only the fields sent and needs one; another club\'s artist is 404', async () => {
  await rolledBack(async () => {
    const one = await term();
    const two = await term();
    const artist = await create(one.clubId, one.officer, { slug: 'guest', name: '게스트', bio: '소개' });
    const renamed = await call('PATCH', artistUrl(one.clubId, artist.artistId), one.officer, { name: '새 이름' });
    assert.equal(renamed.statusCode, 200, renamed.body);
    assert.deepEqual([(renamed.json() as Artist).name, (renamed.json() as Artist).bio], ['새 이름', '소개']);
    expectProblem(await call('PATCH', artistUrl(one.clubId, artist.artistId), one.officer, {}), 400, 'VALIDATION_FAILED');
    // Decision 19: the tagline is the officers' like the name, also on a profile linked to a member;
    // 30 characters at most, and empty or null clears it.
    const linked = await create(one.clubId, one.officer, { slug: `m-${hex()}`, name: '부원', accountId: one.member.accountId });
    const tagged = await call('PATCH', artistUrl(one.clubId, linked.artistId), one.officer, { tagline: 'ㄱ'.repeat(30) });
    assert.equal(tagged.statusCode, 200, tagged.body);
    assert.equal((tagged.json() as Artist).tagline, 'ㄱ'.repeat(30));
    const tooLong = expectProblem(await call('PATCH', artistUrl(one.clubId, linked.artistId), one.officer, { tagline: 'ㄱ'.repeat(31) }), 400, 'VALIDATION_FAILED');
    assert.deepEqual((tooLong.errors as { field: string }[]).map(({ field }) => field), ['tagline']);
    for (const tagline of ['  ', null]) {
      const cleared = await call('PATCH', artistUrl(one.clubId, linked.artistId), one.officer, { tagline });
      assert.equal((cleared.json() as Artist).tagline, null);
    }
    expectProblem(await call('PATCH', artistUrl(one.clubId, artist.artistId), one.officer, { color: 'red' }), 400, 'VALIDATION_FAILED');
    // The artist exists, but in another club than the path names.
    expectProblem(await call('PATCH', artistUrl(two.clubId, artist.artistId), two.officer, { name: 'x' }), 404, 'NOT_FOUND');
    expectProblem(await call('DELETE', artistUrl(two.clubId, artist.artistId), two.officer), 404, 'NOT_FOUND');
    expectProblem(await call('PATCH', artistUrl(one.clubId, uuidv7()), one.officer, { name: 'x' }), 404, 'NOT_FOUND');
  });
});

test('R6: an artist slug is unique within its club only', async () => {
  await rolledBack(async () => {
    const one = await term();
    const two = await term();
    const first = await create(one.clubId, one.officer, { slug: 'guest', name: '게스트' });
    assert.equal(expectProblem(await call('POST', artistsUrl(one.clubId), one.officer, { slug: 'guest', name: '또' }), 409, 'ALREADY_EXISTS').field, 'slug');
    await create(two.clubId, two.officer, { slug: 'guest', name: '다른 동아리의 게스트' });
    const second = await create(one.clubId, one.officer, { slug: 'other', name: '다른 게스트' });
    assert.equal(
      expectProblem(await call('PATCH', artistUrl(one.clubId, second.artistId), one.officer, { slug: 'guest' }), 409, 'ALREADY_EXISTS').field,
      'slug',
    );
    // The refused writes were undone in their savepoints; the request's transaction went on.
    assert.equal((await stored(first.artistId)).name, '게스트');
  });
});

test('R41: only a member of the club is linked, and to one profile of that club', async () => {
  await rolledBack(async () => {
    const { clubId, officer, member } = await term();
    const other = await term();
    const outsider = await staff('다온');
    for (const accountId of [outsider.accountId, other.member.accountId, uuidv7()]) {
      expectProblem(await call('POST', artistsUrl(clubId), officer, { slug: `x-${hex()}`, name: 'x', accountId }), 422, 'NOT_CLUB_MEMBER');
    }
    await create(clubId, officer, { slug: 'naerae', name: '나래', accountId: member.accountId });
    const conflict = await call('POST', artistsUrl(clubId), officer, { slug: 'naerae-2', name: '나래 2', accountId: member.accountId });
    assert.equal(expectProblem(conflict, 409, 'ALREADY_EXISTS').field, 'accountId');
    const guest = await create(clubId, officer, { slug: 'guest', name: '게스트' });
    const relink = await call('PATCH', artistUrl(clubId, guest.artistId), officer, { accountId: member.accountId });
    assert.equal(expectProblem(relink, 409, 'ALREADY_EXISTS').field, 'accountId');
    expectProblem(await call('PATCH', artistUrl(clubId, guest.artistId), officer, { accountId: outsider.accountId }), 422, 'NOT_CLUB_MEMBER');
    // The same member may have a profile in another club.
    await create(other.clubId, other.officer, { slug: 'naerae', name: '나래', accountId: other.member.accountId });
  });
});

test('R45: officers keep the name, slug and link of a linked profile; its bio and consent are the member\'s', async () => {
  await rolledBack(async () => {
    const { clubId, president, officer, member } = await term();
    // Linking another account and setting its bio or consent at once is refused, false and null included.
    for (const fields of [{ bio: '소개' }, { profilePublicConsent: false }, { instagramHandle: 'na.rae' }, { instagramPublicConsent: true }]) {
      const response = await call('POST', artistsUrl(clubId), officer, { slug: `m-${hex()}`, name: '나래', accountId: member.accountId, ...fields });
      expectProblem(response, 403, 'ARTIST_LINKED');
    }
    const linked = await create(clubId, officer, { slug: 'naerae', name: '나래', accountId: member.accountId });
    const url = artistUrl(clubId, linked.artistId);
    for (const fields of [{ bio: '임원진이 쓴 소개' }, { bio: null }, { profilePublicConsent: true }, { instagramHandle: null }, { instagramPublicConsent: false }]) {
      expectProblem(await call('PATCH', url, officer, fields), 403, 'ARTIST_LINKED');
    }
    const renamed = await call('PATCH', url, president, { name: '엠씨 나래', slug: 'mc-naerae' });
    assert.equal(renamed.statusCode, 200, renamed.body);

    // A guest profile that the request links takes no bio either: the state after the request counts.
    const guest = await create(clubId, officer, { slug: 'guest', name: '게스트', bio: '게스트 소개' });
    expectProblem(await call('PATCH', artistUrl(clubId, guest.artistId), officer, { accountId: president.accountId, bio: 'x' }), 403, 'ARTIST_LINKED');

    // Taking the link off gives the profile back to the officers, in the same request too.
    const unlinked = await call('PATCH', url, officer, { accountId: null, bio: '이제 게스트', profilePublicConsent: true });
    assert.equal(unlinked.statusCode, 200, unlinked.body);
    assert.deepEqual(
      [(unlinked.json() as Artist).account, (unlinked.json() as Artist).bio, (unlinked.json() as Artist).profilePublicConsent],
      [null, '이제 게스트', true],
    );

    // An officer's own profile is its own to fill in; the president may not touch it.
    const own = await create(clubId, officer, { slug: 'garam', name: '가람', accountId: officer.accountId, bio: '가람 소개', profilePublicConsent: true });
    assert.deepEqual([own.account?.accountId, own.bio], [officer.accountId, '가람 소개']);
    expectProblem(await call('PATCH', artistUrl(clubId, own.artistId), president, { bio: '대표가 쓴 소개' }), 403, 'ARTIST_LINKED');
    const edited = await call('PATCH', artistUrl(clubId, own.artistId), officer, { bio: '고친 소개' });
    assert.equal(edited.statusCode, 200, edited.body);
    assert.equal((await stored(own.artistId)).bio, '고친 소개');
  });
});

type MyArtist = Artist & { club: { clubId: string; slug: string; name: string } };
const myArtistsUrl = '/studio/me/artists';
const myArtistUrl = (artistId: string) => `${myArtistsUrl}/${artistId}`;

test('UC-31: a member lists its own profiles club by club and sets their bio, handle and consents (R45)', async () => {
  await rolledBack(async () => {
    const { clubId, president, officer, member } = await term();
    // Nothing linked yet: an empty list, not 404.
    const none = await call('GET', myArtistsUrl, member);
    assert.equal(none.statusCode, 200, none.body);
    assert.deepEqual(none.json(), []);

    // The member is in a second club too, whose name sorts first.
    const [other] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: `uc31-${hex()}`, name: '가온' }).returning({ id: clubs.id, slug: clubs.slug });
    await db().insert(clubMembers).values([
      { clubId: other.id, accountId: officer.accountId, role: 'PRESIDENT' },
      { clubId: other.id, accountId: member.accountId, role: 'MEMBER' },
    ]);
    const here = await create(clubId, officer, { slug: 'naerae', name: '나래', tagline: '보컬', accountId: member.accountId });
    const there = await create(other.id, officer, { slug: 'nare', name: '나래', accountId: member.accountId });
    await create(clubId, officer, { slug: 'guest', name: '게스트', bio: '게스트 소개' });

    const listed = await call('GET', myArtistsUrl, member);
    assert.equal(listed.statusCode, 200, listed.body);
    const mine = listed.json() as MyArtist[];
    assert.deepEqual(
      mine.map(({ artistId, club, tagline }) => [artistId, club.name, tagline]),
      [[there.artistId, '가온', null], [here.artistId, '랩인', '보컬']],
    );
    assert.deepEqual(mine[0]!.club, { clubId: other.id, slug: other.slug, name: '가온' });
    assert.deepEqual(
      Object.keys(mine[1]!).sort(),
      [...Object.keys(here), 'club'].sort(),
      'a StudioArtist with its club',
    );
    assert.deepEqual([mine[1]!.account?.accountId, mine[1]!.profilePublicConsent, mine[1]!.instagramPublicConsent], [member.accountId, false, false]);
    // The officer has no profile of its own, and the president sees only its own (none).
    assert.deepEqual((await call('GET', myArtistsUrl, president)).json(), []);

    // The member fills in its own profile; the handle is kept without @ and in lower case.
    const set = await call('PATCH', myArtistUrl(here.artistId), member, {
      bio: '나래 소개', profilePublicConsent: true, instagramHandle: ' @Na.Rae ', instagramPublicConsent: true,
    });
    assert.equal(set.statusCode, 200, set.body);
    const saved = set.json() as MyArtist;
    assert.deepEqual(
      [saved.bio, saved.profilePublicConsent, saved.instagramHandle, saved.instagramPublicConsent, saved.club.name, saved.name, saved.slug],
      ['나래 소개', true, 'na.rae', true, '랩인', '나래', 'naerae'],
    );
    assert.ok(Date.parse(saved.updatedAt) >= Date.parse(here.updatedAt));

    // Only the fields sent change; null clears the bio and the handle.
    const off = await call('PATCH', myArtistUrl(here.artistId), member, { instagramPublicConsent: false });
    assert.deepEqual(
      [(off.json() as MyArtist).bio, (off.json() as MyArtist).profilePublicConsent, (off.json() as MyArtist).instagramHandle, (off.json() as MyArtist).instagramPublicConsent],
      ['나래 소개', true, 'na.rae', false],
    );
    const cleared = await call('PATCH', myArtistUrl(here.artistId), member, { bio: null, instagramHandle: null });
    assert.deepEqual([(cleared.json() as MyArtist).bio, (cleared.json() as MyArtist).instagramHandle], [null, null]);
    assert.deepEqual(await stored(here.artistId), { accountId: member.accountId, bio: null, profilePublicConsent: true, name: '나래' });
    // The other club's profile is its own row and stays as it was.
    assert.deepEqual(await stored(there.artistId), { accountId: member.accountId, bio: null, profilePublicConsent: false, name: '나래' });

    // The officers' fields are not the member's to change here, and the body needs one field.
    for (const body of [{ name: '엠씨 나래' }, { slug: 'mc' }, { tagline: '랩' }, { accountId: null }, { guestType: 'EXTERNAL' }, {}]) {
      expectProblem(await call('PATCH', myArtistUrl(here.artistId), member, body), 400, 'VALIDATION_FAILED');
    }
    const badHandle = expectProblem(await call('PATCH', myArtistUrl(here.artistId), member, { instagramHandle: 'na rae' }), 400, 'VALIDATION_FAILED');
    assert.deepEqual(fieldsOf(badHandle), ['instagramHandle']);
    expectProblem(await call('PATCH', myArtistUrl(here.artistId), member, { instagramHandle: 'a'.repeat(31) }), 400, 'VALIDATION_FAILED');
    expectProblem(await call('PATCH', myArtistUrl(here.artistId), member, { profilePublicConsent: 'yes' }), 400, 'VALIDATION_FAILED');

    // No one else reaches the profile by this route, officers included; a guest profile has no owner.
    const guests = (await call('GET', artistsUrl(clubId), officer)).json() as Artist[];
    const guest = guests.find(({ slug }) => slug === 'guest')!;
    for (const [who, id] of [[officer, here.artistId], [president, here.artistId], [member, guest.artistId], [member, uuidv7()]] as const) {
      expectProblem(await call('PATCH', myArtistUrl(id), who, { bio: '남이 쓴 소개' }), 404, 'NOT_FOUND');
    }
    assert.equal((await stored(here.artistId)).bio, null);
    const anonymous = await app.inject({ method: 'GET', url: myArtistsUrl });
    assert.equal(anonymous.statusCode, 401, anonymous.body);
    const anonymousEdit = await app.inject({ method: 'PATCH', url: myArtistUrl(here.artistId), payload: { bio: 'x' } });
    assert.equal(anonymousEdit.statusCode, 401, anonymousEdit.body);

    // Once the link is off, the profile leaves the member's list and the route is 404.
    const unlinked = await call('PATCH', artistUrl(clubId, here.artistId), officer, { accountId: null });
    assert.equal(unlinked.statusCode, 200, unlinked.body);
    assert.deepEqual(((await call('GET', myArtistsUrl, member)).json() as MyArtist[]).map(({ artistId }) => artistId), [there.artistId]);
    expectProblem(await call('PATCH', myArtistUrl(here.artistId), member, { bio: 'x' }), 404, 'NOT_FOUND');
  });
});

test('R41: expelling a member takes the link off and keeps the profile', async () => {
  await rolledBack(async () => {
    const { clubId, officer, member } = await term();
    const linked = await create(clubId, officer, { slug: 'naerae', name: '나래', accountId: member.accountId });
    const expelled = await call('DELETE', memberUrl(clubId, member.accountId), officer);
    assert.equal(expelled.statusCode, 204, expelled.body);
    assert.deepEqual(await stored(linked.artistId), { accountId: null, bio: null, profilePublicConsent: false, name: '나래' });
    const list = await call('GET', artistsUrl(clubId), officer);
    // R59: the foreign key cannot fill in a guest type, and a former member is neither kind, so the
    // profile stays without one until an officer sets it.
    assert.deepEqual(
      (list.json() as Artist[]).map((artist) => [artist.slug, artist.account, artist.guestType, artist.schoolName]),
      [['naerae', null, null, null]],
    );
    const typed = await call('PATCH', artistUrl(clubId, linked.artistId), officer, { guestType: 'OTHER_SCHOOL', schoolName: '연세대학교' });
    assert.equal(typed.statusCode, 200, typed.body);
    assert.deepEqual([(typed.json() as Artist).guestType, (typed.json() as Artist).schoolName], ['OTHER_SCHOOL', '연세대학교']);
  });
});

const fieldsOf = (problem: Record<string, unknown>) => (problem.errors as { field: string }[]).map(({ field }) => field);

test('R59: a guest from another school names the school, one from outside has none; a member\'s profile has neither', async () => {
  await rolledBack(async () => {
    const { clubId, officer, member } = await term();
    const other = await create(clubId, officer, { slug: 'yonsei', name: '연세 밴드', guestType: 'OTHER_SCHOOL', schoolName: '  연세대학교 ' });
    assert.deepEqual([other.account, other.guestType, other.schoolName], [null, 'OTHER_SCHOOL', '연세대학교']);
    const outside = await create(clubId, officer, { slug: 'outside', name: '디제이', guestType: 'EXTERNAL' });
    assert.deepEqual([outside.guestType, outside.schoolName], ['EXTERNAL', null]);
    // A guest sent without a type is from outside, as the studio showed guests before R59.
    const plain = await create(clubId, officer, { slug: 'plain', name: '게스트' });
    assert.deepEqual([plain.guestType, plain.schoolName], ['EXTERNAL', null]);
    const linked = await create(clubId, officer, { slug: 'naerae', name: '나래', accountId: member.accountId });
    assert.deepEqual([linked.guestType, linked.schoolName], [null, null]);

    const refused: [object, string[]][] = [
      [{ guestType: 'OTHER_SCHOOL' }, ['schoolName']],
      [{ guestType: 'EXTERNAL', schoolName: '고려대학교' }, ['schoolName']],
      [{ schoolName: '고려대학교' }, ['schoolName']],
      [{ accountId: officer.accountId, guestType: 'EXTERNAL' }, ['guestType']],
      [{ accountId: officer.accountId, guestType: 'OTHER_SCHOOL', schoolName: '고려대학교' }, ['guestType', 'schoolName']],
      [{ accountId: officer.accountId, schoolName: '고려대학교' }, ['schoolName']],
      [{ guestType: 'STUDENT' }, ['guestType']],
      [{ guestType: 'OTHER_SCHOOL', schoolName: '  ' }, ['schoolName']],
      [{ guestType: 'OTHER_SCHOOL', schoolName: 'ㄱ'.repeat(51) }, ['schoolName']],
    ];
    for (const [fields, names] of refused) {
      const problem = expectProblem(await call('POST', artistsUrl(clubId), officer, { slug: `x-${hex()}`, name: 'x', ...fields }), 400, 'VALIDATION_FAILED');
      assert.deepEqual(fieldsOf(problem), names, JSON.stringify(fields));
    }
    const count = await db().select({ id: artists.id }).from(artists).where(eq(artists.clubId, clubId));
    assert.equal(count.length, 4);
  });
});

test('R59: an edit is judged by the profile it leaves; linking clears the type and a change to outside clears the school', async () => {
  await rolledBack(async () => {
    const { clubId, officer, member } = await term();
    const guest = await create(clubId, officer, { slug: 'korea', name: '고려 밴드', guestType: 'OTHER_SCHOOL', schoolName: '고려대학교' });
    const url = artistUrl(clubId, guest.artistId);
    const patch = async (body: object) => {
      const response = await call('PATCH', url, officer, body);
      assert.equal(response.statusCode, 200, response.body);
      const artist = response.json() as Artist;
      return [artist.account?.accountId ?? null, artist.guestType, artist.schoolName];
    };
    const refuse = async (body: object, names: string[]) => {
      assert.deepEqual(fieldsOf(expectProblem(await call('PATCH', url, officer, body), 400, 'VALIDATION_FAILED')), names, JSON.stringify(body));
    };
    assert.deepEqual(await patch({ schoolName: '연세대학교' }), [null, 'OTHER_SCHOOL', '연세대학교']);
    await refuse({ schoolName: null }, ['schoolName']);
    assert.deepEqual(await patch({ name: '밴드' }), [null, 'OTHER_SCHOOL', '연세대학교']);
    assert.deepEqual(await patch({ guestType: 'EXTERNAL' }), [null, 'EXTERNAL', null]);
    await refuse({ guestType: 'OTHER_SCHOOL' }, ['schoolName']);
    await refuse({ schoolName: '서강대학교' }, ['schoolName']);
    assert.deepEqual(await patch({ guestType: 'OTHER_SCHOOL', schoolName: '서강대학교' }), [null, 'OTHER_SCHOOL', '서강대학교']);
    await refuse({ accountId: member.accountId, guestType: 'OTHER_SCHOOL' }, ['guestType']);

    // Linking a member clears both; a linked profile takes neither, and taking the link off leaves no type.
    assert.deepEqual(await patch({ accountId: member.accountId }), [member.accountId, null, null]);
    await refuse({ guestType: 'EXTERNAL' }, ['guestType']);
    await refuse({ schoolName: '서강대학교' }, ['schoolName']);
    assert.deepEqual(await patch({ schoolName: null }), [member.accountId, null, null]);
    assert.deepEqual(await patch({ accountId: null }), [null, null, null]);
    assert.deepEqual(await patch({ guestType: 'EXTERNAL' }), [null, 'EXTERNAL', null]);
    assert.deepEqual(await patch({ accountId: member.accountId, schoolName: null }), [member.accountId, null, null]);
    // Taking the link off and naming the kind at once.
    assert.deepEqual(await patch({ accountId: null, guestType: 'OTHER_SCHOOL', schoolName: '연세대학교' }), [null, 'OTHER_SCHOOL', '연세대학교']);
  });
});

test('R59: the CHECK constraints keep a linked profile without a type and the school name with OTHER_SCHOOL only', async () => {
  await rolledBack(async () => {
    const { clubId, member } = await term();
    const insert = (values: Partial<typeof artists.$inferInsert>) =>
      transactions.savepoint(() => db().insert(artists).values({ clubId, slug: `c-${hex()}`, name: 'x', ...values }));
    const broken: [Partial<typeof artists.$inferInsert>, string][] = [
      [{ accountId: member.accountId, guestType: 'EXTERNAL' }, 'artists_guest_type_check'],
      [{ accountId: member.accountId, schoolName: '연세대학교' }, 'artists_guest_type_check'],
      [{ guestType: 'OTHER_SCHOOL' }, 'artists_school_name_check'],
      [{ guestType: 'EXTERNAL', schoolName: '연세대학교' }, 'artists_school_name_check'],
      [{ schoolName: '연세대학교' }, 'artists_school_name_check'],
    ];
    for (const [values, constraint] of broken) {
      await assert.rejects(insert(values), (error) => {
        assert.deepEqual(violation(error), { code: '23514', constraint }, JSON.stringify(values));
        return true;
      });
    }
    // A profile without an account and without a type is allowed: it is where an expel leaves one.
    for (const values of [{}, { guestType: 'EXTERNAL' as const }, { guestType: 'OTHER_SCHOOL' as const, schoolName: '연세대학교' }, { accountId: member.accountId }]) {
      await insert(values);
    }
  });
});

test('R7: an artist in a lineup stays; one in none is deleted', async () => {
  await rolledBack(async () => {
    const { clubId, officer } = await term();
    const performer = await create(clubId, officer, { slug: 'performer', name: '출연자' });
    const unused = await create(clubId, officer, { slug: 'unused', name: '아직 라인업 없음' });
    const [show] = await db().insert(shows).values({ clubId, slug: `show-${hex()}`, name: '정기 공연', ticketingMode: 'NONE' }).returning({ id: shows.id });
    await db().insert(showArtists).values({ showId: show.id, clubId, artistId: performer.artistId });

    expectProblem(await call('DELETE', artistUrl(clubId, performer.artistId), officer), 409, 'ARTIST_IN_USE');
    assert.ok(await stored(performer.artistId));
    const deleted = await call('DELETE', artistUrl(clubId, unused.artistId), officer);
    assert.equal(deleted.statusCode, 204, deleted.body);
    assert.equal(await stored(unused.artistId), undefined);
    expectProblem(await call('DELETE', artistUrl(clubId, unused.artistId), officer), 404, 'NOT_FOUND');
  });
});

// The races below commit, so they make their own rows and delete them afterwards.
const made = { accounts: [] as string[], clubs: [] as string[] };

async function committedTerm(): Promise<Term> {
  const created = await term(async (name) => {
    const who = await staff(name);
    made.accounts.push(who.accountId);
    return who;
  });
  made.clubs.push(created.clubId);
  return created;
}

// Registered with t.after in each race test, so it runs before the app closes.
async function removeCommitted() {
  const clubIds = made.clubs.splice(0);
  if (clubIds.length > 0) {
    await db().delete(artists).where(inArray(artists.clubId, clubIds));
    await db().delete(clubMembers).where(inArray(clubMembers.clubId, clubIds));
    await db().delete(clubs).where(inArray(clubs.id, clubIds));
  }
  const accountIds = made.accounts.splice(0);
  if (accountIds.length > 0) {
    await db().delete(accountSessions).where(inArray(accountSessions.accountId, accountIds));
    await db().delete(accounts).where(inArray(accounts.id, accountIds));
  }
}

const statuses = (responses: { statusCode: number }[]) =>
  responses.map((response) => response.statusCode).sort((a, b) => a - b);

// Waits until at least one backend of this database is blocked on a lock.
async function someoneWaitsOnLock() {
  for (let i = 0; i < 100; i++) {
    const result = await db().execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`);
    if (result.rows[0].waiting >= 1) return;
    await sleep(50);
  }
  assert.fail('no request waited on a lock');
}

// Runs work in its own transaction and keeps it open, with its locks, until the returned commit()
// is called. A test sends requests while it holds them.
async function hold(work: () => Promise<void>) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let holding!: () => void;
  const held = new Promise<void>((resolve) => (holding = resolve));
  const done = transactions.run(async () => {
    await work();
    holding();
    await released;
  });
  await held;
  return async () => {
    release();
    await done;
  };
}

test('R6, R41: two officers saving one slug or linking one member at once leave one row', async (t) => {
  t.after(removeCommitted);
  for (let round = 0; round < 6; round++) {
    const { clubId, president, officer, member } = await committedTerm();
    const slugs = await Promise.all([
      call('POST', artistsUrl(clubId), officer, { slug: 'same', name: '하나' }),
      call('POST', artistsUrl(clubId), president, { slug: 'same', name: '둘' }),
    ]);
    assert.deepEqual(statuses(slugs), [201, 409], `round ${round}: ${slugs.map((r) => r.body).join(' ')}`);
    const links = await Promise.all([
      call('POST', artistsUrl(clubId), officer, { slug: 'naerae-a', name: '나래', accountId: member.accountId }),
      call('POST', artistsUrl(clubId), president, { slug: 'naerae-b', name: '나래', accountId: member.accountId }),
    ]);
    assert.deepEqual(statuses(links), [201, 409], `round ${round}: ${links.map((r) => r.body).join(' ')}`);
    const linked = await db().select({ id: artists.id }).from(artists).where(eq(artists.accountId, member.accountId));
    assert.equal(linked.length, 1);
  }
});

test('scenario "부원을 방출하는 사이 그 부원을 아티스트에 연결한다": a link behind the expel is refused', async (t) => {
  t.after(removeCommitted);
  const { clubId, officer, member } = await committedTerm();
  const guest = await create(clubId, officer, { slug: 'guest', name: '게스트' });
  // The expel, taken the way ClubMembershipService takes it, has deleted the member and not committed.
  const memberships = app.get(MembershipRepository);
  const commit = await hold(async () => {
    await memberships.lockClubMembers(clubId);
    await memberships.lockMember(clubId, member.accountId, 'update');
    await memberships.deleteMember(clubId, member.accountId);
  });
  const link = call('PATCH', artistUrl(clubId, guest.artistId), officer, { accountId: member.accountId });
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await link, 422, 'NOT_CLUB_MEMBER');
  assert.equal((await stored(guest.artistId)).accountId, null);
});

test('scenario "아티스트에 연결하는 사이 그 부원을 방출한다": the expel waits and then takes the new link off', async (t) => {
  t.after(removeCommitted);
  const { clubId, officer, member } = await committedTerm();
  const guest = await create(clubId, officer, { slug: 'guest', name: '게스트' });
  // The link, taken the way ArtistService takes it, has not committed.
  const repository = app.get(ArtistRepository);
  const auth = app.get(AuthFacade);
  const commit = await hold(async () => {
    await repository.lockForEdit(clubId, guest.artistId);
    await auth.lockMemberToLink(clubId, member.accountId);
    await repository.update(clubId, guest.artistId, { accountId: member.accountId, guestType: null, schoolName: null });
  });
  const expel = call('DELETE', memberUrl(clubId, member.accountId), officer);
  await someoneWaitsOnLock();
  await commit();
  assert.equal((await expel).statusCode, 204);
  // The profile stays without its link (R41).
  assert.deepEqual(await stored(guest.artistId), { accountId: null, bio: null, profilePublicConsent: false, name: '게스트' });
});

test('R45: an officer\'s bio waiting behind another officer\'s link sees the link and is refused', async (t) => {
  t.after(removeCommitted);
  const { clubId, president, officer, member } = await committedTerm();
  const guest = await create(clubId, officer, { slug: 'guest', name: '게스트', bio: '처음 소개' });
  const repository = app.get(ArtistRepository);
  const auth = app.get(AuthFacade);
  const commit = await hold(async () => {
    await repository.lockForEdit(clubId, guest.artistId);
    await auth.lockMemberToLink(clubId, member.accountId);
    await repository.update(clubId, guest.artistId, { accountId: member.accountId, guestType: null, schoolName: null });
  });
  const edit = call('PATCH', artistUrl(clubId, guest.artistId), president, { bio: '대표가 쓴 소개' });
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await edit, 403, 'ARTIST_LINKED');
  assert.deepEqual(await stored(guest.artistId), { accountId: member.accountId, bio: '처음 소개', profilePublicConsent: false, name: '게스트' });
});

test('R45: the member\'s own edit waiting behind an officer taking the link off finds no profile', async (t) => {
  t.after(removeCommitted);
  const { clubId, officer, member } = await committedTerm();
  const linked = await create(clubId, officer, { slug: 'naerae', name: '나래', accountId: member.accountId });
  const repository = app.get(ArtistRepository);
  const commit = await hold(async () => {
    await repository.lockForEdit(clubId, linked.artistId);
    await repository.update(clubId, linked.artistId, { accountId: null });
  });
  const edit = call('PATCH', myArtistUrl(linked.artistId), member, { bio: '나래 소개', profilePublicConsent: true });
  await someoneWaitsOnLock();
  await commit();
  expectProblem(await edit, 404, 'NOT_FOUND');
  assert.deepEqual(await stored(linked.artistId), { accountId: null, bio: null, profilePublicConsent: false, name: '나래' });
});

test('R59: an officer\'s guest type waiting behind another officer\'s link sees the link and is refused', async (t) => {
  t.after(removeCommitted);
  const { clubId, president, officer, member } = await committedTerm();
  const guest = await create(clubId, officer, { slug: 'guest', name: '게스트' });
  const repository = app.get(ArtistRepository);
  const auth = app.get(AuthFacade);
  const commit = await hold(async () => {
    await repository.lockForEdit(clubId, guest.artistId);
    await auth.lockMemberToLink(clubId, member.accountId);
    await repository.update(clubId, guest.artistId, { accountId: member.accountId, guestType: null, schoolName: null });
  });
  const edit = call('PATCH', artistUrl(clubId, guest.artistId), president, { guestType: 'OTHER_SCHOOL', schoolName: '연세대학교' });
  await someoneWaitsOnLock();
  await commit();
  const problem = expectProblem(await edit, 400, 'VALIDATION_FAILED');
  assert.deepEqual((problem.errors as { field: string }[]).map(({ field }) => field), ['guestType', 'schoolName']);
  const [row] = await db()
    .select({ accountId: artists.accountId, guestType: artists.guestType, schoolName: artists.schoolName })
    .from(artists)
    .where(eq(artists.id, guest.artistId));
  assert.deepEqual(row, { accountId: member.accountId, guestType: null, schoolName: null });
});
