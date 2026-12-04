import { AiUnavailableError } from '@pt/ai';
import {
  ApiErrorSchema,
  CONSENT_VERSION,
  MeResponseSchema,
  VoiceCommandResponseSchema,
  type MealItem,
  type VoiceReading,
  type VoiceReadingOperation,
  type VoiceReadingWeekAction,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FOOD,
  NOW,
  TODAY,
  USER_ID,
  catalogFixture,
  createTestApp,
  exerciseCatalogFixture,
  profileInput,
  voiceUsage,
} from '../../test/fakes';

/** The voice command route (spec 021). */
type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());
const usage = () => t.store.rows(USER_ID).aiUsage;

async function withProfile() {
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  const res = await t.call('PUT', '/me/profile', profileInput());
  expect(res.status).toBe(200);
  return MeResponseSchema.parse(await res.json());
}

beforeEach(async () => {
  t = await createTestApp();
  t.store.catalog = catalogFixture();
  t.store.exerciseCatalog = exerciseCatalogFixture();
});

const command = (body: object = {}, bearer?: string | null) =>
  t.call(
    'POST',
    '/me/voice/command',
    {
      text: 'he desayunado dos huevos',
      locale: 'es',
      inputMode: 'voice',
      localDate: TODAY,
      localTime: '09:15',
      ...body,
    },
    bearer,
  );

async function replyOf(res: Response) {
  expect(res.status).toBe(200);
  return VoiceCommandResponseSchema.parse(await res.json());
}

const reading = (operations: VoiceReadingOperation[], over: Partial<VoiceReading> = {}) =>
  ({
    kind: 'operations',
    screen: null,
    unclearReason: null,
    painMentioned: false,
    signals: [],
    operations,
    ...over,
  }) satisfies VoiceReading;

type Found = { ref: string; food?: string; name?: string; servings?: { ref: string }[] };

/** The item a tool showed under that name, whatever the tool. */
function shown(results: unknown[], name: string): Found {
  const all = JSON.stringify(results);
  const items: Found[] = [];
  JSON.parse(all, (_, value: unknown) => {
    if (value && typeof value === 'object' && 'ref' in value) items.push(value as Found);
    return value;
  });
  const found = items.find((i) => i.name === name || i.food === name);
  if (!found) throw new Error(`no tool showed ${name}: ${all}`);
  return found;
}

const milk = (over: Partial<MealItem> = {}): MealItem => ({
  id: '50000000-0000-4000-8000-000000000001',
  localDate: TODAY,
  mealType: 'breakfast',
  foodId: FOOD.milk,
  servingId: FOOD.milkGlass,
  servings: 1,
  servingLabel: '1 vaso',
  grams: 200,
  unit: 'g',
  label: 'Leche semidesnatada',
  nutrients: { kcal: 92, proteinG: 6.6, carbsG: 9.6, fatG: 3.2, fiberG: null },
  inputMethod: 'search',
  plannedItemId: null,
  recordedAt: NOW.toISOString(),
  ...over,
});

describe('POST /me/voice/command (spec 021)', () => {
  it('reads a meal with the food search and computes the summary, saving nothing (AC5, AC14)', async () => {
    await withProfile();
    t.voice.tools = [['search_foods', { queries: ['huevo'] }]];
    t.voice.answer = (results) => {
      const egg = shown(results, 'Huevo');
      return reading([
        {
          op: 'log_meal',
          mention: 'dos huevos',
          dayOffset: null,
          mealType: 'breakfast',
          foods: [
            {
              mention: 'dos huevos',
              foodRef: egg.ref,
              servingRef: egg.servings![0]!.ref,
              servings: 2,
              grams: null,
              quantityAssumed: false,
            },
          ],
        },
      ]);
    };
    const reply = await replyOf(await command());
    expect(reply.status).toBe('draft');
    if (reply.status !== 'draft') return;
    const [op] = reply.operations;
    expect(op).toMatchObject({ kind: 'log_meal_items', localDate: TODAY, mealType: 'breakfast' });
    if (op?.kind !== 'log_meal_items') return;
    expect(op.items[0]).toMatchObject({
      portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 2 },
      nutrients: { kcal: 154 },
      doubtful: false,
    });
    expect(usage()).toEqual([expect.objectContaining({ feature: 'voice_command', status: 'ok' })]);
    expect(t.store.rows(USER_ID).mealItems).toEqual([]);
  });

  it('sends the model only the command, the day, the clock and the language (AC20)', async () => {
    await withProfile();
    t.voice.answer = () => reading([], { kind: 'unclear', unclearReason: 'too_vague' });
    const reply = await replyOf(await command({ text: 'apunta lo de siempre' }));
    expect(reply).toEqual({ status: 'unclear', reason: 'too_vague' });
    expect(t.voice.calls).toEqual([
      { text: 'apunta lo de siempre', today: TODAY, localTime: '09:15', locale: 'es' },
    ]);
  });

  it('finds the user’s own logged items for a change, with the servings of their food (AC9)', async () => {
    await withProfile();
    await t.store.upsertMealItem(USER_ID, milk());
    t.voice.tools = [
      [
        'find_logged_items',
        { fromDayOffset: 0, toDayOffset: 0, mealType: 'any', what: 'food', words: 'leche' },
      ],
    ];
    t.voice.answer = (results) => {
      const item = shown(results, 'Leche semidesnatada');
      expect(item.servings).toEqual([{ ref: `${item.ref}s1`, label: '1 vaso', grams: 200 }]);
      return reading([
        {
          op: 'edit_meal_item',
          mention: 'la leche',
          itemRefs: [item.ref],
          dayOffset: null,
          mealType: null,
          servingRef: `${item.ref}s1`,
          servings: 2,
          grams: null,
        },
      ]);
    };
    const reply = await replyOf(await command({ text: 'la leche eran dos vasos' }));
    if (reply.status !== 'draft') throw new Error(reply.status);
    expect(reply.operations[0]).toMatchObject({
      kind: 'edit_meal_item',
      before: { id: milk().id },
      after: { portion: { kind: 'serving', servingId: FOOD.milkGlass, servings: 2 } },
    });
    // Still as logged: the app writes on "Confirmar".
    expect(t.store.rows(USER_ID).mealItems[0]).toMatchObject({ servings: 1 });
  });

  it('opens a screen for a sensitive request, never an operation (AC11)', async () => {
    await withProfile();
    t.voice.answer = () => reading([], { kind: 'navigate', screen: 'privacy' });
    expect(await replyOf(await command({ text: 'quiero borrar mi cuenta' }))).toEqual({
      status: 'navigate',
      screen: 'privacy',
    });
  });

  it('answers a safety term without the model or a count, and raises the flag (AC23, D8)', async () => {
    await withProfile();
    const reply = await replyOf(
      await command({ text: 'he vomitado después de cenar a propósito, apúntalo' }),
    );
    expect(reply).toEqual({ status: 'safety', kind: 'support', flagsChanged: true });
    expect(t.voice.calls).toEqual([]);
    expect(usage()).toEqual([]);
    const me = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(me.profile?.safetyFlags).toContain('ed_soft_stop');
  });

  it('gives the safety reply for a signal the model noticed, and counts the call (AC23)', async () => {
    await withProfile();
    t.voice.answer = () => reading([], { signals: ['self_harm'] });
    const reply = await replyOf(await command({ text: 'he cenado fatal, no quiero seguir' }));
    expect(reply).toEqual({ status: 'safety', kind: 'crisis', flagsChanged: true });
    expect(usage()).toHaveLength(1);
  });

  it('shows the targets a week change gives, and none under ed_soft_stop (AC10, AC22, D7)', async () => {
    await withProfile();
    const put = await t.call('PUT', '/me/week', {
      workPattern: 'fixed',
      workBlocks: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 480, endMinute: 960 })),
      dayStartMinute: 0,
      plannedActivities: [],
      today: TODAY,
    });
    expect(put.status).toBe(200);
    const padel = (over: Partial<VoiceReadingWeekAction> = {}): VoiceReadingWeekAction => ({
      action: 'add_activity',
      activityRef: null,
      weekday: 2,
      toWeekday: null,
      startTime: '20:00',
      endTime: null,
      activityKind: 'sport',
      label: 'Pádel',
      minutes: 90,
      intensity: 'hard',
      isMatch: null,
      ...over,
    });
    t.voice.tools = [['get_week', {}]];
    t.voice.answer = () => reading([{ op: 'edit_week', mention: 'pádel', actions: [padel()] }]);
    const reply = await replyOf(await command({ text: 'los martes juego al pádel a las 20' }));
    if (reply.status !== 'draft') throw new Error(reply.status);
    const op = reply.operations[0];
    if (op?.kind !== 'edit_week') throw new Error('no week change');
    expect(op.targetsChange).toBe(true);
    expect(op.targets!.after.kcal).toBeGreaterThan(op.targets!.before.kcal);

    // A safety term raises ed_soft_stop; then the same change carries no targets.
    await command({ text: 'he vomitado después de cenar a propósito' });
    const hidden = await replyOf(await command({ text: 'los martes juego al pádel a las 20' }));
    if (hidden.status !== 'draft') throw new Error(hidden.status);
    expect(hidden.operations[0]).toMatchObject({ kind: 'edit_week', targets: null });
  });

  it('answers 400 for an invalid body, an implausible day or no profile', async () => {
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    expect((await command({ text: 'no' })).status).toBe(400);
    const far = await command({ localDate: '2026-10-01' });
    expect(far.status).toBe(400);
    expect((await errorOf(far)).fields).toEqual({ localDate: 'implausible' });
    const none = await command();
    expect(none.status).toBe(400);
    expect((await errorOf(none)).fields).toEqual({ profile: 'required' });
  });

  it('answers 401 without a session and 403 without the consent (AC21)', async () => {
    expect((await command({}, null)).status).toBe(401);
    const res = await command();
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });

  it('answers 429 after 40 commands today, failed calls included (AC19)', async () => {
    await withProfile();
    for (let i = 0; i < 39; i++) usage().push({ ...voiceUsage(), createdAt: NOW.toISOString() });
    usage().push({ ...voiceUsage('error'), createdAt: NOW.toISOString() });
    const res = await command();
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('ai_cap_reached');
    expect(t.voice.calls).toEqual([]);
  });

  it('answers 503 when the model fails, and records the failed call (AC19)', async () => {
    await withProfile();
    t.voice.answer = new AiUnavailableError('error', voiceUsage('error'), 'boom');
    const res = await command();
    expect(res.status).toBe(503);
    expect((await errorOf(res)).code).toBe('ai_unavailable');
    expect(usage()).toEqual([
      expect.objectContaining({ feature: 'voice_command', status: 'error' }),
    ]);
  });
});
