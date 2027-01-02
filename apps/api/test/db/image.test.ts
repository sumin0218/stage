// Image uploads against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db), with an
// in-memory store in place of S3 (docs/adr/0009-image-upload.md). An upload commits before and after
// it reaches the store (R46), so these tests cannot run inside one rolled-back transaction: each one
// makes its own rows and deletes them afterwards.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { Global, Module } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { createApp } from '../../src/app.js';
import { appModules } from '../../src/app.module.js';
import { SmsModule } from '../../src/notification/sms.module.js';
import { newSessionToken, slowHash, tokenHash } from '../../src/auth/secrets.js';
import { AppError } from '../../src/common/app-error.js';
import { requireDatabaseUrl } from '../../src/config.js';
import {
  accounts,
  accountSessions,
  artists,
  clubMembers,
  clubs,
  inventories,
  showArtists,
  showParticipants,
  showPhotos,
  shows,
  ticketAllocations,
} from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';
import { uuidv7 } from '../../src/database/uuid.js';
import { prepareImage, type PreparedImage } from '../../src/storage/image.js';
import { ImageStorage } from '../../src/storage/image-storage.js';
import { ImageUploads } from '../../src/storage/image-uploads.js';

class MemoryImageStorage extends ImageStorage {
  readonly objects = new Map<string, PreparedImage>();
  failPuts = false;

  async put(key: string, image: PreparedImage): Promise<void> {
    if (this.failPuts) throw new AppError('SERVICE_UNAVAILABLE');
    this.objects.set(key, image);
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  protected async sign(key: string): Promise<string | null> {
    return `https://images.test/${key}`;
  }

  under(prefix: string): string[] {
    return [...this.objects.keys()].filter((key) => key.startsWith(prefix));
  }
}

const storage = new MemoryImageStorage();

@Global()
@Module({
  providers: [{ provide: ImageStorage, useValue: storage }, ImageUploads],
  exports: [ImageStorage, ImageUploads],
})
class MemoryStorageModule {}

@Module({ imports: [...appModules, MemoryStorageModule, SmsModule] })
class TestModule {}

requireDatabaseUrl();
const app = await createApp(TestModule, { logger: false });
await app.init();
await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
const transactions = app.get(TransactionService);
const db = () => transactions.executor();
after(() => app.close());

const hex = () => randomBytes(5).toString('hex');
const password = 'correct horse battery';
const passwordHash = await slowHash(password);
const made = { accounts: [] as string[], clubs: [] as string[] };

// Registered with t.after in each test, so it runs before the app closes.
async function removeMade() {
  const clubIds = made.clubs.splice(0);
  if (clubIds.length > 0) {
    const showIds = (await db().select({ id: shows.id }).from(shows).where(inArray(shows.clubId, clubIds))).map((row) => row.id);
    if (showIds.length > 0) {
      await db().delete(ticketAllocations).where(inArray(ticketAllocations.showId, showIds));
      await db().delete(inventories).where(inArray(inventories.showId, showIds));
      await db().delete(showPhotos).where(inArray(showPhotos.showId, showIds));
    }
    await db().delete(showArtists).where(inArray(showArtists.clubId, clubIds));
    await db().delete(showParticipants).where(inArray(showParticipants.clubId, clubIds));
    await db().delete(shows).where(inArray(shows.clubId, clubIds));
    await db().delete(artists).where(inArray(artists.clubId, clubIds));
    await db().delete(clubMembers).where(inArray(clubMembers.clubId, clubIds));
    await db().delete(clubs).where(inArray(clubs.id, clubIds));
  }
  const accountIds = made.accounts.splice(0);
  if (accountIds.length > 0) {
    await db().delete(accountSessions).where(inArray(accountSessions.accountId, accountIds));
    await db().delete(accounts).where(inArray(accounts.id, accountIds));
  }
  storage.failPuts = false;
}

interface Staff {
  accountId: string;
  email: string;
  name: string;
  token: string;
}

// An account with an open session; sign-up and login are UC-01's tests.
async function staff(name: string): Promise<Staff> {
  const email = `img-${hex()}@example.com`;
  const [row] = await db().insert(accounts).values({ email, name, passwordHash }).returning({ id: accounts.id });
  made.accounts.push(row!.id);
  const token = newSessionToken();
  await db().insert(accountSessions).values({
    accountId: row!.id,
    tokenHash: tokenHash(token),
    expiresAt: sql`statement_timestamp() + interval '30 days'`,
  });
  return { accountId: row!.id, email, name, token };
}

interface Club {
  clubId: string;
  clubSlug: string;
  president: Staff;
  officer: Staff;
  member: Staff;
}

async function club(): Promise<Club> {
  const [president, officer, member] = [await staff('손수민'), await staff('가람'), await staff('나래')];
  const clubSlug = `img-${hex()}`;
  const [row] = await db().insert(clubs).values({ genre: 'HIP_HOP', slug: clubSlug, name: '랩인' }).returning({ id: clubs.id });
  made.clubs.push(row!.id);
  await db().insert(clubMembers).values([
    { clubId: row!.id, accountId: president.accountId, role: 'PRESIDENT' },
    { clubId: row!.id, accountId: officer.accountId, role: 'OFFICER' },
    { clubId: row!.id, accountId: member.accountId, role: 'MEMBER' },
  ]);
  return { clubId: row!.id, clubSlug, president, officer, member };
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
function call(method: Method, url: string, who: Staff, payload?: object) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${who.token}` } });
}

function upload(url: string, who: Staff, image: Buffer, type = 'image/jpeg') {
  return app.inject({
    method: 'PUT',
    url,
    payload: image,
    headers: { authorization: `Bearer ${who.token}`, 'content-type': type },
  });
}

function expectProblem(response: { statusCode: number; json: () => unknown; body: string }, status: number, code: string) {
  assert.equal(response.statusCode, status, response.body);
  assert.equal((response.json() as { code: string }).code, code);
  return response.json() as Record<string, unknown>;
}

function ok<T>(response: { statusCode: number; json: () => unknown; body: string }, status = 200): T {
  assert.equal(response.statusCode, status, response.body);
  return response.json() as T;
}

const picture = (background: string, width = 600, height = 900) =>
  sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer();

async function createShow(clubId: string, president: Staff): Promise<{ showId: string; slug: string }> {
  const slug = `show-${hex()}`;
  const response = await call('POST', `/studio/clubs/${clubId}/shows`, president, {
    slug,
    name: '봄 정기공연',
    ticketingMode: 'FREE_GENERAL_ADMISSION',
    startsAt: '2027-03-14T19:00:00+09:00',
    venueName: '학생회관 대강당',
  });
  return { showId: ok<{ showId: string }>(response, 201).showId, slug };
}

// Gives a draft made with a start and a venue the rest of what publishing needs (R58), then publishes
// it: the end and the page texts, and the booking of its free tickets.
async function publish(showId: string, president: Staff) {
  const page = await call('PATCH', `/studio/shows/${showId}`, president, {
    endsAt: '2027-03-14T21:00:00+09:00',
    description: '봄을 여는 무대',
    venueGuide: '정문에서 오른쪽',
    notice: '음식물 반입 금지',
  });
  assert.equal(page.statusCode, 200, page.body);
  const booking = await call('PUT', `/studio/shows/${showId}/inventory`, president, {
    capacity: 120,
    bookingOpensAt: '2027-03-01T12:00:00+09:00',
    allocations: [
      { ticketType: 'GENERAL', allocation: 120 },
      { ticketType: 'PERFORMER_INVITE', allocation: 0 },
      { ticketType: 'GUEST_INVITE', allocation: 0 },
      { ticketType: 'WALK_IN', allocation: 0 },
    ],
    inviteQuotas: [],
  });
  assert.equal(booking.statusCode, 200, booking.body);
  return call('POST', `/studio/shows/${showId}/publish`, president);
}

async function showRow(showId: string) {
  const [row] = await db()
    .select({ posterKey: shows.posterKey, posterColor: shows.posterColor, accentColor: shows.accentColor })
    .from(shows)
    .where(eq(shows.id, showId));
  return row!;
}

interface StudioShow {
  posterUrl: string | null;
  posterColor: string | null;
  accentColor: string | null;
}

const posterUrl = (showId: string) => `/studio/shows/${showId}/poster`;
const imageAddress = (key: string) => `https://images.test/${key}`;

test('UC-04: a poster is stored once, its color picked, and an automatic accent follows it (R46, R47)', async (t) => {
  t.after(removeMade);
  const { clubId, president, officer } = await club();
  const { showId } = await createShow(clubId, president);
  const prefix = `shows/${showId}/poster/`;

  const red = ok<StudioShow>(await upload(posterUrl(showId), officer, await picture('#c0392b')));
  assert.match(red.posterColor ?? '', /^#[0-9A-F]{6}$/);
  // The accent was empty, so it takes the poster color.
  assert.equal(red.accentColor, red.posterColor);
  const [redKey] = storage.under(prefix);
  assert.equal(storage.under(prefix).length, 1);
  assert.match(redKey!, new RegExp(`^${prefix}[0-9a-f-]{36}\\.jpg$`));
  assert.equal(red.posterUrl, imageAddress(redKey!));
  assert.deepEqual(await showRow(showId), { posterKey: redKey, posterColor: red.posterColor, accentColor: red.posterColor });
  assert.equal(storage.objects.get(redKey!)!.contentType, 'image/jpeg');
  // The lead reads the same address.
  assert.equal(ok<StudioShow>(await call('GET', `/studio/shows/${showId}`, president)).posterUrl, red.posterUrl);

  // A new poster replaces the object under a new key; the automatic accent follows it.
  const blue = ok<StudioShow>(await upload(posterUrl(showId), president, await picture('#1f4fd1'), 'image/png'));
  assert.notEqual(blue.posterColor, red.posterColor);
  assert.equal(blue.accentColor, blue.posterColor);
  assert.equal(storage.under(prefix).length, 1);
  assert.ok(!storage.objects.has(redKey!));

  // A poster without color leaves the automatic accent empty, so the page takes its default color.
  const gray = ok<StudioShow>(await upload(posterUrl(showId), president, await picture('#777777')));
  assert.deepEqual([gray.posterColor, gray.accentColor], [null, null]);

  // An accent chosen by hand stays through a new poster and its removal.
  ok(await call('PATCH', `/studio/shows/${showId}`, president, { accentColor: '#5799FF' }));
  const chosen = ok<StudioShow>(await upload(posterUrl(showId), officer, await picture('#c0392b')));
  assert.equal(chosen.accentColor, '#5799FF');
  assert.notEqual(chosen.posterColor, null);
  const removed = ok<StudioShow>(await call('DELETE', posterUrl(showId), officer));
  assert.deepEqual([removed.posterUrl, removed.posterColor, removed.accentColor], [null, null, '#5799FF']);
  assert.deepEqual(storage.under(prefix), []);
  // Nothing to remove is not an error.
  assert.deepEqual(ok<StudioShow>(await call('DELETE', posterUrl(showId), officer)), removed);

  // Removing the poster takes an automatic accent with it.
  ok(await call('PATCH', `/studio/shows/${showId}`, president, { accentColor: null }));
  const auto = ok<StudioShow>(await upload(posterUrl(showId), officer, await picture('#c0392b')));
  assert.equal(auto.accentColor, auto.posterColor);
  const cleared = ok<StudioShow>(await call('DELETE', posterUrl(showId), officer));
  assert.deepEqual([cleared.posterColor, cleared.accentColor], [null, null]);
  assert.deepEqual(await showRow(showId), { posterKey: null, posterColor: null, accentColor: null });
});

test('UC-04: a refused poster upload stores nothing', async (t) => {
  t.after(removeMade);
  const { clubId, president, member } = await club();
  const { showId } = await createShow(clubId, president);
  const prefix = `shows/${showId}/`;
  const jpeg = await picture('#c0392b');

  // A member without a show role, and a show that does not exist.
  expectProblem(await upload(posterUrl(showId), member, jpeg), 403, 'FORBIDDEN');
  expectProblem(await call('DELETE', posterUrl(showId), member), 403, 'FORBIDDEN');
  expectProblem(await upload(posterUrl(uuidv7()), president, jpeg), 404, 'NOT_FOUND');
  // Not an image this server takes, a broken one, no body, a JSON body.
  const gif = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#f00' } }).gif().toBuffer();
  expectProblem(await upload(posterUrl(showId), president, gif, 'image/gif'), 415, 'IMAGE_TYPE_UNSUPPORTED');
  expectProblem(await upload(posterUrl(showId), president, jpeg.subarray(0, 200)), 422, 'IMAGE_INVALID');
  expectProblem(await upload(posterUrl(showId), president, Buffer.alloc(0)), 400, 'VALIDATION_FAILED');
  expectProblem(await call('PUT', posterUrl(showId), president, {}), 400, 'VALIDATION_FAILED');
  // The store cannot be reached.
  storage.failPuts = true;
  expectProblem(await upload(posterUrl(showId), president, jpeg), 503, 'SERVICE_UNAVAILABLE');
  storage.failPuts = false;
  // A show that has ended by its schedule keeps its poster (decision 16). Only a published show ends.
  ok(await publish(showId, president));
  await db().update(shows).set({ startsAt: sql`now() - interval '3 hours'`, endsAt: sql`now() - interval '1 hour'` }).where(eq(shows.id, showId));
  const ended = expectProblem(await upload(posterUrl(showId), president, jpeg), 409, 'INVALID_SHOW_STATUS');
  assert.deepEqual([ended.showStatus, ended.showPhase], ['PUBLISHED', 'ENDED']);
  expectProblem(await call('DELETE', posterUrl(showId), president), 409, 'INVALID_SHOW_STATUS');

  assert.deepEqual(storage.under(prefix), []);
  assert.deepEqual(await showRow(showId), { posterKey: null, posterColor: null, accentColor: null });
});

test('R46: uploads at the same time leave one poster, and the object the row points at is the only one', async (t) => {
  t.after(removeMade);
  const { clubId, president, officer } = await club();
  const { showId } = await createShow(clubId, president);
  const prefix = `shows/${showId}/poster/`;
  ok(await upload(posterUrl(showId), president, await picture('#2e8b57')));

  const images = await Promise.all(['#c0392b', '#1f4fd1', '#f1c40f', '#8e44ad'].map((color) => picture(color)));
  const responses = await Promise.all(images.map((image, i) => upload(posterUrl(showId), i % 2 ? officer : president, image)));
  for (const response of responses) assert.equal(response.statusCode, 200, response.body);

  const { posterKey, posterColor, accentColor } = await showRow(showId);
  assert.deepEqual(storage.under(prefix), [posterKey]);
  // Each upload saw the one before it under the lock, so the automatic accent is the last poster's color.
  assert.equal(accentColor, posterColor);
  const last = responses.map((response) => response.json() as StudioShow).find((show) => show.posterUrl === imageAddress(posterKey!));
  assert.ok(last);
});

interface ShowPhoto {
  photoId: string;
  url: string | null;
}

interface PhotoShow extends StudioShow {
  photos: ShowPhoto[];
}

const photosUrl = (showId: string) => `/studio/shows/${showId}/photos`;
const photoUrl = (showId: string, photoId: string) => `${photosUrl(showId)}/${photoId}`;

function addPhoto(showId: string, who: Staff, image: Buffer, type = 'image/jpeg') {
  return app.inject({
    method: 'POST',
    url: photosUrl(showId),
    payload: image,
    headers: { authorization: `Bearer ${who.token}`, 'content-type': type },
  });
}

async function photoRows(showId: string) {
  return db()
    .select({ photoId: showPhotos.id, objectKey: showPhotos.objectKey, position: showPhotos.position })
    .from(showPhotos)
    .where(eq(showPhotos.showId, showId))
    .orderBy(showPhotos.position);
}

const colors = ['#c0392b', '#1f4fd1', '#f1c40f', '#8e44ad', '#2e8b57', '#e67e22', '#16a085', '#d35400', '#7f8c8d'];

test('UC-07: show photos go up to eight in the order they were added, on the studio show and the show page (R60, D35)', async (t) => {
  t.after(removeMade);
  const { clubId, clubSlug, president, officer } = await club();
  const { showId, slug } = await createShow(clubId, president);
  const prefix = `shows/${showId}/photos/`;

  // None yet: empty arrays, not a missing field.
  assert.deepEqual(ok<PhotoShow>(await call('GET', `/studio/shows/${showId}`, officer)).photos, []);
  assert.deepEqual(ok<{ photoUrls: string[] }>(await call('GET', `/studio/shows/${showId}/preview`, officer)).photoUrls, []);

  // Eight, from the lead and an officer. Each answer ends with the photo just added.
  const added: string[] = [];
  for (const [i, color] of colors.slice(0, 8).entries()) {
    // The first is larger than a photo is kept; the fourth goes up as PNG.
    const image = i === 0 ? await picture(color, 3000, 2000) : i === 3 ? await sharp(await picture(color)).png().toBuffer() : await picture(color);
    const show = ok<PhotoShow>(await addPhoto(showId, i % 2 ? officer : president, image, i === 3 ? 'image/png' : 'image/jpeg'), 201);
    assert.equal(show.photos.length, i + 1);
    const last = show.photos.at(-1)!;
    const keys = storage.under(prefix);
    const key = keys.find((candidate) => imageAddress(candidate) === last.url);
    assert.ok(key, 'the new photo is signed from its stored object');
    assert.match(key, new RegExp(`^${prefix}[0-9a-f-]{36}\\.jpg$`));
    added.push(last.photoId);
  }
  assert.deepEqual((await photoRows(showId)).map((row) => row.photoId), added);
  assert.deepEqual((await photoRows(showId)).map((row) => row.position), [1, 2, 3, 4, 5, 6, 7, 8]);
  // A photo is kept at the photo size (1200px), not the poster's.
  const stored = storage.objects.get((await photoRows(showId))[0]!.objectKey)!;
  assert.deepEqual([stored.width, stored.height], [1200, 800]);
  const big = ok<PhotoShow>(await call('GET', `/studio/shows/${showId}`, president));
  assert.deepEqual(big.photos.map((photo) => photo.photoId), added);
  // Photos are never the poster (D35).
  assert.equal(big.posterUrl, null);

  // A ninth is refused before it is decoded, and nothing is stored.
  const full = await addPhoto(showId, president, await picture(colors[8]!));
  expectProblem(full, 422, 'SHOW_PHOTO_LIMIT_REACHED');
  assert.equal(storage.under(prefix).length, 8);

  // Taking the third away leaves the others' order; its object goes after the commit.
  const third = (await photoRows(showId))[2]!;
  const remaining = ok<PhotoShow>(await call('DELETE', photoUrl(showId, third.photoId), officer));
  assert.deepEqual(remaining.photos.map((photo) => photo.photoId), added.filter((id) => id !== third.photoId));
  assert.ok(!storage.objects.has(third.objectKey));
  assert.deepEqual((await photoRows(showId)).map((row) => row.position), [1, 2, 4, 5, 6, 7, 8]);
  // The next goes last, after the largest position.
  const refilled = ok<PhotoShow>(await addPhoto(showId, president, await picture(colors[8]!)), 201);
  assert.equal(refilled.photos.length, 8);
  assert.deepEqual((await photoRows(showId)).map((row) => row.position), [1, 2, 4, 5, 6, 7, 8, 9]);
  // A photo taken away already, or one this show never had, changes nothing. A value that is no id is 400.
  assert.deepEqual(ok<PhotoShow>(await call('DELETE', photoUrl(showId, third.photoId), officer)).photos, refilled.photos);
  assert.deepEqual(ok<PhotoShow>(await call('DELETE', photoUrl(showId, uuidv7()), officer)).photos, refilled.photos);
  expectProblem(await call('DELETE', photoUrl(showId, 'not-an-id'), officer), 400, 'VALIDATION_FAILED');

  // The show page gives the same addresses in the same order, and not as the poster. Publishing does
  // not need photos (R58), and a published show still takes changes before its end.
  ok(await publish(showId, president));
  const urls = refilled.photos.map((photo) => photo.url);
  const page = ok<{ posterUrl: string | null; photoUrls: string[] }>(
    await app.inject({ method: 'GET', url: `/public/clubs/${clubSlug}/shows/${slug}` }),
  );
  assert.deepEqual(page.photoUrls, urls);
  assert.equal(page.posterUrl, null);
  const first = refilled.photos[0]!;
  ok(await call('DELETE', photoUrl(showId, first.photoId), president));
  const fewer = ok<{ photoUrls: string[] }>(await app.inject({ method: 'GET', url: `/public/clubs/${clubSlug}/shows/${slug}` }));
  assert.deepEqual(fewer.photoUrls, urls.slice(1));
  assert.deepEqual([...storage.under(prefix)].sort(), (await photoRows(showId)).map((row) => row.objectKey).sort());
});

test('UC-07: a refused show photo stores nothing; an ended show keeps its photos (decision 16)', async (t) => {
  t.after(removeMade);
  const { clubId, president, member } = await club();
  const other = await club();
  const { showId } = await createShow(clubId, president);
  const prefix = `shows/${showId}/photos/`;
  const jpeg = await picture('#c0392b');

  // A member without a show role, the president of another club, and a show that does not exist.
  expectProblem(await addPhoto(showId, member, jpeg), 403, 'FORBIDDEN');
  expectProblem(await addPhoto(showId, other.president, jpeg), 403, 'FORBIDDEN');
  expectProblem(await call('DELETE', photoUrl(showId, uuidv7()), member), 403, 'FORBIDDEN');
  expectProblem(await addPhoto(uuidv7(), president, jpeg), 404, 'NOT_FOUND');
  expectProblem(await call('DELETE', photoUrl(uuidv7(), uuidv7()), president), 404, 'NOT_FOUND');
  // No session: refused before the body is read.
  const anonymous = await app.inject({ method: 'POST', url: photosUrl(showId), payload: jpeg, headers: { 'content-type': 'image/jpeg' } });
  expectProblem(anonymous, 401, 'UNAUTHENTICATED');
  // Not an image this server takes, a broken one, no body, a JSON body.
  const gif = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#f00' } }).gif().toBuffer();
  expectProblem(await addPhoto(showId, president, gif, 'image/gif'), 415, 'IMAGE_TYPE_UNSUPPORTED');
  expectProblem(await addPhoto(showId, president, jpeg.subarray(0, 200)), 422, 'IMAGE_INVALID');
  expectProblem(await addPhoto(showId, president, Buffer.alloc(0)), 400, 'VALIDATION_FAILED');
  expectProblem(await call('POST', photosUrl(showId), president, {}), 400, 'VALIDATION_FAILED');
  // The store cannot be reached.
  storage.failPuts = true;
  expectProblem(await addPhoto(showId, president, jpeg), 503, 'SERVICE_UNAVAILABLE');
  storage.failPuts = false;
  assert.deepEqual(storage.under(prefix), []);
  assert.deepEqual(await photoRows(showId), []);

  // A show that has ended by its schedule neither takes nor gives up a photo.
  const kept = ok<PhotoShow>(await addPhoto(showId, president, jpeg), 201).photos[0]!;
  ok(await publish(showId, president));
  await db().update(shows).set({ startsAt: sql`now() - interval '3 hours'`, endsAt: sql`now() - interval '1 hour'` }).where(eq(shows.id, showId));
  const ended = expectProblem(await addPhoto(showId, president, jpeg), 409, 'INVALID_SHOW_STATUS');
  assert.deepEqual([ended.showStatus, ended.showPhase], ['PUBLISHED', 'ENDED']);
  expectProblem(await call('DELETE', photoUrl(showId, kept.photoId), president), 409, 'INVALID_SHOW_STATUS');
  assert.deepEqual((await photoRows(showId)).map((row) => row.photoId), [kept.photoId]);
  assert.equal(storage.under(prefix).length, 1);
});

test('R60: two uploads to a show with seven photos leave eight, and the refused object is gone', async (t) => {
  t.after(removeMade);
  const { clubId, president, officer } = await club();
  const { showId } = await createShow(clubId, president);
  const prefix = `shows/${showId}/photos/`;
  for (const color of colors.slice(0, 7)) ok(await addPhoto(showId, president, await picture(color)), 201);

  const images = await Promise.all([colors[7]!, colors[8]!].map((color) => picture(color)));
  const responses = await Promise.all([addPhoto(showId, president, images[0]!), addPhoto(showId, officer, images[1]!)]);
  const statuses = responses.map((response) => response.statusCode).sort();
  assert.deepEqual(statuses, [201, 422], responses.map((response) => response.body).join('\n'));
  expectProblem(responses.find((response) => response.statusCode === 422)!, 422, 'SHOW_PHOTO_LIMIT_REACHED');

  const rows = await photoRows(showId);
  assert.deepEqual(rows.map((row) => row.position), [1, 2, 3, 4, 5, 6, 7, 8]);
  // Only the objects the rows point at are left.
  assert.deepEqual([...storage.under(prefix)].sort(), rows.map((row) => row.objectKey).sort());
});

test('a save that fails deletes the object it put; an upload never runs inside a transaction', async () => {
  const uploads = app.get(ImageUploads);
  const image = await prepareImage(await picture('#c0392b', 40, 40), 'photo');
  const prefix = `tests/${hex()}`;
  await assert.rejects(
    uploads.store(prefix, image, async () => {
      throw new AppError('NOT_FOUND');
    }),
    (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
  );
  assert.deepEqual(storage.under(prefix), []);
  // An upload inside a transaction would hold its locks while the file goes up.
  await assert.rejects(
    transactions.run(() => uploads.store(prefix, image, async (key) => ({ result: key, replacedKey: null }))),
    /outside run/,
  );
  assert.deepEqual(storage.under(prefix), []);
});

interface Account {
  accountId: string;
  email: string;
  name: string;
  photoUrl: string | null;
}

test('UC-31: the account photo comes back on sign-in and on /studio/me, and goes when removed', async (t) => {
  t.after(removeMade);
  const who = await staff('손수민');
  const prefix = `accounts/${who.accountId}/photo/`;

  const first = ok<Account>(await upload('/studio/me/photo', who, await picture('#c0392b')));
  assert.deepEqual(Object.keys(first).sort(), ['accountId', 'email', 'name', 'photoUrl']);
  assert.deepEqual([first.accountId, first.email, first.name], [who.accountId, who.email, who.name]);
  const [firstKey] = storage.under(prefix);
  assert.equal(first.photoUrl, imageAddress(firstKey!));

  const second = ok<Account>(await upload('/studio/me/photo', who, await picture('#1f4fd1')));
  assert.notEqual(second.photoUrl, first.photoUrl);
  assert.equal(storage.under(prefix).length, 1);

  const login = await app.inject({ method: 'POST', url: '/studio/sessions', payload: { email: who.email, password } });
  assert.equal(ok<{ account: Account }>(login, 201).account.photoUrl, second.photoUrl);
  assert.equal(ok<{ account: Account }>(await call('GET', '/studio/me', who)).account.photoUrl, second.photoUrl);

  const removed = ok<Account>(await call('DELETE', '/studio/me/photo', who));
  assert.equal(removed.photoUrl, null);
  assert.deepEqual(storage.under(prefix), []);
  assert.equal(ok<{ account: Account }>(await call('GET', '/studio/me', who)).account.photoUrl, null);
  ok(await call('DELETE', '/studio/me/photo', who));
});

test('UC-02, #156: club members read a member\'s account photo in the member list; no photo is null', async (t) => {
  t.after(removeMade);
  const c = await club();
  ok<Account>(await upload('/studio/me/photo', c.member, await picture('#c0392b')));
  const [key] = storage.under(`accounts/${c.member.accountId}/photo/`);
  for (const viewer of [c.officer, c.member]) {
    const list = ok<{ items: { accountId: string; photoUrl: string | null }[] }>(await call('GET', `/studio/clubs/${c.clubId}/members`, viewer));
    const photos = new Map(list.items.map((member) => [member.accountId, member.photoUrl]));
    assert.deepEqual(
      [photos.get(c.president.accountId), photos.get(c.officer.accountId), photos.get(c.member.accountId)],
      [null, null, imageAddress(key!)],
    );
  }
});

interface StudioArtist {
  artistId: string;
  photoUrl: string | null;
  profilePublicConsent: boolean;
}

async function artist(clubId: string, values: { accountId?: string; profilePublicConsent?: boolean } = {}) {
  const [row] = await db()
    .insert(artists)
    .values({ clubId, slug: `artist-${hex()}`, name: '나래', ...values })
    .returning({ artistId: artists.id });
  return row!.artistId;
}

test('UC-03, UC-31, R45: officers set a guest photo; a linked profile takes its photo from its member', async (t) => {
  t.after(removeMade);
  const { clubId, president, officer, member } = await club();
  const guest = await artist(clubId);
  const linked = await artist(clubId, { accountId: member.accountId });
  const clubPhoto = (artistId: string) => `/studio/clubs/${clubId}/artists/${artistId}/photo`;
  const ownPhoto = (artistId: string) => `/studio/me/artists/${artistId}/photo`;
  const jpeg = await picture('#c0392b');

  const guestPhoto = ok<StudioArtist>(await upload(clubPhoto(guest), officer, jpeg));
  assert.equal(guestPhoto.photoUrl, imageAddress(storage.under(`artists/${guest}/photo/`)[0]!));
  expectProblem(await upload(clubPhoto(guest), member, jpeg), 403, 'FORBIDDEN');
  expectProblem(await upload(clubPhoto(linked), officer, jpeg), 403, 'ARTIST_LINKED');
  expectProblem(await call('DELETE', clubPhoto(linked), president), 403, 'ARTIST_LINKED');
  expectProblem(await upload(clubPhoto(uuidv7()), officer, jpeg), 404, 'NOT_FOUND');
  expectProblem(await upload(`/studio/clubs/${uuidv7()}/artists/${guest}/photo`, officer, jpeg), 404, 'NOT_FOUND');
  assert.deepEqual(storage.under(`artists/${linked}/`), []);

  // The member sets the photo of its own profile; no one else reaches it by that route.
  const ownPhotoSet = ok<StudioArtist>(await upload(ownPhoto(linked), member, jpeg));
  assert.equal(ownPhotoSet.photoUrl, imageAddress(storage.under(`artists/${linked}/photo/`)[0]!));
  expectProblem(await upload(ownPhoto(linked), officer, jpeg), 404, 'NOT_FOUND');
  expectProblem(await upload(ownPhoto(guest), member, jpeg), 404, 'NOT_FOUND');
  expectProblem(await call('DELETE', ownPhoto(guest), member), 404, 'NOT_FOUND');

  // Club members see the photos whatever the consent, which is only about audiences.
  const listed = ok<StudioArtist[]>(await call('GET', `/studio/clubs/${clubId}/artists`, member));
  const byId = new Map(listed.map((row) => [row.artistId, row]));
  assert.equal(byId.get(guest)!.photoUrl, guestPhoto.photoUrl);
  assert.equal(byId.get(linked)!.photoUrl, ownPhotoSet.photoUrl);
  assert.ok(listed.every((row) => row.profilePublicConsent === false));

  assert.equal(ok<StudioArtist>(await call('DELETE', ownPhoto(linked), member)).photoUrl, null);
  assert.equal(ok<StudioArtist>(await call('DELETE', clubPhoto(guest), officer)).photoUrl, null);
  assert.deepEqual([...storage.under(`artists/${guest}/`), ...storage.under(`artists/${linked}/`)], []);
});

test('UC-20, UC-22: the show and performer pages show the poster, and an artist photo only with its consent (R45)', async (t) => {
  t.after(removeMade);
  const { clubId, clubSlug, president } = await club();
  const { showId, slug } = await createShow(clubId, president);
  const shown = await artist(clubId, { profilePublicConsent: true });
  const hidden = await artist(clubId, { profilePublicConsent: false });
  for (const artistId of [shown, hidden]) {
    ok(await upload(`/studio/clubs/${clubId}/artists/${artistId}/photo`, president, await picture('#1f4fd1')));
  }
  const poster = ok<StudioShow>(await upload(posterUrl(showId), president, await picture('#c0392b')));
  for (const artistId of [shown, hidden]) ok(await call('PUT', `/studio/shows/${showId}/artists/${artistId}`, president));
  ok(await publish(showId, president));

  const page = ok<{ posterUrl: string | null; performers: { artistId: string; slug: string; photoUrl: string | null }[] }>(
    await app.inject({ method: 'GET', url: `/public/clubs/${clubSlug}/shows/${slug}` }),
  );
  assert.equal(page.posterUrl, poster.posterUrl);
  const photos = new Map(page.performers.map((performer) => [performer.artistId, performer.photoUrl]));
  assert.equal(photos.get(shown), imageAddress(storage.under(`artists/${shown}/photo/`)[0]!));
  assert.equal(photos.get(hidden), null);

  // The performer page gives the same addresses as the show page.
  for (const performer of page.performers) {
    const own = ok<{ show: { posterUrl: string | null }; performer: { photoUrl: string | null } }>(
      await app.inject({ method: 'GET', url: `/public/clubs/${clubSlug}/shows/${slug}/performers/${performer.slug}` }),
    );
    assert.equal(own.show.posterUrl, poster.posterUrl);
    assert.equal(own.performer.photoUrl, photos.get(performer.artistId));
  }
});
