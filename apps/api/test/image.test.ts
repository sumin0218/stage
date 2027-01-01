// Image uploads without a database or storage (docs/adr/0009-image-upload.md): what an upload is read
// as, how it is stored again, the poster color and the automatic accent (R47), the photo owner check
// (R45), signed addresses and the body parser. test/db/image.test.ts covers the routes against
// PostgreSQL with an in-memory store, races included (R46).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { crc32 } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import sharp, { type Color } from 'sharp';
import { createApp } from '../src/app.js';
import { ownerFieldsRefusal } from '../src/club/domain/artist.js';
import { AppError } from '../src/common/app-error.js';
import { uuidv7 } from '../src/database/uuid.js';
import { accentAfterPoster, accentAfterPosterRemoved, posterColorOf } from '../src/show/domain/poster-color.js';
import { uploadedImage } from '../src/storage/image-body.js';
import { maxImageBytes, prepareImage, samplePixels, sniffImage } from '../src/storage/image.js';
import { MissingImageStorage, S3ImageStorage, signedUrlLifetimeSeconds, type ImageStorage } from '../src/storage/image-storage.js';

const solid = (width: number, height: number, background: Color, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background } });

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => error instanceof AppError && error.code === code);
}

test('the format comes from the first bytes, not from the name or Content-Type', async () => {
  assert.equal(sniffImage(await solid(4, 4, '#f00').jpeg().toBuffer()), 'jpeg');
  assert.equal(sniffImage(await solid(4, 4, '#f00').png().toBuffer()), 'png');
  assert.equal(sniffImage(await solid(4, 4, '#f00').webp().toBuffer()), 'webp');
  assert.equal(sniffImage(await solid(4, 4, '#f00').gif().toBuffer()), undefined);
  assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), undefined);
  assert.equal(sniffImage(Buffer.alloc(0)), undefined);
});

test('an upload is refused by size, then by format, then if it cannot be read', async () => {
  await rejectsWith(prepareImage(Buffer.alloc(maxImageBytes + 1), 'poster'), 'IMAGE_TOO_LARGE');
  await rejectsWith(prepareImage(await solid(4, 4, '#f00').gif().toBuffer(), 'poster'), 'IMAGE_TYPE_UNSUPPORTED');
  // A JPEG signature followed by nothing an image is made of.
  await rejectsWith(prepareImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), 'photo'), 'IMAGE_INVALID');
  // A cut-off file.
  const jpeg = await solid(64, 64, '#0a0').jpeg().toBuffer();
  await rejectsWith(prepareImage(jpeg.subarray(0, jpeg.length / 2), 'photo'), 'IMAGE_INVALID');
});

test('a picture past 40 million pixels is refused from its header, before it is decoded', async () => {
  // A 1 × 1 PNG whose header says 8000 × 6000. IHDR holds the size at bytes 16–23 and its CRC at 29–32.
  const png = Buffer.from(await solid(1, 1, '#00f').png().toBuffer());
  png.writeUInt32BE(8000, 16);
  png.writeUInt32BE(6000, 20);
  png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
  assert.deepEqual([(await sharp(png).metadata()).width, (await sharp(png).metadata()).height], [8000, 6000]);
  await rejectsWith(prepareImage(png, 'poster'), 'IMAGE_INVALID');
});

test('an opaque upload is stored as JPEG without its metadata, upright and fitted to its kind', async () => {
  // A phone photo: EXIF with a camera note, turned by its orientation tag (6 is a quarter turn).
  const photo = await solid(3000, 1500, '#c33')
    .jpeg()
    .withExif({ IFD0: { Copyright: 'camera owner', Make: 'phone' } })
    .withMetadata({ orientation: 6 })
    .toBuffer();
  assert.ok((await sharp(photo).metadata()).exif);

  const stored = await prepareImage(photo, 'photo');
  assert.equal(stored.contentType, 'image/jpeg');
  assert.equal(stored.extension, 'jpg');
  // Upright it is 1500 × 3000, fitted inside 1200.
  assert.deepEqual([stored.width, stored.height], [600, 1200]);
  const metadata = await sharp(stored.data).metadata();
  assert.equal(metadata.format, 'jpeg');
  assert.deepEqual([metadata.width, metadata.height], [600, 1200]);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.orientation, undefined);
  assert.equal(stored.data.includes('camera owner'), false);

  // A poster fits inside 2000, and a small one is not made larger.
  const poster = await prepareImage(await solid(4000, 3000, '#333').webp().toBuffer(), 'poster');
  assert.deepEqual([poster.width, poster.height, poster.contentType], [2000, 1500, 'image/jpeg']);
  const small = await prepareImage(await solid(300, 200, '#333').png().toBuffer(), 'poster');
  assert.deepEqual([small.width, small.height, small.contentType], [300, 200, 'image/jpeg']);
});

test('an upload with transparent parts stays PNG', async () => {
  const stored = await prepareImage(await solid(400, 400, { r: 0, g: 0, b: 0, alpha: 0.5 }, 4).png().toBuffer(), 'photo');
  assert.deepEqual([stored.contentType, stored.extension], ['image/png', 'png']);
  assert.equal((await sharp(stored.data).metadata()).hasAlpha, true);
});

function pixels(...colors: [number, [number, number, number]][]): Uint8Array {
  return Uint8Array.from(colors.flatMap(([count, rgb]) => Array.from({ length: count }, () => rgb).flat()));
}

test('the poster color is the strongest hue, fitted for the dark page; a poster without color has none', async () => {
  const hex = /^#[0-9A-F]{6}$/;
  const red = posterColorOf(pixels([900, [200, 30, 40]], [100, [20, 20, 20]]));
  assert.match(red ?? '', hex);
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(red!.slice(at, at + 2), 16));
  assert.ok(r! > g! && r! > b!, red!);

  // More blue than red picks blue, even though every pixel is colored.
  const blue = posterColorOf(pixels([300, [200, 30, 40]], [700, [30, 60, 220]]));
  const [br, , bb] = [1, 3, 5].map((at) => parseInt(blue!.slice(at, at + 2), 16));
  assert.ok(bb! > br!, blue!);

  // Grays, black and white, or a few colored pixels in a black and white poster: no color.
  assert.equal(posterColorOf(pixels([500, [128, 128, 128]], [500, [10, 10, 10]])), null);
  assert.equal(posterColorOf(pixels([500, [255, 255, 255]], [500, [0, 0, 0]])), null);
  assert.equal(posterColorOf(pixels([2, [220, 20, 20]], [98, [120, 120, 120]])), null);
  assert.equal(posterColorOf(new Uint8Array()), null);

  // From a stored poster: a dark poster gets a light accent the page can carry.
  const poster = await prepareImage(await solid(800, 1200, '#3a0a5e').jpeg().toBuffer(), 'poster');
  const purple = posterColorOf(await samplePixels(poster));
  assert.match(purple ?? '', hex);
  const light = [1, 3, 5].map((at) => parseInt(purple!.slice(at, at + 2), 16));
  assert.ok(Math.max(...light) > 150, purple!);
});

test('R47: an automatic accent follows the poster and goes with it; a chosen accent stays', () => {
  // Empty accent: the new poster color, or still empty for a poster without color.
  assert.equal(accentAfterPoster(null, null, '#AABBCC'), '#AABBCC');
  assert.equal(accentAfterPoster(null, null, null), null);
  // The accent is the old poster color: it follows the new poster, or empties for one without color.
  assert.equal(accentAfterPoster('#111111', '#111111', '#AABBCC'), '#AABBCC');
  assert.equal(accentAfterPoster('#111111', '#111111', null), null);
  // Chosen by hand.
  assert.equal(accentAfterPoster('#222222', '#111111', '#AABBCC'), '#222222');
  assert.equal(accentAfterPoster('#222222', null, null), '#222222');

  assert.equal(accentAfterPosterRemoved('#111111', '#111111'), null);
  assert.equal(accentAfterPosterRemoved('#222222', '#111111'), '#222222');
  assert.equal(accentAfterPosterRemoved(null, '#111111'), null);
  assert.equal(accentAfterPosterRemoved('#222222', null), '#222222');
});

test('R45: the photo of a profile linked to another account is that account’s to change', () => {
  assert.equal(ownerFieldsRefusal('member', 'officer', ['photo']), 'ARTIST_LINKED');
  assert.equal(ownerFieldsRefusal('officer', 'officer', ['photo']), undefined);
  assert.equal(ownerFieldsRefusal(null, 'officer', ['photo']), undefined);
});

test('a signed address stays the same within the hour and works for two hours', async () => {
  const storage = new S3ImageStorage({
    bucket: 'stage-images',
    region: 'ap-northeast-2',
    endpoint: 'http://127.0.0.1:9000',
    accessKeyId: 'test-key',
    secretAccessKey: 'test-secret',
  });
  const first = await storage.urlOf('shows/a/poster/b.jpg');
  const second = await storage.urlOf('shows/a/poster/b.jpg');
  assert.ok(first);
  assert.equal(first, second);
  const url = new URL(first);
  assert.equal(url.pathname, '/stage-images/shows/a/poster/b.jpg');
  assert.equal(url.searchParams.get('X-Amz-Expires'), String(signedUrlLifetimeSeconds));
  assert.match(url.searchParams.get('X-Amz-Date') ?? '', /^\d{8}T\d{2}0000Z$/);
  assert.equal(await storage.urlOf(null), null);
});

test('without image storage there is no address and an upload is 503', async () => {
  const storage: ImageStorage = new MissingImageStorage();
  assert.equal(await storage.urlOf('shows/a/poster/b.jpg'), null);
  const image = await prepareImage(await solid(10, 10, '#123').jpeg().toBuffer(), 'poster');
  await rejectsWith(storage.put('shows/a/poster/b.jpg', image), 'SERVICE_UNAVAILABLE');
});

// The app as the API runs it, without a database or image storage.
async function appWithoutDatabase(t: TestContext) {
  const keys = ['DATABASE_URL', 'TRUST_PROXY', 'S3_BUCKET'] as const;
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const app = await createApp(undefined, { logger: false });
  t.after(() => app.close());
  await app.init();
  await (app.getHttpAdapter().getInstance() as FastifyInstance).ready();
  return app;
}

test('image bodies: 401 without a session token and 413 when too large, before the body is read', async (t) => {
  const app = await appWithoutDatabase(t);
  const png = await solid(8, 8, '#f00').png().toBuffer();
  const routes: ['PUT' | 'POST', string][] = [
    ['PUT', `/studio/shows/${uuidv7()}/poster`],
    ['POST', `/studio/shows/${uuidv7()}/photos`],
    ['PUT', '/studio/me/photo'],
    ['PUT', `/studio/clubs/${uuidv7()}/artists/${uuidv7()}/photo`],
    ['PUT', `/studio/me/artists/${uuidv7()}/photo`],
  ];
  for (const [method, url] of routes) {
    const anonymous = await app.inject({ method, url, headers: { 'content-type': 'image/png' }, payload: png });
    assert.equal(anonymous.statusCode, 401, url);
    assert.equal(anonymous.json().code, 'UNAUTHENTICATED');

    const large = await app.inject({
      method,
      url,
      headers: { 'content-type': 'image/jpeg', authorization: 'Bearer not-checked-yet' },
      payload: Buffer.alloc(maxImageBytes + 1),
    });
    assert.equal(large.statusCode, 413, url);
    assert.equal(large.json().code, 'IMAGE_TOO_LARGE');
  }
});

test('an image body anywhere else is 400, and other routes keep their JSON bodies', async (t) => {
  const app = await appWithoutDatabase(t);
  const png = await solid(8, 8, '#f00').png().toBuffer();
  const cases: ['PATCH' | 'POST' | 'PUT', string][] = [
    ['PATCH', `/studio/shows/${uuidv7()}`],
    ['POST', '/studio/sessions'],
    ['PUT', `/studio/shows/${uuidv7()}/inventory`],
  ];
  for (const [method, url] of cases) {
    const response = await app.inject({
      method,
      url,
      headers: { 'content-type': 'image/png', authorization: 'Bearer token' },
      payload: png,
    });
    assert.equal(response.statusCode, 400, url);
    assert.equal(response.json().code, 'VALIDATION_FAILED');
  }
});

test('an image route takes only the parsed file: a string, an array or an empty body is no image', () => {
  for (const body of ['ÿØÿ', ['ÿØÿ'], [0xff, 0xd8, 0xff], Buffer.alloc(0), {}, undefined, null]) {
    assert.throws(() => uploadedImage(body), (error: unknown) => error instanceof AppError && error.code === 'VALIDATION_FAILED');
  }
  const file = Buffer.from([0xff, 0xd8, 0xff]);
  assert.equal(uploadedImage(file), file);
});
