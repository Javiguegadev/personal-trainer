import {
  ApiErrorSchema,
  CONSENT_VERSION,
  ExportResponseSchema,
  WaterDayResponseSchema,
  WaterEntrySaveResponseSchema,
  type WaterEntryUpsertRequest,
  type Workout,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FOOD,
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
  t = await createTestApp();
  t.store.catalog = catalogFixture();
});

const ENTRY = 'a0000000-0000-4000-8000-000000000001';
const ENTRY_2 = 'a0000000-0000-4000-8000-000000000002';
const MEAL_ITEM = '50000000-0000-4000-8000-000000000001';

/** Device time `seconds` after the server clock of the tests. */
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

const entry = (over: Partial<WaterEntryUpsertRequest> = {}): WaterEntryUpsertRequest => ({
  localDate: TODAY,
  ml: 250,
  drankAt: at(0),
  recordedAt: at(60),
  today: TODAY,
  ...over,
});

async function consent(token?: string) {
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION }, token);
}

/** A 70 kg woman with a sedentary job: 1.6 × 70 / 60 = 1.87 → 1.9 L. */
async function withProfile(over: Parameters<typeof profileInput>[0] = {}) {
  await consent();
  const res = await t.call('PUT', '/me/profile', profileInput(over));
  expect(res.status).toBe(200);
}

async function day(date = TODAY) {
  const res = await t.call('GET', `/me/water?date=${date}&today=${TODAY}`);
  expect(res.status).toBe(200);
  return WaterDayResponseSchema.parse(await res.json());
}

async function put(id: string, body: unknown, status = 200, token?: string) {
  const res = await t.call('PUT', `/me/water/${id}`, body, token);
  expect(res.status).toBe(status);
  return res;
}

const saved = async (res: Response) => WaterEntrySaveResponseSchema.parse(await res.json()).entry;

async function remove(id: string, recordedAt: string) {
  const res = await t.call(
    'DELETE',
    `/me/water/${id}?recordedAt=${encodeURIComponent(recordedAt)}&today=${TODAY}`,
  );
  expect(res.status).toBe(200);
  return saved(res);
}

const ROUTES = [
  ['GET', `/me/water?date=${TODAY}&today=${TODAY}`, undefined],
  ['PUT', `/me/water/${ENTRY}`, entry()],
  [
    'DELETE',
    `/me/water/${ENTRY}?recordedAt=${encodeURIComponent(at(0))}&today=${TODAY}`,
    undefined,
  ],
  ['PUT', `/me/water/days/${TODAY}`, { hotDay: true, recordedAt: at(0), today: TODAY }],
  ['PUT', '/me/water/target', { ml: 2000 }],
] as const;

describe('water: auth and consent (spec 023 AC13)', () => {
  it.each(ROUTES)('%s %s without a token → 401', async (method, path, payload) => {
    const res = await t.call(method, path, payload, null);
    expect(res.status).toBe(401);
    expect((await errorOf(res)).code).toBe('unauthorized');
  });

  it.each(ROUTES)('%s %s without consent → 403', async (method, path, payload) => {
    const res = await t.call(method, path, payload);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});

describe('GET /me/water (spec 023 AC1, AC3, AC7)', () => {
  it('needs a profile', async () => {
    await consent();
    const res = await t.call('GET', `/me/water?date=${TODAY}&today=${TODAY}`);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ profile: 'required' });
  });

  it('computes the day with its parts, and lists 7 days ending on it', async () => {
    await withProfile();
    const water = await day();
    expect(water.target).toEqual({
      source: 'computed',
      ml: 1900,
      parts: [{ kind: 'base', ml: 1900 }],
      noTargetReason: null,
      formulaVersion: 'water-v1',
    });
    expect(water).toMatchObject({ hotDay: false, entries: [], foodDrinks: [], totalMl: 0 });
    expect(water.week.map((d) => d.localDate)).toEqual(
      Array.from({ length: 7 }, (_, i) => addDays(TODAY, i - 6)),
    );
    expect(water.week.every((d) => d.targetMl === 1900 && d.totalMl === 0)).toBe(true);
  });

  it('adds the day’s logged training and a physical job on a work day', async () => {
    await withProfile({ jobActivity: 'physical' });
    const rows = t.store.rows(USER_ID);
    // 2026-11-11 is a Wednesday.
    rows.profile!.week = {
      workPattern: 'fixed',
      workBlocks: [{ weekday: 3, startMinute: 480, endMinute: 960 }],
      dayStartMinute: 0,
    };
    rows.workouts.push({
      id: 'b0000000-0000-4000-8000-000000000001',
      localDate: TODAY,
      kind: 'cardio',
      activity: 'running',
      name: null,
      startedAt: at(-3600),
      minutes: 60,
      sessionRpe: 9,
      inputMethod: 'activity',
      programSessionId: null,
      plannedWorkoutId: null,
      importPlatform: null,
      originName: null,
      exercises: [],
      recordedAt: at(-3600),
      deleted: false,
    } satisfies Workout & { deleted: boolean });
    const water = await day();
    // 1.87 + 0.75 + 0.3 = 2.92 → 2.9 L.
    expect(water.target.ml).toBe(2900);
    expect(water.target.parts).toEqual([
      { kind: 'base', ml: 1800 },
      { kind: 'training', ml: 800, minutes: 60, intensity: 'hard' },
      { kind: 'job', ml: 300 },
    ]);
    expect(water.targetInput).toMatchObject({ physicalWorkDay: true, training: [{ minutes: 60 }] });
    // Not a work day, and no training: the base only.
    expect((await day(addDays(TODAY, -3))).target.ml).toBe(1900);
  });

  it('gives no number with medical_condition until the user sets their own (AC3)', async () => {
    await withProfile();
    t.store.rows(USER_ID).profile!.safetyFlags.push('medical_condition');
    expect((await day()).target).toMatchObject({
      source: 'none',
      ml: null,
      noTargetReason: 'medical_condition',
    });
    expect((await t.call('PUT', '/me/water/target', { ml: 2200 })).status).toBe(200);
    expect((await day()).target).toMatchObject({ source: 'custom', ml: 2200, parts: [] });
  });

  it('refuses a future day and one more than a year back (AC12)', async () => {
    await withProfile();
    for (const [date, reason] of [
      [addDays(TODAY, 1), 'in_future'],
      [addDays(TODAY, -367), 'too_old'],
    ] as const) {
      const res = await t.call('GET', `/me/water?date=${date}&today=${TODAY}`);
      expect(res.status).toBe(400);
      expect((await errorOf(res)).fields).toEqual({ date: reason });
    }
  });
});

describe('PUT and DELETE /me/water/{id} (spec 023 AC5, AC8, AC10, AC12)', () => {
  beforeEach(() => withProfile());

  it('stores an entry and counts it', async () => {
    const stored = await saved(await put(ENTRY, entry()));
    expect(stored).toEqual({
      id: ENTRY,
      localDate: TODAY,
      ml: 250,
      drankAt: at(0),
      recordedAt: at(60),
    });
    await put(ENTRY_2, entry({ ml: 500, drankAt: at(30) }));
    const water = await day();
    expect(water.entries.map((e) => e.id)).toEqual([ENTRY, ENTRY_2]);
    expect(water.totalMl).toBe(750);
    expect(water.week.at(-1)).toEqual({ localDate: TODAY, totalMl: 750, targetMl: 1900 });
  });

  it('lets the later recordedAt win, and a delete is a tombstone (AC8)', async () => {
    await put(ENTRY, entry({ ml: 500, recordedAt: at(120) }));
    // An older write arriving later loses, and the answer carries the newer entry.
    expect((await saved(await put(ENTRY, entry({ ml: 250, recordedAt: at(60) }))))?.ml).toBe(500);
    expect(await remove(ENTRY, at(180))).toBeNull();
    // A write older than the delete does not bring it back; a newer one does.
    expect(await saved(await put(ENTRY, entry({ recordedAt: at(150) })))).toBeNull();
    expect((await day()).entries).toEqual([]);
    expect((await saved(await put(ENTRY, entry({ recordedAt: at(240) }))))?.ml).toBe(250);
  });

  it('keeps a delete older than the last write from removing it', async () => {
    await put(ENTRY, entry({ recordedAt: at(120) }));
    expect((await remove(ENTRY, at(60)))?.id).toBe(ENTRY);
  });

  it('never touches another user’s entry', async () => {
    await put(ENTRY, entry({ ml: 500 }));
    const other = await t.tokens.sign({ sub: OTHER_USER_ID });
    await consent(other);
    const res = await put(ENTRY, entry({ ml: 250, recordedAt: at(600) }), 200, other);
    expect(await saved(res)).toBeNull();
    expect((await day()).entries.map((e) => e.ml)).toEqual([500]);
  });

  it('refuses an amount outside 10–2000 ml with the field', async () => {
    for (const ml of [5, 2001]) {
      const res = await put(ENTRY, entry({ ml }), 400);
      expect((await errorOf(res)).fields).toHaveProperty('ml');
    }
  });

  it('refuses a future day, a day more than a year back and a clock ahead', async () => {
    for (const [over, fields] of [
      [{ localDate: addDays(TODAY, 1) }, { localDate: 'in_future' }],
      [{ localDate: addDays(TODAY, -367) }, { localDate: 'too_old' }],
      [{ recordedAt: at(3 * 86_400) }, { recordedAt: 'in_future' }],
    ] as const) {
      const res = await put(ENTRY, entry(over), 400);
      expect((await errorOf(res)).fields).toEqual(fields);
    }
  });

  it('refuses an entry that takes the day above 10 L, food-log drinks included (AC10)', async () => {
    for (let i = 0; i < 4; i++) {
      await put(`a0000000-0000-4000-8000-00000000010${i}`, entry({ ml: 2000 }));
    }
    // A 1.5 L cola in the food log: 9.5 L counted.
    const cola = await t.call('PUT', `/me/food-log/items/${MEAL_ITEM}`, {
      kind: 'food',
      foodId: FOOD.cola,
      portion: { kind: 'grams', grams: 1500 },
      inputMethod: 'search',
      localDate: TODAY,
      mealType: 'lunch',
      recordedAt: at(60),
      today: TODAY,
      locale: 'es',
    });
    expect(cola.status).toBe(200);
    const res = await put(ENTRY, entry({ ml: 600 }), 400);
    expect((await errorOf(res)).fields).toEqual({ ml: 'day_limit' });
    await put(ENTRY, entry({ ml: 500 }));
    // Replacing an entry counts it once.
    await put(ENTRY, entry({ ml: 500, recordedAt: at(90) }));
  });
});

describe('the drinks of the food log (spec 023 AC6, D7)', () => {
  beforeEach(() => withProfile());

  const logCola = (id: string, grams: number) =>
    t.call('PUT', `/me/food-log/items/${id}`, {
      kind: 'food',
      foodId: FOOD.cola,
      portion: { kind: 'grams', grams },
      inputMethod: 'search',
      localDate: TODAY,
      mealType: 'lunch',
      recordedAt: at(60),
      today: TODAY,
      locale: 'es',
    });

  it('counts a drink in ml on its own line, and not once the item is deleted', async () => {
    expect((await logCola(MEAL_ITEM, 330)).status).toBe(200);
    await put(ENTRY, entry());
    const water = await day();
    expect(water.foodDrinks).toEqual([
      { mealItemId: MEAL_ITEM, mealType: 'lunch', label: expect.any(String), ml: 330 },
    ]);
    expect(water).toMatchObject({ foodLogMl: 330, totalMl: 580 });
    const deleted = await t.call(
      'DELETE',
      `/me/food-log/items/${MEAL_ITEM}?recordedAt=${encodeURIComponent(at(120))}`,
    );
    expect(deleted.status).toBe(200);
    expect(await day()).toMatchObject({ foodDrinks: [], foodLogMl: 0, totalMl: 250 });
  });

  it('leaves an alcoholic drink out', async () => {
    t.store.alcoholicFoodIds.add(FOOD.cola);
    await logCola(MEAL_ITEM, 330);
    expect((await day()).foodDrinks).toEqual([]);
  });

  it('leaves out an own food in ml marked "Contiene alcohol", and counts it unmarked', async () => {
    const OWN = 'c0000000-0000-4000-8000-000000000001';
    const own = (containsAlcohol: boolean) =>
      t.call('PUT', `/me/foods/${OWN}`, {
        name: 'Vino de la casa',
        brand: null,
        unit: 'ml',
        per100g: { kcal: 83, proteinG: 0.1, carbsG: 2.6, fatG: 0, fiberG: null },
        serving: null,
        barcode: null,
        origin: 'manual',
        containsAlcohol,
      });
    const saved = await own(true);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ containsAlcohol: true });
    const logged = await t.call('PUT', `/me/food-log/items/${MEAL_ITEM}`, {
      kind: 'food',
      foodId: OWN,
      portion: { kind: 'grams', grams: 150 },
      inputMethod: 'custom',
      localDate: TODAY,
      mealType: 'dinner',
      recordedAt: at(60),
      today: TODAY,
      locale: 'es',
    });
    expect(logged.status).toBe(200);
    expect((await day()).foodDrinks).toEqual([]);
    await own(false);
    expect((await day()).foodLogMl).toBe(150);
  });

  it('never counts a food in grams', async () => {
    const egg = await t.call('PUT', `/me/food-log/items/${MEAL_ITEM}`, {
      kind: 'food',
      foodId: FOOD.egg,
      portion: { kind: 'grams', grams: 120 },
      inputMethod: 'search',
      localDate: TODAY,
      mealType: 'breakfast',
      recordedAt: at(60),
      today: TODAY,
      locale: 'es',
    });
    expect(egg.status).toBe(200);
    expect((await day()).foodDrinks).toEqual([]);
  });
});

describe('PUT /me/water/days/{date} (spec 023 AC4, D10)', () => {
  beforeEach(() => withProfile());

  const hot = (hotDay: boolean, seconds: number, date = TODAY) =>
    t.call('PUT', `/me/water/days/${date}`, { hotDay, recordedAt: at(seconds), today: TODAY });

  it('adds 0.5 L to that day only, and taking it off removes it', async () => {
    expect(await (await hot(true, 60)).json()).toEqual({ hotDay: true });
    const water = await day();
    expect(water.hotDay).toBe(true);
    expect(water.target.ml).toBe(2400);
    expect(water.target.parts).toContainEqual({ kind: 'hot_day', ml: 500 });
    expect(water.week.at(-2)?.targetMl).toBe(1900);
    await hot(false, 120);
    expect((await day()).target.ml).toBe(1900);
  });

  it('keeps the later write: an older "on" cannot turn it back on', async () => {
    await hot(false, 120);
    expect(await (await hot(true, 60)).json()).toEqual({ hotDay: false });
  });

  it('refuses a future day', async () => {
    const res = await hot(true, 60, addDays(TODAY, 1));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ localDate: 'in_future' });
  });
});

describe('PUT /me/water/target (spec 023 AC3)', () => {
  it('sets and removes the own target', async () => {
    await withProfile();
    const res = await t.call('PUT', '/me/water/target', { ml: 2500 });
    expect(await res.json()).toEqual({ ml: 2500 });
    expect((await day()).target).toMatchObject({ source: 'custom', ml: 2500 });
    expect((await day()).week.every((d) => d.targetMl === 2500)).toBe(true);
    await t.call('PUT', '/me/water/target', { ml: null });
    expect((await day()).target).toMatchObject({ source: 'computed', ml: 1900 });
  });

  it('refuses a target outside 0.5–5 L, and a user without a profile', async () => {
    await withProfile();
    for (const ml of [499, 5001]) {
      const res = await t.call('PUT', '/me/water/target', { ml });
      expect(res.status).toBe(400);
      expect((await errorOf(res)).fields).toHaveProperty('ml');
    }
    const other = await t.tokens.sign({ sub: OTHER_USER_ID });
    await consent(other);
    const res = await t.call('PUT', '/me/water/target', { ml: 2000 }, other);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ profile: 'required' });
  });
});

describe('the water in the export and the account deletion (spec 023 AC13)', () => {
  it('exports the entries with the tombstones, the hot days and the own target', async () => {
    await withProfile();
    await put(ENTRY, entry());
    await put(ENTRY_2, entry({ ml: 500 }));
    await remove(ENTRY_2, at(120));
    await t.call('PUT', `/me/water/days/${TODAY}`, {
      hotDay: true,
      recordedAt: at(60),
      today: TODAY,
    });
    await t.call('PUT', '/me/water/target', { ml: 2100 });
    const res = await t.call('GET', '/me/export');
    const exported = ExportResponseSchema.parse(await res.json());
    expect(exported.waterEntries.map((e) => [e.id, e.deletedAt !== null])).toEqual([
      [ENTRY, false],
      [ENTRY_2, true],
    ]);
    expect(exported.waterDays).toEqual([{ localDate: TODAY, hotDay: true, recordedAt: at(60) }]);
    expect(exported.waterTargetMl).toBe(2100);

    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.store.water.export(USER_ID)).toEqual({
      waterEntries: [],
      waterDays: [],
      waterTargetMl: null,
    });
  });
});
