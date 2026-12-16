import {
  CONSENT_VERSION,
  type WaterDayResponse,
  type WaterEntrySaveResponse,
  type WaterHotDayResponse,
  type WaterOwnTargetResponse,
} from '@pt/contracts';
import {
  MutationObserver,
  QueryClient,
  dehydrate,
  hydrate,
  onlineManager,
} from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { createMockApiClient } from './mock/backend';
import { MOCK_CATALOG, toMockFood } from './mock/foods';
import { mockProduct } from './mock/products';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { profileInput } from './test/fixtures';
import {
  registerWaterMutations,
  waterDayQueryOptions,
  waterKeys,
  type DeleteWaterEntryVariables,
  type SaveWaterEntryVariables,
  type SetWaterHotDayVariables,
  type SetWaterTargetVariables,
} from './water';

const NOW = new Date('2026-12-14T10:00:00.000Z');
const TODAY = '2026-12-14'; // Monday
const YESTERDAY = '2026-12-13';
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const ENTRY = (n: number) => `a2300000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const ITEM = (n: number) => `a2310000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OWN_WINE = 'a2320000-0000-4000-8000-000000000001';
const SHANDY = 'a2320000-0000-4000-8000-000000000002';

const catalog = (key: string) => {
  const food = MOCK_CATALOG.find((f) => f.key === key);
  if (!food) throw new Error(key);
  return toMockFood(food, 'es');
};

const saveVars = (n: number, overrides: Partial<SaveWaterEntryVariables> = {}) => ({
  id: ENTRY(n),
  localDate: TODAY,
  ml: 250,
  drankAt: at(0),
  recordedAt: at(0),
  today: TODAY,
  ...overrides,
});

/** A signed-in user with consent and a profile (60 kg woman, sedentary: 1.6 L) on the mock. */
async function setup() {
  const token = mockAccessToken(mockUserFromEmail('ana@example.com'));
  const api = createMockApiClient({ getAccessToken: async () => token, now: () => NOW });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile({ ...profileInput, today: TODAY });
  return { api, ...client(api) };
}

function client(api: ReturnType<typeof createMockApiClient>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerWaterMutations(queryClient, api);
  const observe =
    <V, R>(mutationKey: readonly unknown[]) =>
    (variables: V) =>
      new MutationObserver<R, unknown, V>(queryClient, { mutationKey }).mutate(variables);
  return {
    queryClient,
    save: observe<SaveWaterEntryVariables, WaterEntrySaveResponse>(waterKeys.save),
    remove: observe<DeleteWaterEntryVariables, WaterEntrySaveResponse>(waterKeys.remove),
    setHotDay: observe<SetWaterHotDayVariables, WaterHotDayResponse>(waterKeys.hotDay),
    setTarget: observe<SetWaterTargetVariables, WaterOwnTargetResponse>(waterKeys.target),
    cached: (date = TODAY) => queryClient.getQueryData<WaterDayResponse>(waterKeys.day(date)),
    load: (date = TODAY) => queryClient.fetchQuery(waterDayQueryOptions(api, date, TODAY)),
  };
}

const stored = (api: Awaited<ReturnType<typeof setup>>['api'], date = TODAY) =>
  api.getWaterDay({ date, today: TODAY });

/** Lets the optimistic update (which awaits a cancel) reach the cache. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => onlineManager.setOnline(true));

describe('water mutations (spec 023 AC8)', () => {
  it('shows a new entry at once in the totals and the day line, then the stored one', async () => {
    const { api, save, cached, load } = await setup();
    await load();
    const pending = save(saveVars(1, { ml: 500 }));
    await tick();
    expect(cached()?.entries.map((e) => [e.id, e.ml])).toEqual([[ENTRY(1), 500]]);
    expect(cached()?.totalMl).toBe(500);
    expect(cached()?.week.at(-1)).toEqual({ localDate: TODAY, totalMl: 500, targetMl: 1600 });
    await pending;
    expect(cached()?.entries).toEqual((await stored(api)).entries);
  });

  it('removes an entry at once, and the delete wins over an older write', async () => {
    const { api, save, remove, cached, load } = await setup();
    await load();
    await save(saveVars(1, { recordedAt: at(60) }));
    const pending = remove({ id: ENTRY(1), localDate: TODAY, recordedAt: at(120), today: TODAY });
    await tick();
    expect(cached()?.entries).toEqual([]);
    expect(cached()?.totalMl).toBe(0);
    await pending;
    expect((await stored(api)).entries).toEqual([]);
    // An older write arriving late cannot bring it back.
    await save(saveVars(1, { recordedAt: at(90) }));
    expect(cached()?.entries).toEqual([]);
    expect((await stored(api)).entries).toEqual([]);
  });

  it('keeps an entry brought back by "Deshacer" while its delete is answered (D18)', async () => {
    const { api, queryClient, save, remove, cached, load } = await setup();
    await load();
    await save(saveVars(1, { recordedAt: at(10) }));
    // Both wait for the connection, so the delete is answered while the undo is still queued.
    onlineManager.setOnline(false);
    const deleted = remove({ id: ENTRY(1), localDate: TODAY, recordedAt: at(20), today: TODAY });
    const restored = save(saveVars(1, { recordedAt: at(30) }));
    await tick();
    expect(cached()?.entries.map((e) => e.id)).toEqual([ENTRY(1)]);
    // Every change of the cached day from here on shows the entry: the delete's answer does not
    // overwrite the queued write that brings it back.
    const seen: string[][] = [];
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.query.queryKey.join() !== waterKeys.day(TODAY).join())
        return;
      const day = event.query.state.data as WaterDayResponse | undefined;
      if (day) seen.push(day.entries.map((e) => e.id));
    });
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    await Promise.all([deleted, restored]);
    unsubscribe();
    expect(seen.every((ids) => ids.includes(ENTRY(1)))).toBe(true);
    expect(cached()?.entries.map((e) => e.id)).toEqual([ENTRY(1)]);
    expect((await stored(api)).entries.map((e) => e.id)).toEqual([ENTRY(1)]);
  });

  it('queues writes made offline and sends them once after a restart', async () => {
    const { api, queryClient, save, remove, cached, load } = await setup();
    await load();
    onlineManager.setOnline(false);

    void save(saveVars(1, { recordedAt: at(10) }));
    void save(saveVars(2, { ml: 500, recordedAt: at(20) }));
    void remove({ id: ENTRY(1), localDate: TODAY, recordedAt: at(30), today: TODAY });
    await tick();
    expect(cached()?.entries.map((e) => e.id)).toEqual([ENTRY(2)]);
    expect(cached()?.totalMl).toBe(500);
    expect(queryClient.isMutating({ mutationKey: waterKeys.mutations })).toBe(3);
    expect((await stored(api)).entries).toEqual([]);

    // The app is closed: only the dehydrated state survives.
    const saved = JSON.parse(JSON.stringify(dehydrate(queryClient))) as ReturnType<
      typeof dehydrate
    >;
    expect(saved.mutations).toHaveLength(3);
    const restarted = client(api);
    hydrate(restarted.queryClient, saved);
    expect(restarted.cached()?.totalMl).toBe(500);

    onlineManager.setOnline(true);
    await restarted.queryClient.resumePausedMutations();
    expect((await stored(api)).entries.map((e) => [e.id, e.ml])).toEqual([[ENTRY(2), 500]]);
    expect(restarted.queryClient.isMutating()).toBe(0);
  });

  it('undoes an entry past the 10 L day limit and says why (AC10)', async () => {
    const { queryClient, save, cached, load } = await setup();
    await load();
    for (let n = 1; n <= 5; n++) await save(saveVars(n, { ml: 2000, recordedAt: at(n) }));
    expect(cached()?.totalMl).toBe(10_000);
    await expect(save(saveVars(6, { ml: 10, recordedAt: at(6) }))).rejects.toMatchObject({
      status: 400,
    });
    expect(cached()?.entries).toHaveLength(5);
    expect(cached()?.totalMl).toBe(10_000);
    expect(queryClient.getQueryData(waterKeys.rejected)).toEqual({
      localDate: TODAY,
      code: 'validation_error',
      fields: { ml: 'day_limit' },
    });
  });

  it('turns the hot day on at once (+0.5 L) and off again (AC4)', async () => {
    const { api, setHotDay, cached, load } = await setup();
    await load();
    const pending = setHotDay({ localDate: TODAY, hotDay: true, recordedAt: at(10), today: TODAY });
    await tick();
    expect(cached()?.hotDay).toBe(true);
    expect(cached()?.target.ml).toBe(2100);
    expect(cached()?.week.at(-1)?.targetMl).toBe(2100);
    await pending;
    expect((await stored(api)).target.ml).toBe(2100);
    await setHotDay({ localDate: TODAY, hotDay: false, recordedAt: at(20), today: TODAY });
    expect(cached()?.target.ml).toBe(1600);
    expect((await stored(api)).hotDay).toBe(false);
  });

  it('applies an own target to every cached day, and undoes one the API refuses (AC3)', async () => {
    const { queryClient, setTarget, cached, load } = await setup();
    await load();
    await load(YESTERDAY);
    const pending = setTarget({ ml: 2200 });
    await tick();
    expect(cached()?.target).toMatchObject({ source: 'custom', ml: 2200, parts: [] });
    expect(cached(YESTERDAY)?.target.ml).toBe(2200);
    expect(cached()?.week.every((d) => d.targetMl === 2200)).toBe(true);
    await pending;

    await expect(setTarget({ ml: 100 })).rejects.toMatchObject({ status: 400 });
    expect(cached()?.target.ml).toBe(2200);
    expect(queryClient.getQueryData(waterKeys.rejected)).toMatchObject({ localDate: null });

    await setTarget({ ml: null });
    expect(cached()?.target).toMatchObject({ source: 'computed', ml: 1600 });
  });
});

describe('mock backend water (spec 023 AC6, AC12, AC13)', () => {
  const logDrink = (
    api: Awaited<ReturnType<typeof setup>>['api'],
    n: number,
    foodId: string,
    ml: number,
  ) =>
    api.saveMealItem(ITEM(n), {
      kind: 'food',
      foodId,
      portion: { kind: 'grams', grams: ml },
      inputMethod: 'search',
      localDate: TODAY,
      mealType: 'lunch',
      recordedAt: at(n),
      today: TODAY,
      locale: 'es',
    });

  it('counts the drinks in ml of the food log, never an alcoholic one', async () => {
    const { api } = await setup();
    const milk = catalog('c-leche-semidesnatada');
    const beer = catalog('e-cerveza');
    const wine = mockProduct('8410261211015', 'es');
    if (!wine || wine === 'incomplete') throw new Error('wine');
    await api.saveCustomFood(OWN_WINE, {
      name: 'Vino de la casa',
      brand: null,
      unit: 'ml',
      per100g: { kcal: 83, proteinG: 0.1, carbsG: 2.6, fatG: 0, fiberG: null },
      serving: null,
      barcode: null,
      origin: 'manual',
      containsAlcohol: true,
    });
    await api.saveRecipe(SHANDY, {
      name: 'Clara casera',
      unit: 'ml',
      servings: 1,
      totalQuantity: null,
      ingredients: [
        {
          kind: 'food',
          id: ITEM(90),
          foodId: beer.id,
          portion: { kind: 'grams', grams: 200 },
        },
      ],
      servingIds: { one: ITEM(91), whole: ITEM(92) },
      locale: 'es',
    });
    await logDrink(api, 1, milk.id, 250);
    await logDrink(api, 2, beer.id, 330);
    await logDrink(api, 3, wine.id, 150);
    await logDrink(api, 4, OWN_WINE, 150);
    await logDrink(api, 5, SHANDY, 200);
    const day = await stored(api);
    expect(day.foodDrinks).toEqual([
      { mealItemId: ITEM(1), mealType: 'lunch', label: milk.name, ml: 250 },
    ]);
    expect([day.foodLogMl, day.totalMl]).toEqual([250, 250]);
    // Deleting the meal item stops counting it.
    await api.deleteMealItem(ITEM(1), { recordedAt: at(60) });
    expect((await stored(api)).foodLogMl).toBe(0);
  });

  it('refuses a future day and needs a profile', async () => {
    const { api } = await setup();
    await expect(api.getWaterDay({ date: '2026-12-15', today: TODAY })).rejects.toMatchObject({
      status: 400,
      fields: { date: 'in_future' },
    });
    const token = mockAccessToken(mockUserFromEmail('sin-perfil@example.com'));
    const other = createMockApiClient({ getAccessToken: async () => token, now: () => NOW });
    await other.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
    await expect(other.getWaterDay({ date: TODAY, today: TODAY })).rejects.toMatchObject({
      fields: { profile: 'required' },
    });
  });

  it('exports the entries with their tombstones, the hot days and the own target', async () => {
    const { api } = await setup();
    await api.saveWaterEntry(ENTRY(1), saveVars(1));
    await api.saveWaterEntry(ENTRY(2), saveVars(2, { drankAt: at(60), recordedAt: at(60) }));
    await api.deleteWaterEntry(ENTRY(2), { recordedAt: at(120), today: TODAY });
    await api.setWaterHotDay(TODAY, { hotDay: true, recordedAt: at(10), today: TODAY });
    await api.setWaterTarget({ ml: 2000 });
    const exported = await api.exportData();
    expect(exported.waterEntries.map((e) => [e.id, e.deletedAt !== null])).toEqual([
      [ENTRY(1), false],
      [ENTRY(2), true],
    ]);
    expect(exported.waterDays).toEqual([{ localDate: TODAY, hotDay: true, recordedAt: at(10) }]);
    expect(exported.waterTargetMl).toBe(2000);
  });
});
