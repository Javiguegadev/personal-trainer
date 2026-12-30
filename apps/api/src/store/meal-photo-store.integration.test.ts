/**
 * Spec 043 against the real dev database and Storage (migration `0035`, `storage:setup`): the limits, the
 * photos that follow their meal, the nightly sweep and the signed links. Opt-in (it creates and deletes
 * a real auth user and its files):
 *
 *   pnpm --filter @pt/api test:integration
 *
 * Skipped unless DATABASE_URL, SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * are set. Never point it at production.
 */
import { randomUUID } from 'node:crypto';
import { CONSENT_VERSION, type MealItem, type MealType } from '@pt/contracts';
import { createDb, eq, schema, sql } from '@pt/db';
import { afterAll, describe, expect, it } from 'vitest';
import type { MealPhotoWrite } from '../deps';
import { profileInput } from '../test/fakes';
import { createDrizzleStore } from './drizzle-store';
import { mealPhotoPath } from './meal-photo-store';
import { createSupabasePhotoFiles } from './photo-files';
import { createSupabaseAuthAdmin } from './supabase-admin';

const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const { DATABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const enabled = Boolean(supabaseUrl && DATABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!enabled)('meal photos on the dev database (spec 043)', () => {
  const db = enabled ? createDb(DATABASE_URL as string) : (null as never);
  const store = enabled ? createDrizzleStore(db) : (null as never);
  const project = {
    supabaseUrl: supabaseUrl as string,
    serviceRoleKey: SUPABASE_SERVICE_ROLE_KEY as string,
  };
  const files = enabled ? createSupabasePhotoFiles(project) : (null as never);
  const created: string[] = [];
  const now = new Date();
  const TODAY = now.toISOString().slice(0, 10);
  const DAY_START = new Date(`${TODAY}T00:00:00.000Z`);
  const minutes = (n: number) => new Date(now.getTime() + n * 60_000);

  afterAll(async () => {
    const admin = createSupabaseAuthAdmin(project);
    for (const id of created) {
      await files.remove(await store.listMealPhotoFiles(id));
      await admin.deleteUser(id);
    }
    await db?.$client.end();
  }, 60_000);

  async function makeUser(): Promise<string> {
    const base = (supabaseUrl as string).replace(/\/+$/, '');
    const key = SUPABASE_SERVICE_ROLE_KEY as string;
    const res = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `s043-${crypto.randomUUID()}@example.test`,
        email_confirm: true,
      }),
    });
    expect(res.status).toBe(200);
    const id = ((await res.json()) as { id: string }).id;
    created.push(id);
    await store.grantConsent(id, 'health_data', CONSENT_VERSION, now);
    const input = profileInput();
    await store.saveProfile(
      id,
      {
        profile: {
          sex: 'female',
          birthDate: '1990-01-01',
          heightCm: 165,
          weightKg: 70,
          targetWeightKg: null,
          jobActivity: 'sedentary',
          plannedActivities: [],
          requestedGoal: 'maintain',
          goal: 'maintain',
          trainingFocus: 'general_fitness',
          safetyFlags: [],
          injuries: null,
          units: 'metric',
          locale: 'es',
        },
        dietaryPrefs: input.dietaryPrefs,
        targets: null,
        today: TODAY,
      },
      now,
    );
    return id;
  }

  const photo = (mealType: MealType, over: Partial<MealPhotoWrite> = {}): MealPhotoWrite => ({
    id: randomUUID(),
    localDate: TODAY,
    mealType,
    width: 1024,
    height: 768,
    bytes: 3,
    createdAt: now.toISOString(),
    ...over,
  });
  const food = (id: string, mealType: MealType, at: number): MealItem => ({
    id,
    localDate: TODAY,
    mealType,
    foodId: null,
    servingId: null,
    servings: null,
    servingLabel: null,
    grams: null,
    unit: 'g',
    label: 'Lentejas',
    nutrients: { kcal: 300, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null },
    inputMethod: 'quick_add',
    plannedItemId: null,
    recordedAt: minutes(at).toISOString(),
  });
  const meals = async (userId: string) =>
    (await store.listMealPhotos(userId, TODAY, TODAY)).map((p) => p.mealType);

  it('keeps the limits, also with uploads at the same time', async () => {
    const userId = await makeUser();
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => store.addMealPhoto(userId, photo('lunch'), DAY_START)),
    );
    expect(results.filter((r) => r === 'meal_full')).toHaveLength(1);
    const again = (await store.listMealPhotos(userId, TODAY, TODAY))[0]!;
    expect(await store.addMealPhoto(userId, { ...again, bytes: 3 }, DAY_START)).toEqual(again);
    expect(await store.addMealPhoto(await makeUser(), { ...again, bytes: 3 }, DAY_START)).toBe(
      'taken',
    );
    expect(await store.setKeepMealPhotos(userId, true, now)).toBe(true);
    expect(await store.getMealPhotoSettings(userId)).toEqual({ enabled: true, count: 3 });
  }, 60_000);

  it('moves the photos with the last food, and deletes them a day after it', async () => {
    const userId = await makeUser();
    const [a, b] = [randomUUID(), randomUUID()];
    await store.upsertMealItem(userId, food(a, 'lunch', 0));
    await store.upsertMealItem(userId, food(b, 'lunch', 0));
    const kept = photo('lunch');
    await store.addMealPhoto(userId, kept, DAY_START);
    await store.upsertMealItem(userId, food(a, 'dinner', 1));
    expect(await meals(userId)).toEqual(['lunch']);
    await store.upsertMealItem(userId, food(b, 'dinner', 1));
    expect(await meals(userId)).toEqual(['dinner']);

    // The rows are dated back: the sweep of a real night looks at the database's own times. It covers
    // every user, as the cron does, so the asserts look only at this one.
    const path = mealPhotoPath(userId, kept.id);
    const old = new Date(now.getTime() - 50 * 3_600_000);
    await db
      .update(schema.mealPhotos)
      .set({ createdAt: old })
      .where(eq(schema.mealPhotos.id, kept.id));
    const dayAgo = new Date(now.getTime() - 24 * 3_600_000);
    expect(await store.deleteEmptyMealPhotos(dayAgo)).not.toContain(path);
    await store.deleteMealItem(userId, a, minutes(2).toISOString());
    await store.deleteMealItem(userId, b, minutes(2).toISOString());
    expect(await store.deleteEmptyMealPhotos(dayAgo)).not.toContain(path);
    await db.execute(
      sql`update meal_items set deleted_at = ${old.toISOString()}::timestamptz where user_id = ${userId}`,
    );
    expect(await store.deleteEmptyMealPhotos(dayAgo)).toContain(path);
    expect(await meals(userId)).toEqual([]);
  }, 60_000);

  it('moves them once when the last two foods go at the same time', async () => {
    const userId = await makeUser();
    const [a, b] = [randomUUID(), randomUUID()];
    await store.upsertMealItem(userId, food(a, 'lunch', 0));
    await store.upsertMealItem(userId, food(b, 'lunch', 0));
    await store.addMealPhoto(userId, photo('lunch'), DAY_START);
    await Promise.all([
      store.upsertMealItem(userId, food(a, 'dinner', 1)),
      store.upsertMealItem(userId, food(b, 'dinner', 1)),
    ]);
    expect(await meals(userId)).toEqual(['dinner']);

    // A move that fails halfway leaves the food where it was, so sending it again moves both.
    const broken = createDrizzleStore(
      new Proxy(db, {
        get: (target, key) =>
          key === 'transaction'
            ? (run: Parameters<typeof db.transaction>[0]) =>
                target.transaction(async (tx) => {
                  await run(tx);
                  throw new Error('connection lost');
                })
            : Reflect.get(target, key),
      }),
    );
    await store.upsertMealItem(userId, { ...food(b, 'dinner', 2), localDate: '2026-01-02' });
    await expect(broken.upsertMealItem(userId, food(a, 'afternoon_snack', 3))).rejects.toThrow(
      'lost',
    );
    expect(await meals(userId)).toEqual(['dinner']);
    await store.upsertMealItem(userId, food(a, 'afternoon_snack', 3));
    expect(await meals(userId)).toEqual(['afternoon_snack']);
  }, 60_000);

  it('serves a file only with a signed link, and finds the ones without a row', async () => {
    const userId = await makeUser();
    const kept = photo('lunch');
    const path = mealPhotoPath(userId, kept.id);
    const lost = mealPhotoPath(userId, randomUUID());
    const bytes = new Uint8Array([0xff, 0xd8, 0xff]);
    await files.put(path, bytes);
    await files.put(path, bytes);
    await files.put(lost, bytes);
    await store.addMealPhoto(userId, kept, DAY_START);

    const missing = mealPhotoPath(userId, randomUUID());
    const links = await files.sign([path, missing], 60);
    expect([...links.keys()]).toEqual([path]);
    const res = await fetch(links.get(path)!);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    const bucket = `${project.supabaseUrl}/storage/v1/object`;
    expect((await fetch(`${bucket}/public/meal-photos/${path}`)).ok).toBe(false);
    expect((await fetch(`${bucket}/meal-photos/${path}`)).ok).toBe(false);

    expect((await store.listMealPhotoFiles(userId)).sort()).toEqual([path, lost].sort());
    const soon = new Date(Date.now() + 60_000);
    const orphans = await store.listOrphanMealPhotoFiles(soon, 1000);
    expect(orphans).toContain(lost);
    expect(orphans).not.toContain(path);
    expect(
      await store.listOrphanMealPhotoFiles(new Date(now.getTime() - 3_600_000), 1000),
    ).not.toContain(lost);
    await files.remove([path, lost, missing]);
    expect(await store.listMealPhotoFiles(userId)).toEqual([]);
  }, 60_000);
});
