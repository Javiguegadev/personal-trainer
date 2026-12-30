import {
  ApiErrorSchema,
  CONSENT_VERSION,
  CronDailyResponseSchema,
  ExportResponseSchema,
  MealItemSaveResponseSchema,
  MealPhotoSchema,
  MealPhotoSettingsSchema,
  MealPhotosResponseSchema,
  type MealType,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  NOW,
  OTHER_USER_ID,
  TODAY,
  USER_ID,
  catalogFixture,
  createTestApp,
  profileInput,
} from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

beforeEach(async () => {
  t = await createTestApp({ cronSecret: 's' });
  t.store.catalog = catalogFixture();
});

const photoId = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const itemId = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pathOf = (n: number, user = USER_ID) => `${user}/${photoId(n)}.jpg`;
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

const segment = (marker: number, data: number[]) => [0xff, marker, 0, data.length + 2, ...data];
const LOCATION = 'GPS 40.4168';
/** A small JPEG with its location, `width` × 768. */
function jpeg(width = 1024): string {
  return Buffer.from([
    ...[0xff, 0xd8],
    ...segment(0xe1, [...Buffer.from(`Exif\0\0${LOCATION}`)]),
    ...segment(0xc0, [8, 3, 0, width >> 8, width & 255, 1, 1, 0x11, 0]),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    ...[1, 2, 3, 0xff, 0xd9],
  ]).toString('base64');
}
const upload = (over: { mealType?: MealType; localDate?: string; data?: string } = {}) => ({
  localDate: over.localDate ?? TODAY,
  mealType: over.mealType ?? 'lunch',
  image: { mediaType: 'image/jpeg', data: over.data ?? jpeg() },
});

async function withProfile(over: Parameters<typeof profileInput>[0] = {}, token?: string) {
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION }, token);
  expect((await t.call('PUT', '/me/profile', profileInput(over), token)).status).toBe(200);
}
const put = (n: number, body: unknown = upload(), token?: string) =>
  t.call('PUT', `/me/meal-photos/${photoId(n)}`, body, token);
async function keep(n: number, over: Parameters<typeof upload>[0] = {}) {
  const res = await put(n, upload(over));
  expect(res.status).toBe(200);
  return MealPhotoSchema.parse(await res.json());
}
async function list(from = TODAY, to = TODAY, token?: string) {
  const res = await t.call('GET', `/me/meal-photos?from=${from}&to=${to}`, undefined, token);
  expect(res.status).toBe(200);
  return MealPhotosResponseSchema.parse(await res.json()).photos;
}
const settings = async (token?: string) =>
  MealPhotoSettingsSchema.parse(
    await (await t.call('GET', '/me/meal-photos/settings', undefined, token)).json(),
  );
async function eat(n: number, mealType: MealType, at = 0, localDate = TODAY) {
  const res = await t.call('PUT', `/me/food-log/items/${itemId(n)}`, {
    kind: 'quick_add',
    label: 'Lentejas',
    kcal: 300,
    proteinG: null,
    carbsG: null,
    fatG: null,
    inputMethod: 'quick_add',
    localDate,
    mealType,
    recordedAt: minutes(at).toISOString(),
    today: t.clock.now.toISOString().slice(0, 10),
    locale: 'es',
  });
  expect(res.status).toBe(200);
  return MealItemSaveResponseSchema.parse(await res.json()).item;
}
const uneat = (n: number, at: number) =>
  t.call(
    'DELETE',
    `/me/food-log/items/${itemId(n)}?recordedAt=${encodeURIComponent(minutes(at).toISOString())}`,
  );
async function cron() {
  const res = await t.call('GET', '/internal/cron/daily', undefined, 's');
  expect(res.status).toBe(200);
  return CronDailyResponseSchema.parse(await res.json());
}
function flag(flags: string[]) {
  const profile = t.store.users.get(USER_ID)!.profile!;
  profile.safetyFlags = flags as typeof profile.safetyFlags;
}

describe('access', () => {
  it('needs a session (401) and the current consent (403)', async () => {
    const calls: [string, string, unknown?][] = [
      ['GET', `/me/meal-photos?from=${TODAY}&to=${TODAY}`],
      ['GET', '/me/meal-photos/settings'],
      ['PUT', '/me/meal-photos/settings', { enabled: true }],
      ['PUT', `/me/meal-photos/${photoId(1)}`, upload()],
      ['DELETE', `/me/meal-photos/${photoId(1)}`],
      ['DELETE', '/me/meal-photos'],
    ];
    for (const [method, path, body] of calls) {
      expect((await t.call(method, path, body, null)).status).toBe(401);
      const res = await t.call(method, path, body);
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe('consent_required');
    }
  });
});

describe('PUT /me/meal-photos/{id} (AC2, AC4, AC5, AC17)', () => {
  it('keeps the photo without its location, with a link for 1 hour', async () => {
    await withProfile();
    const photo = await keep(1);
    expect(photo).toMatchObject({
      id: photoId(1),
      localDate: TODAY,
      mealType: 'lunch',
      width: 1024,
      height: 768,
      urlExpiresAt: minutes(60).toISOString(),
    });
    expect(photo.url).toContain(pathOf(1));
    const stored = Buffer.from(t.photoFiles.files.get(pathOf(1))!.bytes);
    expect(Buffer.from(jpeg(), 'base64').includes(LOCATION)).toBe(true);
    expect(stored.includes(LOCATION)).toBe(false);
  });

  it('keeps one photo when it is sent twice', async () => {
    await withProfile();
    await keep(1);
    await keep(1);
    expect(await list()).toHaveLength(1);
    expect(t.photoFiles.files.size).toBe(1);
  });

  it('takes an id in upper case as the same one', async () => {
    await withProfile();
    const id = photoId(1).toUpperCase();
    expect((await t.call('PUT', `/me/meal-photos/${id}`, upload())).status).toBe(200);
    expect([...t.photoFiles.files.keys()]).toEqual([pathOf(1)]);
    expect((await t.call('DELETE', `/me/meal-photos/${id}`)).status).toBe(204);
    expect(t.photoFiles.files.size).toBe(0);
  });

  it('refuses what is not a JPEG, a large side, a large file and a day ahead', async () => {
    await withProfile();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
    expect((await errorOf(await put(1, upload({ data: png })))).fields).toEqual({
      image: 'invalid',
    });
    expect((await put(1, upload({ data: jpeg(1025) }))).status).toBe(400);
    expect((await put(1, upload({ localDate: addDays(TODAY, 2) }))).status).toBe(400);
    const heavy = Buffer.alloc(1_000_001).toString('base64');
    expect((await put(1, upload({ data: heavy }))).status).toBe(413);
    expect((await put(1, upload({ data: 'A'.repeat(1_400_000) }))).status).toBe(413);
    expect(t.photoFiles.files.size).toBe(0);
  });

  it('keeps 3 on a meal, and the refused one leaves no file', async () => {
    await withProfile();
    for (const n of [1, 2, 3]) await keep(n);
    const res = await put(4);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('meal_photos_full');
    expect(t.photoFiles.files.size).toBe(3);
    await keep(5, { mealType: 'dinner' });
  });

  it('keeps 20 a day', async () => {
    await withProfile();
    for (let n = 0; n < 20; n++) await keep(n, { localDate: addDays(TODAY, -Math.floor(n / 3)) });
    const res = await put(99, upload({ mealType: 'dinner' }));
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('daily_limit');
    t.clock.now = minutes(24 * 60);
    await keep(99, { mealType: 'dinner' });
  });

  it('answers 500 with nothing kept when the storage is down', async () => {
    await withProfile();
    t.photoFiles.down = true;
    expect((await put(1)).status).toBe(500);
    t.photoFiles.down = false;
    expect(await list()).toEqual([]);
  });
});

describe('GET /me/meal-photos (AC6, AC16)', () => {
  it('returns the range, oldest first, and refuses more than 31 days', async () => {
    await withProfile();
    await keep(1);
    await keep(2, { localDate: addDays(TODAY, -3) });
    expect((await list(addDays(TODAY, -6))).map((p) => p.id)).toEqual([photoId(2), photoId(1)]);
    const long = await t.call('GET', `/me/meal-photos?from=${addDays(TODAY, -31)}&to=${TODAY}`);
    expect(long.status).toBe(400);
  });

  it('gives a photo without a link when the storage fails', async () => {
    await withProfile();
    await keep(1);
    t.photoFiles.down = true;
    expect((await list())[0]).toMatchObject({ id: photoId(1), url: null });
    expect(t.monitor.exceptions).toHaveLength(1);
  });

  it('never shows, replaces or deletes the photo of another user', async () => {
    await withProfile();
    await keep(1);
    const other = await t.tokens.sign({ sub: OTHER_USER_ID });
    await withProfile({}, other);
    expect(await list(TODAY, TODAY, other)).toEqual([]);
    const res = await put(1, upload(), other);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('id_taken');
    expect((await t.call('DELETE', `/me/meal-photos/${photoId(1)}`, undefined, other)).status).toBe(
      204,
    );
    await t.call('DELETE', '/me/meal-photos', undefined, other);
    expect(await list()).toHaveLength(1);
    expect([...t.photoFiles.files.keys()]).toEqual([pathOf(1)]);
  });

  it('is not part of the food log, which reaches the AI and the professionals', async () => {
    await withProfile();
    await eat(1, 'lunch');
    await keep(1);
    const res = await t.call('GET', `/me/food-log?from=${TODAY}&to=${TODAY}`);
    expect(await res.text()).not.toContain(photoId(1));
  });
});

describe('the switch and the deletes (AC7, AC11)', () => {
  it('is off at first, is kept, and turning it off keeps the photos', async () => {
    await withProfile();
    expect(await settings()).toEqual({ enabled: false, count: 0 });
    await t.call('PUT', '/me/meal-photos/settings', { enabled: true });
    await keep(1);
    expect(await settings()).toEqual({ enabled: true, count: 1 });
    await t.call('PUT', '/me/meal-photos/settings', { enabled: false });
    expect(await settings()).toEqual({ enabled: false, count: 1 });
  });

  it('deletes one photo with its file, also twice, and all of them', async () => {
    await withProfile();
    for (const n of [1, 2, 3]) await keep(n);
    for (let i = 0; i < 2; i++) {
      expect((await t.call('DELETE', `/me/meal-photos/${photoId(1)}`)).status).toBe(204);
    }
    expect([...t.photoFiles.files.keys()]).toEqual([pathOf(2), pathOf(3)]);
    expect((await t.call('DELETE', '/me/meal-photos')).status).toBe(204);
    expect(await settings()).toEqual({ enabled: false, count: 0 });
    expect(t.photoFiles.files.size).toBe(0);
  });

  it('leaves the file for the nightly job when the storage fails', async () => {
    await withProfile();
    await keep(1);
    t.photoFiles.down = true;
    expect((await t.call('DELETE', `/me/meal-photos/${photoId(1)}`)).status).toBe(204);
    t.photoFiles.down = false;
    expect(await list()).toEqual([]);
    expect(t.photoFiles.files.size).toBe(1);
    t.clock.now = minutes(61);
    expect(await cron()).toMatchObject({ deletedPhotos: 0, deletedPhotoFiles: 1 });
    expect(t.photoFiles.files.size).toBe(0);
  });
});

describe('the photos follow their meal (AC8, AC9)', () => {
  it('go with the last food to another meal, not before, and past 3', async () => {
    await withProfile();
    await eat(1, 'lunch');
    await eat(2, 'lunch');
    await keep(1);
    for (const n of [2, 3, 4]) await keep(n, { mealType: 'dinner' });
    await eat(1, 'dinner', 1);
    expect((await list()).find((p) => p.id === photoId(1))?.mealType).toBe('lunch');
    await eat(2, 'dinner', 1);
    expect((await list()).map((p) => p.mealType)).toEqual(Array(4).fill('dinner'));
  });

  it('go with a deleted food that comes back in another meal', async () => {
    await withProfile();
    await eat(1, 'lunch');
    await keep(1);
    await uneat(1, 1);
    await eat(1, 'dinner', 2);
    expect((await list()).map((p) => p.mealType)).toEqual(['dinner']);
  });

  it('are deleted 24 hours after the last food, and an undo keeps them', async () => {
    await withProfile();
    await eat(1, 'lunch');
    await keep(1);
    t.clock.now = minutes(48 * 60);
    expect((await cron()).deletedPhotos).toBe(0);

    await uneat(1, 47 * 60);
    expect((await cron()).deletedPhotos).toBe(0);
    await eat(1, 'lunch', 47 * 60 + 5);
    t.clock.now = minutes(96 * 60);
    expect((await cron()).deletedPhotos).toBe(0);

    await uneat(1, 95 * 60);
    t.clock.now = minutes(120 * 60);
    expect((await cron()).deletedPhotos).toBe(1);
    expect(t.photoFiles.files.size).toBe(0);
  });

  it('do not stop the cron when the storage is down', async () => {
    await withProfile();
    await keep(1);
    t.clock.now = minutes(25 * 60);
    t.photoFiles.down = true;
    await cron();
    expect(t.monitor.exceptions).toHaveLength(1);
    t.photoFiles.down = false;
    expect(await cron()).toMatchObject({ deletedPhotoFiles: 1 });
  });
});

describe('under 18 or with ed_soft_stop (AC12)', () => {
  it.each([['ed_soft_stop'], ['teen_limited']])('%s: none kept or shown', async (name) => {
    await withProfile();
    await keep(1);
    flag([name]);
    const res = await put(2);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('photos_unavailable');
    expect((await t.call('PUT', '/me/meal-photos/settings', { enabled: true })).status).toBe(403);
    expect(await list()).toEqual([]);
    // The ones from before can still be counted and deleted.
    expect((await settings()).count).toBe(1);
    expect((await t.call('PUT', '/me/meal-photos/settings', { enabled: false })).status).toBe(200);
    await t.call('DELETE', '/me/meal-photos');
    expect((await settings()).count).toBe(0);
  });
});

describe('the export and the account (AC14, AC15)', () => {
  it('lists the photos with links for 24 hours', async () => {
    await withProfile();
    await t.call('PUT', '/me/meal-photos/settings', { enabled: true });
    await keep(1);
    const exported = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(exported.keepMealPhotos).toBe(true);
    expect(exported.mealPhotos).toMatchObject([
      { id: photoId(1), localDate: TODAY, urlExpiresAt: minutes(24 * 60).toISOString() },
    ]);
    expect(t.photoFiles.signed.at(-1)?.seconds).toBe(24 * 3600);
  });

  it('deletes the files with the account', async () => {
    await withProfile();
    await keep(1);
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.photoFiles.files.size).toBe(0);
  });

  it('deletes the account when the storage fails, and the files later', async () => {
    await withProfile();
    await keep(1);
    t.photoFiles.down = true;
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.deleted).toEqual([USER_ID]);
    expect(t.monitor.exceptions).toHaveLength(1);
    t.photoFiles.down = false;
    t.clock.now = minutes(61);
    expect((await cron()).deletedPhotoFiles).toBe(1);
  });
});
