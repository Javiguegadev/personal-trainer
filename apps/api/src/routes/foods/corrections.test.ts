import { AiUnavailableError } from '@pt/ai';
import {
  CONSENT_VERSION,
  MEAL_DRAFT_LIMITS,
  MealCorrectionResponseSchema,
  type MealCorrectionOperation,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { FOOD, NOW, USER_ID, catalogFixture, createTestApp, mealUsage } from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
  t.store.catalog = catalogFixture();
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
});

const EGG_ROW = {
  key: 'draft-1',
  foodId: FOOD.egg,
  portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 1 },
  mention: 'huevo',
  quantityAssumed: false,
  confidence: 'high',
};
const MILK_ROW = {
  key: 'draft-2',
  foodId: FOOD.milk,
  portion: { kind: 'grams', grams: 200 },
  mention: 'leche',
  quantityAssumed: true,
  confidence: 'medium',
};
const BODY = { text: 'eran dos huevos, sin leche', rows: [EGG_ROW, MILK_ROW] };
const correct = (body: unknown = BODY, bearer?: string | null) =>
  t.call('POST', '/me/food-log/drafts/correct', body, bearer);
const usage = () => t.store.rows(USER_ID).aiUsage;

const op = (over: Partial<MealCorrectionOperation>): MealCorrectionOperation => ({
  action: 'set_portion',
  row: 'r1',
  mention: 'dos huevos',
  foodId: null,
  servingId: null,
  servings: null,
  grams: null,
  factor: null,
  estimated: false,
  ...over,
});

describe('POST /me/food-log/drafts/correct (spec 038)', () => {
  it('returns the changes by the key of each row, and records the call (AC13, AC14, AC16)', async () => {
    t.correction.answer = () => ({
      status: 'ok',
      operations: [
        op({ servingId: 'f1s1', servings: 2 }),
        op({ action: 'remove', row: 'r2', mention: 'sin leche' }),
      ],
    });
    const res = await correct();
    expect(res.status).toBe(200);
    const body = MealCorrectionResponseSchema.parse(await res.json());
    expect(body).toMatchObject({
      status: 'ok',
      changes: [
        {
          kind: 'update',
          key: 'draft-1',
          item: { portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 2 } },
        },
        { kind: 'remove', key: 'draft-2' },
      ],
      unresolved: [],
    });
    expect(usage()).toMatchObject([{ feature: 'meal_correction', status: 'ok' }]);
  });

  it('shows the model refs, names and portions, never our ids or keys (AC17)', async () => {
    t.correction.answer = () => ({ status: 'no_change', operations: [] });
    expect(await (await correct()).json()).toEqual({ status: 'no_change' });
    const [call] = t.correction.calls;
    expect(call?.text).toBe(BODY.text);
    expect(call?.rows).not.toContain(FOOD.egg);
    expect(call?.rows).not.toContain('draft-1');
    expect((JSON.parse(call?.rows ?? '[]') as unknown[])[0]).toEqual({
      row: 'r1',
      food: 'f1',
      name: 'Huevo',
      now: '1 huevo mediano (55 g)',
      unit: 'g',
      servings: [
        { ref: 'f1s1', label: '1 huevo mediano', grams: 55 },
        { ref: 'f1s2', label: '1 huevo grande', grams: 65 },
      ],
    });
  });

  it('swaps for a food of the search, and lists one the search never showed as not found', async () => {
    t.correction.searches = [['leche de cabra']];
    t.correction.answer = (results) => ({
      status: 'ok',
      operations: [
        op({
          action: 'swap',
          row: 'r2',
          mention: 'leche de cabra',
          foodId: results[0]?.results[0]?.foods.find((f) => f.name === 'Leche de cabra')?.ref ?? '',
        }),
        op({ action: 'add', row: null, mention: 'gofio', foodId: 'f99' }),
      ],
    });
    const body = MealCorrectionResponseSchema.parse(await (await correct()).json());
    expect(body).toMatchObject({
      status: 'ok',
      changes: [{ kind: 'update', key: 'draft-2', item: { food: { id: FOOD.goatMilk } } }],
      unresolved: [{ mention: 'gofio', replaces: null }],
    });
  });

  it('refuses a food the user cannot see, a serving of another food and repeated keys', async () => {
    const unknown = { ...EGG_ROW, foodId: '00000000-0000-4000-8000-0000000000ff' };
    expect((await correct({ ...BODY, rows: [unknown] })).status).toBe(400);
    const wrongServing = { ...EGG_ROW, foodId: FOOD.milk };
    expect((await correct({ ...BODY, rows: [wrongServing] })).status).toBe(400);
    expect((await correct({ ...BODY, rows: [EGG_ROW, EGG_ROW] })).status).toBe(400);
    expect(t.correction.calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it('answers 503 when the model fails and 429 after the daily cap (AC15, AC16)', async () => {
    t.correction.answer = new AiUnavailableError(
      'error',
      mealUsage('meal_correction', 'error'),
      'x',
    );
    expect((await correct()).status).toBe(503);
    expect(usage()).toMatchObject([{ feature: 'meal_correction', status: 'error' }]);
    for (let i = 0; i < MEAL_DRAFT_LIMITS.correctionsPerDay; i++) {
      await t.store.recordAiUsage(USER_ID, mealUsage('meal_correction'), NOW);
    }
    const capped = await correct();
    expect(capped.status).toBe(429);
    expect(await capped.json()).toMatchObject({ code: 'ai_cap_reached' });
  });

  it('needs a session and the consent', async () => {
    expect((await correct(BODY, null)).status).toBe(401);
    const fresh = await createTestApp();
    expect((await fresh.call('POST', '/me/food-log/drafts/correct', BODY)).status).toBe(403);
  });
});
