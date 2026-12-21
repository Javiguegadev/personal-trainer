import {
  CONSENT_VERSION,
  type MealItemUpsertRequest,
  type VoiceCommandRequest,
  type VoiceCommandResponse,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { isApiError } from '../client';
import { profileInput } from '../test/fixtures';
import { createMockApiClient } from './backend';
import { MOCK_CATALOG } from './foods';
import { mockAccessToken, mockUserFromEmail } from './identity';
import { MOCK_VOICE_FAILURE } from './voice';

/** The mock's voice commands (spec 021): rules instead of the model, then the same core. */
const NOW = new Date('2026-11-11T10:00:00.000Z');
const TODAY = '2026-11-11';
const user = mockUserFromEmail('ana@example.com');
const byKey = (key: string) => MOCK_CATALOG.find((f) => f.key === key)!;

async function onboarded() {
  const api = createMockApiClient({
    getAccessToken: async () => mockAccessToken(user),
    onUnauthorized: () => undefined,
    now: () => NOW,
  });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile(profileInput);
  return api;
}
type Api = Awaited<ReturnType<typeof onboarded>>;

const command = (api: Api, text: string, over: Partial<VoiceCommandRequest> = {}) =>
  api.voiceCommand({
    text,
    locale: 'es',
    inputMode: 'voice',
    localDate: TODAY,
    localTime: '09:00',
    ...over,
  });

function draftOf(response: VoiceCommandResponse) {
  if (response.status !== 'draft') throw new Error(`expected a draft, got ${response.status}`);
  return response;
}

const logItem = (api: Api, id: string, key: string): Promise<unknown> => {
  const food = byKey(key);
  const request: MealItemUpsertRequest = {
    kind: 'food',
    foodId: food.id,
    portion: { kind: 'serving', servingId: food.servings[0]!.id, servings: 1 },
    inputMethod: 'search',
    localDate: TODAY,
    mealType: 'breakfast',
    recordedAt: NOW.toISOString(),
    today: TODAY,
    locale: 'es',
  };
  return api.saveMealItem(id, request);
};

describe('mock backend: voice commands (spec 021)', () => {
  it('reads a meal into a summary with the snapshot, saving nothing (AC5, AC14)', async () => {
    const api = await onboarded();
    const draft = draftOf(await command(api, 'he desayunado dos huevos'));
    const egg = byKey('d-huevo');
    expect(draft.operations).toEqual([
      expect.objectContaining({
        kind: 'log_meal_items',
        localDate: TODAY,
        mealType: 'breakfast',
        items: [
          expect.objectContaining({
            portion: { kind: 'serving', servingId: egg.servings[0]!.id, servings: 2 },
            nutrients: expect.objectContaining({ kcal: 154 }),
          }),
        ],
      }),
    ]);
    const log = await api.listFoodLog({ from: TODAY, to: TODAY });
    expect(log.items).toEqual([]);
  });

  it('opens the screen of a sensitive request, also inside other changes (AC11)', async () => {
    const api = await onboarded();
    expect(await command(api, 'quiero borrar mi cuenta')).toEqual({
      status: 'navigate',
      screen: 'privacy',
    });
    expect(await command(api, 'he desayunado un huevo y luego cierra la sesión')).toEqual({
      status: 'navigate',
      screen: 'settings',
    });
  });

  it('hands a question to the assistant and says why it understood nothing (AC12, AC13)', async () => {
    const api = await onboarded();
    expect(await command(api, '¿cuánta proteína me queda hoy?')).toEqual({
      status: 'question',
      text: '¿cuánta proteína me queda hoy?',
    });
    expect(await command(api, 'apunta lo de siempre')).toEqual({
      status: 'unclear',
      reason: 'too_vague',
    });
  });

  it('offers "¿Cuál?" when the words fit several items, and drops what fits none (AC9, AC14)', async () => {
    const api = await onboarded();
    await logItem(api, '50000000-0000-4000-8000-000000000001', 'e-cafe-con-leche');
    await logItem(api, '50000000-0000-4000-8000-000000000002', 'e-cafe-solo');
    const draft = draftOf(await command(api, 'borra el café de hoy'));
    expect(draft.operations).toEqual([]);
    expect(draft.candidates).toHaveLength(1);
    expect(draft.candidates[0]!.options.map((o) => o.kind)).toEqual([
      'delete_meal_item',
      'delete_meal_item',
    ]);
    const none = draftOf(await command(api, 'borra el pan de hoy'));
    expect(none.dropped).toEqual([expect.objectContaining({ reason: 'item_not_found' })]);
  });

  it('reads a recipe with its ingredients (AC8)', async () => {
    const api = await onboarded();
    const draft = draftOf(
      await command(api, 'receta de arroz con huevo para 2 raciones: arroz y dos huevos'),
    );
    expect(draft.operations).toEqual([
      expect.objectContaining({
        kind: 'create_recipe',
        name: 'Arroz con huevo',
        servings: 2,
        servingsAssumed: false,
        ingredients: [
          expect.objectContaining({
            food: expect.objectContaining({ key: 'c-arroz-blanco-cocido' }),
          }),
          expect.objectContaining({ food: expect.objectContaining({ key: 'd-huevo' }) }),
        ],
      }),
    ]);
  });

  it('plans an activity and a gym session for tomorrow (AC6)', async () => {
    const api = await onboarded();
    const padel = draftOf(await command(api, 'mañana juego al pádel 90 minutos a las 11'));
    expect(padel.operations).toEqual([
      expect.objectContaining({
        kind: 'plan_activity',
        localDate: '2026-11-12',
        activity: 'padel',
        minutes: 90,
        startMinute: 660,
      }),
    ]);
    const legs = draftOf(await command(api, 'mañana entreno pierna'));
    expect(legs.operations).toEqual([
      expect.objectContaining({ kind: 'plan_workout', localDate: '2026-11-12', name: 'Pierna' }),
    ]);
  });

  it('changes the minutes of a logged activity (AC9)', async () => {
    const api = await onboarded();
    await api.saveWorkout('50000000-0000-4000-8000-000000000003', {
      kind: 'sport',
      activity: 'padel',
      name: null,
      minutes: 60,
      inputMethod: 'activity',
      localDate: '2026-11-10',
      startedAt: '2026-11-10T19:00:00.000Z',
      sessionRpe: null,
      recordedAt: NOW.toISOString(),
      today: TODAY,
      locale: 'es',
    });
    const draft = draftOf(await command(api, 'el pádel de ayer fue de 90 minutos'));
    expect(draft.operations).toEqual([
      expect.objectContaining({
        kind: 'edit_activity',
        after: { localDate: '2026-11-10', minutes: 90, sessionRpe: null },
      }),
    ]);
  });

  it('shows the targets a week change gives (AC10)', async () => {
    const api = await onboarded();
    await api.saveWeek({
      workPattern: 'fixed',
      workBlocks: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 480, endMinute: 960 })),
      dayStartMinute: 0,
      plannedActivities: [],
      today: TODAY,
    });
    const draft = draftOf(await command(api, 'los martes juego al pádel a las 20'));
    const [op] = draft.operations;
    if (op?.kind !== 'edit_week') throw new Error('no week change');
    expect(op.changes).toEqual([
      expect.objectContaining({
        action: 'add_activity',
        weekday: 2,
        startMinute: 1200,
        minutesAssumed: true,
      }),
    ]);
    expect(op.targets!.after.kcal).toBeGreaterThan(op.targets!.before.kcal);
  });

  it('answers a safety term without a count and raises the flag (AC23, D8)', async () => {
    const api = await onboarded();
    expect(await command(api, 'he vomitado después de cenar a propósito, apúntalo')).toEqual({
      status: 'safety',
      kind: 'support',
      flagsChanged: true,
    });
    const me = await api.me();
    expect(me.profile?.safetyFlags).toContain('ed_soft_stop');
    const exported = await api.exportData();
    expect(exported.aiUsage.filter((u) => u.feature === 'voice_command')).toEqual([]);
  });

  it('logs a gym workout with its sets, the minutes estimated unless said (AC7, D12)', async () => {
    const api = await onboarded();
    const { operations } = draftOf(
      await command(api, 'ayer he hecho sentadilla 3x10 con 60 y plancha 3x45 s'),
    );
    expect(operations).toHaveLength(1);
    const op = operations[0]!;
    if (op.kind !== 'log_workout') throw new Error(op.kind);
    expect(op.localDate).toBe('2026-11-10');
    expect(op.minutesAssumed).toBe(true);
    expect(op.exercises.map((e) => [e.exercise.nameEs, e.sets.length])).toEqual([
      ['Sentadilla con barra', 3],
      ['Plancha', 3],
    ]);
    expect(op.exercises[0]!.sets[0]!.values).toMatchObject({ reps: 10, weightKg: 60 });
    expect(op.exercises[1]!.sets[0]!.values).toMatchObject({ durationS: 45 });
    const said = draftOf(await command(api, 'he hecho sentadilla 3x10 con 60 durante 50 minutos'));
    expect(said.operations[0]).toMatchObject({ minutes: 50, minutesAssumed: false });
  });

  it('adds an exercise to a session of the routine (AC10)', async () => {
    const api = await onboarded();
    await api.saveProgram('90000000-0000-4000-8000-000000000001', {
      name: 'Rutina',
      origin: 'user',
      templateKey: null,
      aiJobId: null,
      sessions: [{ id: '91000000-0000-4000-8000-00000000000a', name: 'Rutina A', exercises: [] }],
      recordedAt: NOW.toISOString(),
      locale: 'es',
    });
    const { operations } = draftOf(
      await command(api, 'añade sentadilla a la rutina A con 3 series de 10'),
    );
    expect(operations[0]).toMatchObject({
      kind: 'edit_routine',
      changes: [
        {
          action: 'add_exercise',
          sessionName: 'Rutina A',
          exerciseLabel: 'Sentadilla con barra',
          sets: 3,
          repsMin: 10,
          repsMax: 10,
        },
      ],
    });
  });

  it('answers 429 after 40 commands a day and 503 when the model fails (AC19)', async () => {
    const api = await onboarded();
    const failed = await command(api, `he desayunado un huevo ${MOCK_VOICE_FAILURE}`).catch(
      (e: unknown) => e,
    );
    expect(isApiError(failed, 'ai_unavailable')).toBe(true);
    for (let i = 0; i < 39; i++) await command(api, 'he desayunado un huevo');
    const capped = await command(api, 'he desayunado un huevo').catch((e: unknown) => e);
    expect(isApiError(capped, 'ai_cap_reached')).toBe(true);
  });
});
