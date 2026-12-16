/**
 * Spec 026 against the real dev database (migration `0025`): the alias's unique key, a publication
 * readable by others only while visible, ratings and saves counted when read (D4), the third report
 * sending a recipe to review in its transaction (AC12), withdrawal (D14), the copy's original (D6), the
 * export and the deletion's cascades (AC16). Opt-in (it creates and deletes real auth users):
 *
 *   pnpm --filter @pt/api test:integration
 *
 * Skipped unless DATABASE_URL, SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * are set. Never point it at production.
 */
import { randomUUID } from 'node:crypto';
import { CONSENT_VERSION } from '@pt/contracts';
import { aliasKey, statusAfterReport } from '@pt/core';
import { createDb, eq, schema } from '@pt/db';
import { afterAll, describe, expect, it } from 'vitest';
import type { PublicationWrite, RecipeWrite } from '../deps';
import { profileInput } from '../test/fakes';
import { createDrizzleStore } from './drizzle-store';
import { createSupabaseAuthAdmin } from './supabase-admin';

const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const { DATABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const enabled = Boolean(supabaseUrl && DATABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!enabled)('community recipes on the dev database (spec 026)', () => {
  const db = enabled ? createDb(DATABASE_URL as string) : (null as never);
  const store = enabled ? createDrizzleStore(db) : (null as never);
  const admin = enabled
    ? createSupabaseAuthAdmin({
        supabaseUrl: supabaseUrl as string,
        serviceRoleKey: SUPABASE_SERVICE_ROLE_KEY as string,
      })
    : (null as never);
  const created: string[] = [];
  const now = new Date();
  const TODAY = now.toISOString().slice(0, 10);
  const suffix = randomUUID().slice(0, 6);

  afterAll(async () => {
    for (const id of created) await admin.deleteUser(id).catch(() => undefined);
    await db?.$client.end();
  });

  async function makeUser(): Promise<string> {
    const base = (supabaseUrl as string).replace(/\/+$/, '');
    const key = SUPABASE_SERVICE_ROLE_KEY as string;
    const res = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email: `s026-${randomUUID()}@example.test`, email_confirm: true }),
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
          sex: input.sex,
          birthDate: input.birthDate,
          heightCm: input.heightCm,
          weightKg: input.weightKg,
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

  async function catalogIds(): Promise<[string, string]> {
    const rows = await db
      .select({ id: schema.foods.id })
      .from(schema.foods)
      .where(eq(schema.foods.origin, 'catalog'))
      .limit(2);
    expect(rows, 'run import:foods').toHaveLength(2);
    return [rows[0]!.id, rows[1]!.id];
  }

  const recipe = (name: string, foodIds: readonly string[], over: Partial<RecipeWrite> = {}) =>
    ({
      name,
      unit: 'g',
      per100g: { kcal: 150, proteinG: 10, carbsG: 10, fatG: 5, fiberG: null },
      servings: [{ id: randomUUID(), labelEs: '1 ración', labelEn: '1 serving', grams: 200 }],
      recipeServings: 1,
      recipeTotal: null,
      ingredients: foodIds.map((foodId, i) => ({
        id: randomUUID(),
        foodId,
        servingId: null,
        servings: null,
        servingLabel: null,
        quantity: 100,
        unit: 'g' as const,
        label: `Ingrediente ${i + 1}`,
        nutrients: { kcal: 150, proteinG: 10, carbsG: 10, fatG: 5, fiberG: null },
      })),
      ...over,
    }) satisfies RecipeWrite;

  const published = (over: Partial<PublicationWrite> = {}): PublicationWrite => ({
    description: 'Rápida',
    steps: '1. Mezclar',
    mealTypes: ['dinner'],
    declaredDiet: null,
    prepMinutes: 10,
    status: 'published',
    removedReason: null,
    removedAt: null,
    withdrawnAt: null,
    publishedAt: now,
    ...over,
  });

  it('keeps the alias unique by its key, and counts, reports and cascades', async () => {
    const [author, reader, second, third] = [
      await makeUser(),
      await makeUser(),
      await makeUser(),
      await makeUser(),
    ];
    const foods = await catalogIds();

    // The alias (AC2, D5).
    const alias = `S026.Ána.${suffix}`;
    expect(await store.setAlias(author, alias, aliasKey(alias), now)).toBe(true);
    expect(await store.setAlias(reader, alias.toUpperCase(), aliasKey(alias), now)).toBe(false);
    expect(await store.getAlias(author)).toEqual({ alias, changedAt: now });

    // A publication, readable by others while visible (AC1, RLS-free API reads).
    const R = randomUUID();
    expect(await store.upsertRecipe(author, R, recipe('Receta S026', foods), now)).not.toBe(
      'not_owner',
    );
    expect(await store.getFoods(reader, [R])).toEqual([]);
    expect(await store.savePublication(reader, R, published(), now)).toBeNull();
    const saved = await store.savePublication(author, R, published(), now);
    expect(saved).toMatchObject({ foodId: R, status: 'published', withdrawnAt: null });
    expect((await store.getFoods(reader, [R])).map((f) => f.id)).toEqual([R]);
    expect(await store.getPublication(reader, R)).toBeNull();
    const [record] = await store.listCommunityRecipes({ foodIds: [R] });
    expect(record).toMatchObject({ authorId: author, alias, rating: { sum: 0, count: 0 } });
    expect(record?.recipe.ingredients).toHaveLength(2);
    expect(
      (await store.listCommunityRecipes({ visible: true })).map((r) => r.publication.foodId),
    ).toContain(R);
    expect(await store.countPublicationsSince(author, new Date(now.getTime() - 1000))).toBe(1);

    // Ratings and saves, counted when read (AC9, D4).
    await store.setRating(reader, { foodId: R }, 4, now);
    await store.setRating(second, { foodId: R }, 2, now);
    await store.setRating(reader, { foodId: R }, 5, now);
    expect(await store.getRatingTotals({ foodId: R })).toEqual({ sum: 7, count: 2 });
    await store.setRating(second, { foodId: R }, null, now);
    expect(await store.getRatingTotals({ foodId: R })).toEqual({ sum: 5, count: 1 });
    const [dish] = await db.select({ id: schema.dishes.id }).from(schema.dishes).limit(1);
    expect(dish, 'run import:dishes').toBeDefined();
    await store.setRating(reader, { dishId: dish!.id }, 3, now);
    expect((await store.listDishRatings()).get(dish!.id)?.count).toBeGreaterThanOrEqual(1);
    expect(await store.listUserRatings(reader)).toEqual(
      expect.arrayContaining([
        { foodId: R, dishId: null, stars: 5 },
        { foodId: null, dishId: dish!.id, stars: 3 },
      ]),
    );
    expect(await store.countRatingsSince(reader, new Date(now.getTime() - 1000))).toBe(2);
    await store.setFavouriteFood(reader, R, true, now);
    expect((await store.countSaves([R])).get(R)).toBe(1);

    // A copy's original (D6).
    const COPY = randomUUID();
    await store.upsertRecipe(
      reader,
      COPY,
      recipe('Copia S026', foods, { basedOnRecipeId: R }),
      now,
    );
    expect(await store.getBasedOnAlias(reader, COPY)).toBe(alias);

    // Reports: the third sends it to review in the same transaction (AC11, AC12).
    const report = { reason: 'spam' as const, note: null };
    expect(await store.addReport(reader, R, report, now, statusAfterReport)).toBe('added');
    expect(await store.addReport(reader, R, report, now, statusAfterReport)).toBe('duplicate');
    expect(await store.listReportedFoodIds(reader)).toEqual([R]);
    await store.addReport(second, R, report, now, statusAfterReport);
    expect((await store.getPublication(author, R))?.status).toBe('published');
    await store.addReport(third, R, report, now, statusAfterReport);
    expect((await store.getPublication(author, R))?.status).toBe('in_review');
    expect(await store.getFoods(reader, [R])).toEqual([]);
    expect(
      (await store.listCommunityRecipes({ visible: true })).map((r) => r.publication.foodId),
    ).not.toContain(R);

    // Withdrawal keeps the row (D14).
    expect(await store.withdrawPublication(author, R, now)).toBe(true);
    expect(await store.withdrawPublication(author, R, now)).toBe(false);
    expect((await store.getPublication(author, R))?.withdrawnAt).toEqual(now);

    // The export (AC16).
    const exported = await store.exportUser(reader);
    expect(exported.community.ratings).toHaveLength(2);
    expect(exported.community.reports).toMatchObject([{ foodId: R, reason: 'spam' }]);
    expect((await store.exportUser(author)).community).toMatchObject({
      alias,
      publications: [{ recipeId: R, status: 'in_review' }],
    });

    // The author's deletion takes the recipe, its ratings and reports; the copy loses its original.
    await admin.deleteUser(author);
    expect(await store.listCommunityRecipes({ foodIds: [R] })).toEqual([]);
    expect(await store.getRatingTotals({ foodId: R })).toEqual({ sum: 0, count: 0 });
    expect(await store.listReportedFoodIds(reader)).toEqual([]);
    expect(await store.getBasedOnAlias(reader, COPY)).toBeNull();
  }, 120_000);
});
