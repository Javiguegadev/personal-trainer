import { AiUnavailableError } from '@pt/ai';
import {
  AiJobRunningResponseSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
  CONSENT_VERSION,
  MeResponseSchema,
  MealPlanAiResultSchema,
  MealPlanAiSafetyResponseSchema,
  MealPlanAiSliceSchema,
  type DishVariant,
  type EuAllergen,
  type MealPlanAiOutput,
  type MealPlanAiSlice,
  type MealType,
  type RecipeIngredient,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { CatalogFood, StoredDish } from '../../deps';
import {
  FOOD,
  TODAY,
  USER_ID,
  catalogFixture,
  createTestApp,
  mealPlanUsage,
  profileInput,
  type TestAppOptions,
} from '../../test/fakes';

/** `POST /me/meal-plans/ai` (spec 025 part c) and the `meal_plan` job it starts (spec 028). */

const EMAIL = 'ana@example.com';
const DAYS = ['2026-11-12', '2026-11-13'];
const REQUEST_ID = 'c0000000-0000-4000-8000-000000000001';

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

// ── A small dish catalog of the fixture's egg, milk and bread ────────────────────────────────────

let next = 1;
const id = (prefix: string) => `${prefix}-0000-4000-8000-${String(next++).padStart(12, '0')}`;

function mealPlanDishes(): { foods: CatalogFood[]; dishes: StoredDish[] } {
  const catalog = new Map(catalogFixture().map((f) => [f.id, f]));
  const foods: CatalogFood[] = [];
  const dish = (
    name: string,
    mealTypes: MealType[],
    parts: [foodId: string, grams: number][],
    allergens: EuAllergen[],
    variant: DishVariant = 'balanced',
  ): StoredDish => {
    const ingredients: RecipeIngredient[] = parts.map(([foodId, grams]) => {
      const food = catalog.get(foodId)!;
      const per = (value: number | null) => ((value ?? 0) * grams) / 100;
      return {
        id: id('d3000000'),
        foodId,
        servingId: null,
        servings: null,
        servingLabel: null,
        quantity: grams,
        unit: 'g',
        label: food.nameEs,
        nutrients: {
          kcal: per(food.per100g.kcal),
          proteinG: per(food.per100g.proteinG),
          carbsG: per(food.per100g.carbsG),
          fatG: per(food.per100g.fatG),
          fiberG: null,
        },
      };
    });
    const grams = parts.reduce((n, [, g]) => n + g, 0);
    const sum = (pick: (i: RecipeIngredient) => number) =>
      (ingredients.reduce((n, i) => n + pick(i), 0) * 100) / grams;
    const foodId = id('d4000000');
    foods.push({
      ...catalog.get(FOOD.bread)!,
      id: foodId,
      key: `dish-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`,
      source: 'pt-dishes',
      nameEs: name,
      nameEn: name,
      synonymsEs: [],
      popularity: 5,
      per100g: {
        kcal: sum((i) => i.nutrients.kcal),
        proteinG: sum((i) => i.nutrients.proteinG),
        carbsG: sum((i) => i.nutrients.carbsG),
        fatG: sum((i) => i.nutrients.fatG),
        fiberG: null,
      },
      servings: [{ id: id('d5000000'), labelEs: '1 ración', labelEn: '1 serving', grams }],
      origin: 'dish',
      allergens,
      recipe: { servings: 1, total: null, ingredients: ingredients.length },
    });
    return {
      id: id('d6000000'),
      key: name.toLowerCase().replace(/[^a-z]+/g, '-'),
      nameEs: name,
      nameEn: name,
      stepsEs: ['Paso'],
      stepsEn: ['Step'],
      mealTypes,
      diets: ['omnivore', 'pescatarian', 'vegetarian'],
      allergens,
      prepMinutes: 15,
      pregnancyAvoid: false,
      variants: [{ variant, foodId, ingredients }],
    };
  };
  const egg: EuAllergen[] = ['en:eggs', 'en:gluten'];
  const milk: EuAllergen[] = ['en:milk', 'en:gluten'];
  const dishes = [
    dish(
      'Tostadas con leche',
      ['breakfast'],
      [
        [FOOD.bread, 80],
        [FOOD.milk, 250],
      ],
      milk,
    ),
    dish(
      'Huevos con pan',
      ['breakfast'],
      [
        [FOOD.egg, 110],
        [FOOD.bread, 60],
      ],
      egg,
    ),
    dish(
      'Tortilla con pan',
      ['lunch', 'dinner'],
      [
        [FOOD.egg, 180],
        [FOOD.bread, 100],
      ],
      egg,
    ),
    dish(
      'Revuelto con pan',
      ['lunch', 'dinner'],
      [
        [FOOD.egg, 160],
        [FOOD.bread, 120],
      ],
      egg,
    ),
    dish(
      'Migas con huevo',
      ['lunch', 'dinner'],
      [
        [FOOD.bread, 150],
        [FOOD.egg, 60],
      ],
      egg,
    ),
    dish(
      'Pan con huevo duro',
      ['lunch', 'dinner'],
      [
        [FOOD.egg, 120],
        [FOOD.bread, 130],
      ],
      egg,
    ),
    dish(
      'Leche con pan',
      ['afternoon_snack'],
      [
        [FOOD.milk, 250],
        [FOOD.bread, 40],
      ],
      milk,
    ),
    dish(
      'Pan con huevo',
      ['afternoon_snack'],
      [
        [FOOD.bread, 50],
        [FOOD.egg, 50],
      ],
      egg,
    ),
  ];
  return { foods, dishes };
}

// ── Setup ─────────────────────────────────────────────────────────────────────────────────────────

/** A consented user with a profile, on the lab list unless `lab: false`, and the dish catalog. */
async function setup(
  options: TestAppOptions & { lab?: boolean; profile?: Parameters<typeof profileInput>[0] } = {},
) {
  const t = await createTestApp(options);
  t.store.invites.add(EMAIL);
  if (options.lab !== false) t.store.labInvites.add(EMAIL);
  const { foods, dishes } = mealPlanDishes();
  t.store.catalog = [...catalogFixture(), ...foods];
  t.store.dishes = dishes;
  expect(
    (await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION })).status,
  ).toBe(204);
  const res = await t.call('PUT', '/me/profile', profileInput(options.profile));
  expect(res.status).toBe(200);
  // The fake token carries no email: sign one with the lab email.
  return { ...t, labToken: await t.tokens.sign({ email: EMAIL }) };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const body = (over: object = {}) => ({
  days: DAYS,
  mealsPerDay: 4,
  maxPrepMinutes: null,
  useOwnRecipes: false,
  seed: 0,
  preference: 'cenas rápidas',
  locale: 'es',
  localDate: TODAY,
  clientRequestId: REQUEST_ID,
  ...over,
});

const start = (t: Setup, over: object = {}, bearer: string | null = t.labToken) =>
  t.call('POST', '/me/meal-plans/ai', body(over), bearer);

/** The model's answer: a different dish for each meal of a day (lunch and dinner too), a reason a day. */
function firstPicks(slice: MealPlanAiSlice): MealPlanAiOutput {
  return {
    days: slice.days.map((day) => ({
      date: day.date,
      reason: 'Platos con el huevo y el pan que sueles comer',
      meals: day.meals.map((m, meal) => {
        const dishes = slice.dishes.filter((d) => d.mealTypes.includes(m.mealType));
        const index = (slice.days.indexOf(day) + meal) % dishes.length;
        return { mealType: m.mealType, ref: dishes[index]?.variants[0]?.ref ?? 'none' };
      }),
    })),
  };
}

async function jobOf(t: Setup, jobId: string) {
  const res = await t.call('GET', `/me/ai-jobs/${jobId}`, undefined, t.labToken);
  expect(res.status).toBe(200);
  return AiJobStartResponseSchema.parse(await res.json()).job;
}

// ── Tests ─────────────────────────────────────────────────────────────────────────────────────────

describe('POST /me/meal-plans/ai (spec 025 AC10–AC12)', () => {
  it('answers 202 with the job; the model sees the minimal slice; core gives the result', async () => {
    const t = await setup();
    t.mealPlan.answer = firstPicks;
    const res = await start(t);
    expect(res.status).toBe(202);
    const { job } = AiJobStartResponseSchema.parse(await res.json());
    expect(job).toMatchObject({ kind: 'meal_plan', status: 'running', step: 'reading' });
    await t.settle();

    // AC10: what the model saw is the stored snapshot, without personal data.
    const [call] = t.mealPlan.calls;
    const slice = MealPlanAiSliceSchema.parse(call?.slice);
    expect(slice.preference).toBe('cenas rápidas');
    expect(slice.days.map((d) => d.date)).toEqual(DAYS);
    const text = JSON.stringify(slice);
    expect(text).not.toMatch(/ana@example|1991|"weightKg"|"birthDate"|"allergies"|"sex"/);
    const stored = t.store.aiJobs.jobs[0];
    expect(stored?.snapshot).toEqual(slice);
    expect(stored?.input).toMatchObject({ days: DAYS, preference: 'cenas rápidas' });
    expect(stored?.input).not.toHaveProperty('clientRequestId');

    // AC11: the result is the plan core computed from the picks.
    const done = await jobOf(t, job.id);
    expect(done).toMatchObject({ status: 'succeeded', step: null, failure: null });
    const result = MealPlanAiResultSchema.parse(done.result);
    expect(result.replaced).toBe(0);
    expect(result.plan.days.map((d) => d.localDate)).toEqual(DAYS);
    for (const day of result.plan.days) expect(day.slots).toHaveLength(4);
    expect(result.reasons.map((r) => r.text)).toEqual([
      'Platos con el huevo y el pan que sueles comer',
      'Platos con el huevo y el pan que sueles comer',
    ]);

    // AC12: the call is recorded as meal_plan with its job.
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([
      { feature: 'meal_plan', status: 'ok', jobId: job.id },
    ]);
  });

  it('replaces the picks core refuses with the free plan’s (AC11)', async () => {
    const t = await setup({
      profile: {
        dietaryPrefs: {
          dietType: 'omnivore',
          allergies: ['lactosa'],
          dislikes: [],
          restrictions: [],
        },
      },
    });
    t.mealPlan.answer = (slice) => {
      const picked = firstPicks(slice);
      // One unknown ref a day: 2 of 8 picks.
      for (const day of picked.days) day.meals[0] = { ...day.meals[0]!, ref: 'd99b' };
      return picked;
    };
    const res = await start(t);
    const { job } = AiJobStartResponseSchema.parse(await res.json());
    await t.settle();
    const slice = MealPlanAiSliceSchema.parse(t.mealPlan.calls[0]?.slice);
    expect(slice.dishes.map((d) => d.name)).not.toContain('Tostadas con leche');
    expect(slice.dishes.map((d) => d.name)).not.toContain('Leche con pan');
    const result = MealPlanAiResultSchema.parse((await jobOf(t, job.id)).result);
    expect(result.replaced).toBeGreaterThanOrEqual(2);
    // A changed day's reason may speak of the dish that left (D38).
    expect(result.reasons).toEqual([]);
    const names = result.plan.days.flatMap((d) => d.slots.map((s) => s.label));
    expect(names).not.toContain('Tostadas con leche');
    expect(names).not.toContain('Leche con pan');
  });

  it('fails with invalid_output when most picks are unusable: the app shows the free plan (D38)', async () => {
    const t = await setup();
    t.mealPlan.answer = (slice) => ({
      days: slice.days.map((day) => ({
        date: day.date,
        reason: 'Platos variados',
        meals: day.meals.map((m) => ({ mealType: m.mealType, ref: 'd99b' })),
      })),
    });
    const { job } = AiJobStartResponseSchema.parse(await (await start(t)).json());
    await t.settle();
    expect(await jobOf(t, job.id)).toMatchObject({ status: 'failed', failure: 'invalid_output' });
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([{ feature: 'meal_plan', status: 'ok' }]);
  });

  it('gives the model the food and routine memories, and no rule changes (spec 032 AC14, AC16)', async () => {
    const t = await setup();
    t.mealPlan.answer = firstPicks;
    await start(t);
    await t.settle();
    t.store.memory.remember(USER_ID, [
      { category: 'food', text: 'Te encantan los huevos con pan' },
      { category: 'training', text: 'Prefieres mancuernas' },
    ]);
    await start(t, { clientRequestId: 'c0000000-0000-4000-8000-0000000000fe' });
    await t.settle();
    const [before, after] = t.mealPlan.calls.map((c) => MealPlanAiSliceSchema.parse(c.slice));
    expect(before?.memories).toEqual([]);
    expect(after).toEqual({
      ...before,
      memories: [{ category: 'food', text: 'Te encantan los huevos con pan' }],
    });
  });

  it('applies an allergy the preference names, and says so in the result (D33, D36)', async () => {
    const t = await setup();
    t.mealPlan.answer = firstPicks;
    const res = await start(t, { preference: 'tengo alergia al huevo; solo 1200 kcal' });
    const { job } = AiJobStartResponseSchema.parse(await res.json());
    await t.settle();
    const slice = MealPlanAiSliceSchema.parse(t.mealPlan.calls[0]?.slice);
    expect(slice.dishes.map((d) => d.name).sort()).toEqual(['Leche con pan', 'Tostadas con leche']);
    const result = MealPlanAiResultSchema.parse((await jobOf(t, job.id)).result);
    expect(result.preferenceRules).toEqual({ allergies: ['huevo'], dietType: null });
    expect(result.restrictionAsked).toBe(true);
    const names = result.plan.days.flatMap((d) => d.slots.map((s) => s.label));
    expect(names.every((n) => n === 'Leche con pan' || n === 'Tostadas con leche')).toBe(true);
  });

  it('fails the job with ai_unavailable and records the failed call (AC12)', async () => {
    const t = await setup();
    t.mealPlan.answer = new AiUnavailableError(
      'error',
      mealPlanUsage('error'),
      'meal_plan: time-out',
    );
    const { job } = AiJobStartResponseSchema.parse(await (await start(t)).json());
    await t.settle();
    expect(await jobOf(t, job.id)).toMatchObject({ status: 'failed', failure: 'ai_unavailable' });
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([
      { feature: 'meal_plan', status: 'error', jobId: job.id },
    ]);
  });

  it('fails the job with invalid_output when the answer is not the schema (AC12)', async () => {
    const t = await setup();
    t.mealPlan.answer = new AiUnavailableError(
      'invalid_output',
      mealPlanUsage('invalid_output'),
      'meal_plan: the output does not match the schema',
    );
    const { job } = AiJobStartResponseSchema.parse(await (await start(t)).json());
    await t.settle();
    expect(await jobOf(t, job.id)).toMatchObject({ status: 'failed', failure: 'invalid_output' });
  });

  it('fails with budget past 75 % of the day’s budget, without a model call or a use (AC12)', async () => {
    const t = await setup({ aiDailyBudgetUsd: 1 });
    t.store.rows(USER_ID).aiUsage.push({
      ...mealPlanUsage(),
      costUsd: 0.8,
      createdAt: new Date('2026-11-11T09:00:00Z').toISOString(),
    });
    t.mealPlan.answer = firstPicks;
    const { job } = AiJobStartResponseSchema.parse(await (await start(t)).json());
    await t.settle();
    expect(await jobOf(t, job.id)).toMatchObject({ status: 'failed', failure: 'budget' });
    expect(t.mealPlan.calls).toEqual([]);
  });

  it('gives the same job to a retry with the same request id', async () => {
    const t = await setup();
    t.mealPlan.answer = firstPicks;
    const first = AiJobStartResponseSchema.parse(await (await start(t)).json()).job;
    await t.settle();
    const res = await start(t);
    expect(res.status).toBe(202);
    expect(AiJobStartResponseSchema.parse(await res.json()).job.id).toBe(first.id);
    expect(t.store.aiJobs.jobs).toHaveLength(1);
    expect(t.mealPlan.calls).toHaveLength(1);
  });

  it('answers 409 job_running with the running job to a second start (spec 028 AC2)', async () => {
    const t = await setup();
    let release: () => void = () => undefined;
    t.deps.chooseMealPlan = async (input) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { output: firstPicks(input.slice), usage: mealPlanUsage() };
    };
    const first = AiJobStartResponseSchema.parse(await (await start(t)).json()).job;
    const res = await start(t, { clientRequestId: 'c0000000-0000-4000-8000-000000000002' });
    expect(res.status).toBe(409);
    const running = AiJobRunningResponseSchema.parse(await res.json());
    expect(running).toMatchObject({ code: 'job_running', job: { id: first.id } });
    release();
    await t.settle();
  });

  it('answers 429 ai_cap_reached once the day’s AI menus are used (beta_premium: 1)', async () => {
    const t = await setup({ lab: false, premiumAiAccess: 'beta' });
    t.mealPlan.answer = firstPicks;
    expect((await start(t)).status).toBe(202);
    await t.settle();
    const res = await start(t, { clientRequestId: 'c0000000-0000-4000-8000-000000000003' });
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('ai_cap_reached');
  });

  it('gives the safety reply to a preference with a safety term: no job, no use (spec 021 D8)', async () => {
    const t = await setup();
    t.mealPlan.answer = firstPicks;
    const res = await start(t, { preference: 'menús para vomitar después de cenar a propósito' });
    expect(res.status).toBe(200);
    expect(MealPlanAiSafetyResponseSchema.parse(await res.json())).toEqual({
      status: 'safety',
      kind: 'support',
      flagsChanged: true,
    });
    expect(t.store.aiJobs.jobs).toEqual([]);
    expect(t.mealPlan.calls).toEqual([]);
    const me = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(me.profile?.safetyFlags).toContain('ed_soft_stop');
    // Then menus are not offered (AC14).
    const again = await start(t, { preference: '' });
    expect(again.status).toBe(403);
    expect((await errorOf(again)).code).toBe('menus_unavailable');
  });

  it('answers 403 menus_unavailable in pregnancy (AC15)', async () => {
    const t = await setup({ profile: { healthFlags: ['pregnancy'] } });
    const res = await start(t);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('menus_unavailable');
    expect(t.store.aiJobs.jobs).toEqual([]);
  });

  it('answers 403 not_entitled on a plan without AI menus, before anything else', async () => {
    const t = await setup({ lab: false });
    const res = await start(t, { preference: 'menús para vomitar después de cenar a propósito' });
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('not_entitled');
  });

  it('answers 400 to a day out of the plan horizon or a long preference', async () => {
    const t = await setup();
    for (const over of [{ days: ['2026-11-10'] }, { preference: 'a'.repeat(201) }]) {
      const res = await start(t, over);
      expect(res.status).toBe(400);
      expect((await errorOf(res)).code).toBe('validation_error');
    }
  });

  it('answers 401 without a session and 403 without the consent', async () => {
    const t = await setup();
    expect((await start(t, {}, null)).status).toBe(401);
    const fresh = await createTestApp();
    const res = await fresh.call('POST', '/me/meal-plans/ai', body());
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});
