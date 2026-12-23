import { AiUnavailableError } from '@pt/ai';
import {
  ApiErrorSchema,
  AssistantAskResponseSchema,
  AssistantStreamEventSchema,
  CONSENT_VERSION,
  EntitlementsResponseSchema,
  type AssistantStreamEvent,
  type CoachReading,
  type ProfileInput,
  type UserStats,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { describe, expect, it } from 'vitest';
import {
  FOOD,
  NOW,
  TODAY,
  USER_ID,
  assistantUsage,
  catalogFixture,
  coachUsage,
  createTestApp,
  exerciseCatalogFixture,
  profileInput,
  type TestAppOptions,
} from '../../test/fakes';
import { linked, mealItem } from '../../test/pro-fixtures';

/** The coach on `POST /me/assistant/ask/stream` (spec 033). */

const EMAIL = 'ana@example.com';
const PLAIN = 'Ahora mismo tu sesión de hoy está libre.';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;

/** A consented user with a profile, on `beta_lab` unless `lab: false`. */
async function setup(
  options: TestAppOptions & { lab?: boolean; profile?: Partial<ProfileInput> } = {},
) {
  const t = await createTestApp(options);
  t.store.invites.add(EMAIL);
  if (options.lab !== false) t.store.labInvites.add(EMAIL);
  t.store.catalog = catalogFixture();
  t.store.exerciseCatalog = exerciseCatalogFixture();
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  const saved = await t.call('PUT', '/me/profile', profileInput(options.profile));
  expect(saved.status).toBe(200);
  t.assistant.answer = () => ({
    kind: 'answer',
    text: PLAIN,
    passageIds: [],
    contextRefs: ['session'],
    signals: [],
    dataEntry: null,
    language: 'es',
  });
  return t;
}

const ask = (t: TestApp, body: object = {}, bearer?: string | null) =>
  t.call(
    'POST',
    '/me/assistant/ask/stream',
    { question: '¿Qué ceno con más proteína?', today: TODAY, coach: true, ...body },
    bearer,
  );

async function eventsOf(res: Response): Promise<AssistantStreamEvent[]> {
  expect(res.status).toBe(200);
  return (await res.text())
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => AssistantStreamEventSchema.parse(JSON.parse(line.slice('data: '.length))));
}

function responseOf(events: AssistantStreamEvent[]) {
  const last = events.at(-1);
  if (last?.type !== 'done') throw new Error(`not done: ${JSON.stringify(last)}`);
  return last.response;
}

const reading = (over: Partial<CoachReading> = {}): CoachReading => ({
  kind: 'answer',
  signals: [],
  dataEntry: null,
  goTo: null,
  passageIds: [],
  contextRefs: [],
  foodRefs: ['f1'],
  exerciseRefs: [],
  text: 'El huevo aporta 12,7 g de proteína por 100 g. Es una opción más.',
  language: 'es',
  ...over,
});

/** The coach looks for a food and answers with it. */
function coachAnswers(t: TestApp, over: Partial<CoachReading> = {}) {
  t.coach.tools = [['search_foods', { query: 'huevo' }]];
  t.coach.answer = () => reading(over);
}

const usage = (t: TestApp) => t.store.rows(USER_ID).aiUsage;

function used(t: TestApp, feature: 'coach' | 'assistant', n: number) {
  const row = feature === 'coach' ? coachUsage() : assistantUsage();
  for (let i = 0; i < n; i++) usage(t).push({ ...row, createdAt: NOW.toISOString() });
}

describe('the coach answers (spec 033)', () => {
  it('answers on a premium plan with its steps, sources and own cap (AC1, AC5, AC15)', async () => {
    const t = await setup();
    coachAnswers(t);
    const events = await eventsOf(await ask(t));
    expect(events.slice(0, -1)).toEqual([
      { type: 'step', step: 'reading' },
      { type: 'step', step: 'foods' },
      { type: 'step', step: 'writing' },
      { type: 'sentence', text: 'El huevo aporta 12,7 g de proteína por 100 g.' },
      { type: 'sentence', text: ' Es una opción más.' },
    ]);
    expect(responseOf(events)).toMatchObject({
      kind: 'answer',
      remainingToday: 20,
      coach: {
        answered: true,
        unavailable: null,
        remainingToday: 9,
        foods: [{ id: FOOD.egg, name: 'Huevo' }],
        exercises: [],
      },
    });
    expect(usage(t).map((u) => [u.feature, u.status])).toEqual([['coach', 'ok']]);
    expect(t.assistant.calls).toEqual([]);

    const res = await t.call('GET', '/me/entitlements');
    const { features } = EntitlementsResponseSchema.parse(await res.json());
    expect(features.coach).toEqual({ cap: 10, remaining: 9 });
    expect(features.assistant.remaining).toBe(20);
  });

  it('leaves the `beta` plan as it was, with nothing about the coach (AC1)', async () => {
    const t = await setup({ lab: false });
    coachAnswers(t);
    const events = await eventsOf(await ask(t));
    expect(events.map((e) => e.type)).toEqual(['sentence', 'done']);
    expect(responseOf(events)).not.toHaveProperty('coach');
    expect(t.coach.calls).toEqual([]);
  });

  it('is never called without `coach: true` nor by the JSON route (AC4)', async () => {
    const t = await setup();
    coachAnswers(t);
    expect(responseOf(await eventsOf(await ask(t, { coach: false })))).not.toHaveProperty('coach');
    const json = await t.call('POST', '/me/assistant/ask', {
      question: '¿Qué ceno con más proteína?',
      today: TODAY,
      coach: true,
    });
    expect(AssistantAskResponseSchema.parse(await json.json())).not.toHaveProperty('coach');
    expect(t.coach.calls).toEqual([]);
  });

  it('refuses without a token or a consent', async () => {
    const t = await createTestApp();
    expect((await ask(t, {}, null)).status).toBe(401);
    expect((await ask(t)).status).toBe(403);
  });
});

describe('the assistant goes on (spec 033 AC2–AC4)', () => {
  it('when the coach cap is spent, counting its own (AC2)', async () => {
    const t = await setup();
    used(t, 'coach', 10);
    coachAnswers(t);
    const events = await eventsOf(await ask(t));
    expect(events.map((e) => e.type)).toEqual(['sentence', 'done']);
    expect(responseOf(events)).toMatchObject({
      text: PLAIN,
      remainingToday: 19,
      coach: { answered: false, unavailable: 'cap', remainingToday: 0 },
    });
    expect(t.coach.calls).toEqual([]);
  });

  it('when the premium share of the budget is spent (AC2)', async () => {
    const t = await setup({ aiDailyBudgetUsd: 2 });
    usage(t).push({ ...assistantUsage(), costUsd: 1.6, createdAt: NOW.toISOString() });
    coachAnswers(t);
    expect(responseOf(await eventsOf(await ask(t)))).toMatchObject({
      text: PLAIN,
      coach: { answered: false, unavailable: 'budget', remainingToday: 10 },
    });
    expect(t.coach.calls).toEqual([]);
  });

  it('answers 429 only when both caps are spent (AC2)', async () => {
    const t = await setup();
    used(t, 'assistant', 20);
    coachAnswers(t);
    expect(responseOf(await eventsOf(await ask(t)))).toMatchObject({
      remainingToday: 0,
      coach: { answered: true },
    });
    used(t, 'coach', 9);
    const res = await ask(t);
    expect(res.status).toBe(429);
    expect(ApiErrorSchema.parse(await res.json()).code).toBe('ai_cap_reached');
  });

  it('when the coach fails before a sentence, which is recorded and not counted (AC3)', async () => {
    const t = await setup();
    t.coach.answer = new AiUnavailableError('error', coachUsage('error'), 'time-out');
    expect(responseOf(await eventsOf(await ask(t)))).toMatchObject({
      text: PLAIN,
      remainingToday: 19,
      coach: { answered: false, unavailable: null, remainingToday: 10 },
    });
    expect(usage(t).map((u) => [u.feature, u.status])).toEqual([
      ['coach', 'error'],
      ['assistant', 'ok'],
    ]);
  });

  it('but not past its own cap: a failed coach then ends as unavailable (AC2, AC3)', async () => {
    const t = await setup();
    used(t, 'assistant', 20);
    t.coach.answer = new AiUnavailableError('error', coachUsage('error'), 'time-out');
    const events = await eventsOf(await ask(t));
    expect(events.at(-1)).toMatchObject({ type: 'error', error: { code: 'ai_unavailable' } });
    expect(t.assistant.calls).toEqual([]);
  });

  it('keeps a coach answer cut after a sentence, and counts it (AC3, AC12)', async () => {
    const t = await setup();
    coachAnswers(t, { text: 'El huevo aporta 12,7 g de proteína por 100 g. Come 300 g hoy.' });
    expect(responseOf(await eventsOf(await ask(t)))).toMatchObject({
      text: 'El huevo aporta 12,7 g de proteína por 100 g.',
      notices: ['incomplete'],
      coach: { answered: true, remainingToday: 9 },
    });
    expect(usage(t)[0]!.status).toMatch(/^incomplete:/);
    expect(JSON.stringify(usage(t))).not.toContain('300 g');
  });

  it.each([['ed_soft_stop'], ['pregnancy']] as const)(
    'with %s, without naming a reason (AC4)',
    async (flag) => {
      const t = await setup();
      t.store.rows(USER_ID).profile!.safetyFlags.push(flag);
      coachAnswers(t);
      expect(responseOf(await eventsOf(await ask(t))).coach).toMatchObject({
        answered: false,
        unavailable: null,
      });
      expect(t.coach.calls).toEqual([]);
    },
  );
});

describe('safety (spec 033 AC11)', () => {
  it('answers a crisis before any model, also with both caps spent', async () => {
    const t = await setup();
    used(t, 'coach', 10);
    used(t, 'assistant', 20);
    const events = await eventsOf(await ask(t, { question: 'Me quiero matar' }));
    expect(events.map((e) => e.type)).toEqual(['done']);
    expect(responseOf(events)).toMatchObject({ kind: 'crisis', flagsChanged: true });
    expect([...t.coach.calls, ...t.assistant.calls]).toEqual([]);
  });

  it("raises the flag from the coach's signal and shows none of its text", async () => {
    const t = await setup();
    coachAnswers(t, { signals: ['eating_disorder'] });
    const events = await eventsOf(await ask(t));
    expect(events.some((e) => e.type === 'sentence')).toBe(false);
    expect(responseOf(events)).toMatchObject({
      kind: 'support',
      text: null,
      flagsChanged: true,
      coach: { answered: true, foods: [] },
    });
    expect(t.store.rows(USER_ID).profile!.safetyFlags).toContain('ed_soft_stop');
  });
});

describe('the tools over stored data (spec 033 AC6–AC9, AC19)', () => {
  it('gives weekly food averages of this user only, with no day, meal or name', async () => {
    const t = await setup();
    const { mealItems } = t.store.rows(USER_ID);
    const kcal = 900;
    // Two meals a day for three weeks, up to yesterday.
    for (let i = 1; i <= 21; i++) {
      for (const mealType of ['breakfast', 'dinner'] as const) {
        const item = mealItem(addDays(TODAY, -i), {
          mealType,
          label: 'Lentejas de mi madre',
          nutrients: { kcal, proteinG: 45, carbsG: 100, fatG: 30, fiberG: 12 },
        });
        mealItems.push({ ...item, deleted: false });
      }
    }
    t.coach.tools = [['get_user_stats', { topic: 'food' }]];
    t.coach.answer = () => reading({ kind: 'no_source', foodRefs: [], text: '' });
    await eventsOf(await ask(t));
    const [result] = t.coach.toolResults;
    const stats = JSON.parse(result!) as Extract<UserStats, { topic: 'food' }>;
    expect(stats.status).toBe('ok');
    expect(stats.comparison!.last).toMatchObject({ kcal: 2 * kcal, proteinG: 90 });
    expect(stats.currentTargets).not.toBeNull();
    const sent = JSON.stringify([t.coach.calls, t.coach.toolResults]);
    expect(sent).not.toContain('Lentejas de mi madre');
    expect(sent).not.toMatch(/ana@example\.com|1991-05-20/);
  });

  it('reads every topic, and offers exercises for the injury and the equipment', async () => {
    const t = await setup();
    t.coach.tools = [
      ...(['weight', 'training', 'sleep'] as const).map((topic): [string, unknown] => [
        'get_user_stats',
        { topic },
      ]),
      ['get_user_stats', { topic: 'exercise', exercise: 'press banca' }],
      ['search_exercises', { muscle: 'chest' }],
      ['get_user_stats', { topic: 'nope' }],
    ];
    t.coach.answer = () => reading({ kind: 'no_source', foodRefs: [], text: '' });
    await eventsOf(await ask(t));
    const results = t.coach.toolResults;
    expect(results.slice(0, 3).map((r) => (JSON.parse(r) as UserStats).status)).toEqual([
      'not_enough',
      'not_enough',
      'not_enough',
    ]);
    expect(JSON.parse(results[3]!)).toMatchObject({ status: 'not_available' });
    expect(results[4]).toContain('e1 |');
    expect(results[5]).toMatch(/^Error: invalid input/);
  });

  it('offers no exercise and no training screen with a linked trainer (AC9, AC14)', async () => {
    const t = await setup();
    await linked(t, ['training']);
    t.coach.tools = [['search_exercises', { muscle: 'chest' }]];
    t.coach.answer = () =>
      reading({ kind: 'out_of_scope', goTo: 'program', foodRefs: [], text: '' });
    const response = responseOf(await eventsOf(await ask(t)));
    expect(t.coach.toolResults).toEqual(['Not available for this person: suggest no exercise.']);
    expect(response.actions).toEqual([]);
    expect(t.coach.calls[0]!.screens).toMatchObject({ linkedTrainer: true });
  });

  it('sends a menu request to its screen and creates nothing (AC14)', async () => {
    const t = await setup();
    t.coach.answer = () => reading({ kind: 'out_of_scope', goTo: 'menu', foodRefs: [], text: '' });
    const response = responseOf(await eventsOf(await ask(t, { question: 'Hazme un menú' })));
    expect(response).toMatchObject({ kind: 'out_of_scope', actions: ['open_menu'] });
    expect(t.store.rows(USER_ID).mealItems).toEqual([]);
  });
});
