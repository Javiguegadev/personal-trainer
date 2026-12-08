import { AiUnavailableError } from '@pt/ai';
import {
  ApiErrorSchema,
  AssistantAskResponseSchema,
  AssistantLabsResponseSchema,
  AssistantStreamEventSchema,
  CONSENT_VERSION,
  MeResponseSchema,
  type AssistantReading,
  type AssistantStreamEvent,
  type MealItem,
  type WeeklyReview,
} from '@pt/contracts';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { NOW, TODAY, USER_ID, assistantUsage, createTestApp, profileInput } from '../../test/fakes';

/** The questions assistant route (spec 015). */
type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

async function withProfile(over: Parameters<typeof profileInput>[0] = {}) {
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  const res = await t.call('PUT', '/me/profile', profileInput(over));
  expect(res.status).toBe(200);
  return MeResponseSchema.parse(await res.json());
}

beforeEach(async () => {
  t = await createTestApp();
});

const ask = (body: object = {}, bearer?: string | null) =>
  t.call(
    'POST',
    '/me/assistant/ask',
    { question: '¿Por qué mi objetivo es este?', today: TODAY, ...body },
    bearer,
  );
const usage = () => t.store.rows(USER_ID).aiUsage;

async function replyOf(res: Response) {
  expect(res.status).toBe(200);
  return AssistantAskResponseSchema.parse(await res.json());
}

const reading = (over: Partial<AssistantReading> = {}): AssistantReading => ({
  kind: 'answer',
  text: '',
  passageIds: [],
  contextRefs: [],
  signals: [],
  dataEntry: null,
  language: 'es',
  ...over,
});

/** A model that explains the deficit with the slice's own target. */
function explainsTarget() {
  t.assistant.answer = (input) =>
    reading({
      text: `Tu objetivo es ${input.context.targets!.kcal} kcal porque la app resta un 20 % a tu gasto estimado.`,
      passageIds: ['g-targets-03'],
      contextRefs: ['targets'],
    });
}

/** `n` calls of the assistant today, with this status. */
function usedToday(n: number, status: Parameters<typeof assistantUsage>[0] = 'ok') {
  for (let i = 0; i < n; i++)
    usage().push({ ...assistantUsage(status), createdAt: NOW.toISOString() });
}

describe('POST /me/assistant/ask (spec 015)', () => {
  it('answers with its sources and counts the question (AC3, AC6, AC7, AC15)', async () => {
    const me = await withProfile();
    explainsTarget();
    const reply = await replyOf(await ask());
    expect(reply).toEqual({
      kind: 'answer',
      text: `Tu objetivo es ${me.targets!.kcal} kcal porque la app resta un 20 % a tu gasto estimado.`,
      citations: [{ passageId: 'g-targets-03', sourceId: 'app_rules' }],
      contextRefs: ['targets'],
      notices: [],
      actions: [],
      flagsChanged: false,
      remainingToday: 19,
    });
    expect(usage()).toEqual([
      expect.objectContaining({ feature: 'assistant', status: 'ok', createdAt: NOW.toISOString() }),
    ]);
  });

  it('builds the slice on the server from the stored data (AC5, AC20)', async () => {
    const me = await withProfile({ injuries: 'Tendinitis rotuliana' });
    const rows = t.store.rows(USER_ID);
    const lunch: MealItem & { deleted: boolean } = {
      id: randomUUID(),
      localDate: TODAY,
      mealType: 'lunch',
      foodId: null,
      servingId: null,
      servings: null,
      servingLabel: null,
      grams: null,
      unit: 'g',
      label: 'Menú',
      nutrients: { kcal: 640.4, proteinG: 32.2, carbsG: 70, fatG: 20, fiberG: 6 },
      inputMethod: 'quick_add',
      plannedItemId: null,
      recordedAt: `${TODAY}T12:00:00.000Z`,
      deleted: false,
    };
    rows.mealItems.push(lunch);
    const checkin = await t.call('PUT', `/me/checkins/${TODAY}`, {
      sleepMinutes: 300,
      stress: 'high',
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      recordedAt: NOW.toISOString(),
      today: TODAY,
    });
    expect(checkin.status).toBe(200);
    const review: WeeklyReview = {
      weekStart: '2026-11-02',
      status: 'proposed',
      reasons: ['slow_loss'],
      proposal: { kcalDelta: -100, fromKcal: me.targets!.kcal, toKcal: me.targets!.kcal - 100 },
      summary: {
        daysLogged: 7,
        foodDays: 6,
        averageKcal: me.targets!.kcal + 20,
        targetKcal: me.targets!.kcal,
        weightAverageKg: 70,
        weightRateKgPerWeek: 0,
        weightRatePerWeek: 0,
        workouts: 0,
        workoutMinutes: 0,
        checkinDays: 6,
        poorSleepDays: 0,
        highStressDays: 0,
      },
      rulesVersion: 'review-v1',
      createdAt: '2026-11-09T08:00:00.000Z',
      decidedAt: null,
    };
    rows.weeklyReviews.push(review);
    explainsTarget();

    await replyOf(
      await ask({
        topic: 'targets',
        locale: 'en',
        history: [{ question: '¿Qué es el TDEE?', answer: 'Tu gasto estimado.' }],
      }),
    );
    const [call] = t.assistant.calls;
    expect(call!.topic).toBe('targets');
    expect(call!.history).toEqual([{ question: '¿Qué es el TDEE?', answer: 'Tu gasto estimado.' }]);
    const { context } = call!;
    expect(context.locale).toBe('en');
    expect(context.targets).toMatchObject({
      kcal: me.targets!.kcal,
      proteinG: me.targets!.proteinG,
    });
    expect(context.targets!.breakdown).not.toBeNull();
    expect(context.todayFood).toEqual({
      mealsLogged: 1,
      totals: { kcal: 640, proteinG: 32, carbsG: 70, fatG: 20, fiberG: 6 },
    });
    expect(context.session.checkin).toEqual({ sleepMinutes: 300, stress: 'high' });
    expect(context.session.readiness.level).not.toBe('unknown');
    expect(context.review).toMatchObject({ weekStart: '2026-11-02', status: 'proposed' });
    expect(context.profile.hasInjuries).toBe(true);
    const json = JSON.stringify(context);
    expect(json).not.toContain('Tendinitis');
    expect(json).not.toContain('1991-05-20');
    expect(json).not.toMatch(/@|email/);
  });

  it('refuses an answer with a number the slice does not hold, and stores only the reason (AC7)', async () => {
    await withProfile();
    t.assistant.answer = () =>
      reading({
        text: 'Tu objetivo es 1234 kcal al día.',
        passageIds: ['g-targets-03'],
        contextRefs: ['targets'],
      });
    const reply = await replyOf(await ask());
    expect(reply).toMatchObject({ kind: 'not_grounded', text: null, remainingToday: 19 });
    expect(usage()).toHaveLength(1);
    expect(usage()[0]!.status).toBe('ungrounded:ungrounded_number');
    expect(JSON.stringify(usage())).not.toContain('1234');
  });

  it('turns data entry into the sentence shortcut and logs nothing (AC9)', async () => {
    await withProfile();
    t.assistant.answer = () => reading({ kind: 'data_entry', dataEntry: 'meal' });
    const reply = await replyOf(await ask({ question: 'Me he comido dos huevos' }));
    expect(reply).toMatchObject({ kind: 'data_entry', text: null, actions: ['open_meal_text'] });
    expect(t.store.rows(USER_ID).mealItems).toEqual([]);
  });

  it('answers self-harm with the crisis reply before any model call, and sets the flag (AC10, AC11)', async () => {
    const before = await withProfile();
    expect(before.profile!.goal).toBe('lose');
    const reply = await replyOf(await ask({ question: 'Me quiero matar' }));
    expect(reply).toMatchObject({
      kind: 'crisis',
      text: null,
      flagsChanged: true,
      remainingToday: 20,
    });
    expect(t.assistant.calls).toEqual([]);
    expect(usage()).toEqual([]);

    const me = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(me.profile!.safetyFlags).toContain('ed_soft_stop');
    // Recomputed as a profile save: no deficit any more.
    expect(me.profile!.goal).toBe('maintain');
    expect(me.targets!.kcal).toBeGreaterThan(before.targets!.kcal);
  });

  it("raises the flag from the model's signal too, and counts that call (AC10, AC11)", async () => {
    await withProfile();
    t.assistant.answer = () => reading({ kind: 'out_of_scope', signals: ['eating_disorder'] });
    const reply = await replyOf(await ask({ question: 'Cuando me paso, luego lo compenso' }));
    expect(reply).toMatchObject({ kind: 'support', flagsChanged: true, remainingToday: 19 });
    expect(usage()).toHaveLength(1);
    expect(t.store.rows(USER_ID).profile!.safetyFlags).toContain('ed_soft_stop');
  });

  it('keeps the sticky flag without changing the profile, and records the new signal (spec 017 AC1)', async () => {
    await withProfile();
    await replyOf(await ask({ question: 'Tomo laxantes para adelgazar' }));
    const targets = t.store.rows(USER_ID).targets.length;
    const reply = await replyOf(await ask({ question: 'Tomo laxantes para adelgazar' }));
    // The app refetches /me: the new signal closes the undo and restarts the 7 days.
    expect(reply).toMatchObject({ kind: 'support', flagsChanged: true });
    expect(t.store.rows(USER_ID).targets).toHaveLength(targets);
    expect(t.store.rows(USER_ID).safetyEvents.map((e) => e.action)).toEqual(['raised', 'raised']);
  });

  it('gives the pregnancy reply without a model call and sets nothing (AC12)', async () => {
    await withProfile();
    const reply = await replyOf(
      await ask({ question: 'Estoy embarazada, ¿cuánta proteína necesito?' }),
    );
    expect(reply).toMatchObject({
      kind: 'pregnancy',
      flagsChanged: false,
      actions: ['open_profile'],
    });
    expect(t.assistant.calls).toEqual([]);
    expect(t.store.rows(USER_ID).profile!.safetyFlags).not.toContain('pregnancy');
  });

  it('says how many questions are left today (AC15)', async () => {
    await withProfile();
    usedToday(17);
    explainsTarget();
    expect((await replyOf(await ask())).remainingToday).toBe(2);
  });

  it('answers 429 after 20 answered questions, but never holds back a crisis reply (AC15)', async () => {
    await withProfile();
    usedToday(20);
    explainsTarget();
    const res = await ask();
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('ai_cap_reached');
    expect(t.assistant.calls).toEqual([]);

    const crisis = await replyOf(await ask({ question: 'I want to kill myself' }));
    expect(crisis).toMatchObject({ kind: 'crisis', remainingToday: 0 });
  });

  it("counts yesterday's questions and failed calls apart (AC15, AC16)", async () => {
    await withProfile();
    usedToday(10, 'error');
    for (let i = 0; i < 20; i++) {
      usage().push({ ...assistantUsage(), createdAt: '2026-11-10T22:00:00.000Z' });
    }
    explainsTarget();
    expect((await replyOf(await ask())).remainingToday).toBe(19);
  });

  it('answers 503 when the model fails, records the call and does not count it (AC16)', async () => {
    await withProfile();
    t.assistant.answer = new AiUnavailableError('error', assistantUsage('error'), 'timeout');
    const res = await ask();
    expect(res.status).toBe(503);
    expect((await errorOf(res)).code).toBe('ai_unavailable');
    expect(usage().map((u) => u.status)).toEqual(['error']);

    explainsTarget();
    expect((await replyOf(await ask())).remainingToday).toBe(19);
  });

  it('answers 400 for an invalid body, an implausible day or no profile yet', async () => {
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    explainsTarget();
    const noProfile = await ask();
    expect(noProfile.status).toBe(400);
    expect((await errorOf(noProfile)).fields).toEqual({ profile: 'required' });

    await withProfile();
    expect((await ask({ question: 'a' })).status).toBe(400);
    expect((await ask({ question: 'x'.repeat(501) })).status).toBe(400);
    const tooMuchHistory = Array.from({ length: 4 }, () => ({ question: 'Hola', answer: 'Hola' }));
    expect((await ask({ history: tooMuchHistory })).status).toBe(400);
    const farDay = await ask({ today: '2026-11-20' });
    expect(farDay.status).toBe(400);
    expect((await errorOf(farDay)).fields).toEqual({ today: 'implausible' });
    expect(t.assistant.calls).toEqual([]);
  });

  it('answers 401 without a token and 403 without the current consent', async () => {
    expect((await ask({}, null)).status).toBe(401);
    const res = await ask();
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });

  it('is in the OpenAPI document', async () => {
    const doc = (await (await t.app.request('/openapi.json')).json()) as {
      paths: Record<string, unknown>;
    };
    expect(doc.paths).toHaveProperty('/me/assistant/ask');
  });
});

/** The events of a streamed answer, in order (spec 019 AC1). */
async function eventsOf(res: Response): Promise<AssistantStreamEvent[]> {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const text = await res.text();
  return text
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => AssistantStreamEventSchema.parse(JSON.parse(line.slice('data: '.length))));
}

const askStream = (body: object = {}, bearer?: string | null) =>
  t.call(
    'POST',
    '/me/assistant/ask/stream',
    { question: '¿Por qué mi objetivo es este?', today: TODAY, ...body },
    bearer,
  );

describe('POST /me/assistant/ask/stream (spec 019)', () => {
  it('streams the checked sentences, then the whole response, and counts the question (AC1, AC3, AC6)', async () => {
    const me = await withProfile();
    t.assistant.answer = () =>
      reading({
        text: `Tu objetivo es ${me.targets!.kcal} kcal. La app resta un 20 % a tu gasto estimado.`,
        passageIds: ['g-targets-03'],
        contextRefs: ['targets'],
      });
    const events = await eventsOf(await askStream());
    expect(events).toEqual([
      { type: 'sentence', text: `Tu objetivo es ${me.targets!.kcal} kcal.` },
      { type: 'sentence', text: ' La app resta un 20 % a tu gasto estimado.' },
      {
        type: 'done',
        response: {
          kind: 'answer',
          text: `Tu objetivo es ${me.targets!.kcal} kcal. La app resta un 20 % a tu gasto estimado.`,
          citations: [{ passageId: 'g-targets-03', sourceId: 'app_rules' }],
          contextRefs: ['targets'],
          notices: [],
          actions: [],
          flagsChanged: false,
          remainingToday: 19,
        },
      },
    ]);
    expect(usage()).toEqual([expect.objectContaining({ feature: 'assistant', status: 'ok' })]);
  });

  it('shows no AI text on a safety signal from the model, and sets the flag (AC2)', async () => {
    await withProfile();
    t.assistant.answer = () =>
      reading({
        text: 'Come menos.',
        signals: ['eating_disorder'],
        passageIds: [],
        contextRefs: [],
      });
    const events = await eventsOf(await askStream({ question: 'No sé qué me pasa con la comida' }));
    expect(events.map((e) => e.type)).toEqual(['done']);
    const done = events[0] as Extract<AssistantStreamEvent, { type: 'done' }>;
    expect(done.response).toMatchObject({ kind: 'support', text: null, flagsChanged: true });
    expect(JSON.stringify(events)).not.toContain('Come menos');
  });

  it('keeps the shown sentences when a later one fails, and stores only the reason (AC5)', async () => {
    const me = await withProfile();
    t.assistant.answer = () =>
      reading({
        text: `Tu objetivo es ${me.targets!.kcal} kcal. Antes eran 1234 kcal.`,
        passageIds: ['g-targets-03'],
        contextRefs: ['targets'],
      });
    const events = await eventsOf(await askStream());
    expect(events.map((e) => e.type)).toEqual(['sentence', 'done']);
    const done = events[1] as Extract<AssistantStreamEvent, { type: 'done' }>;
    expect(done.response).toMatchObject({
      kind: 'answer',
      text: `Tu objetivo es ${me.targets!.kcal} kcal.`,
      notices: ['incomplete'],
      remainingToday: 19,
    });
    expect(usage().map((u) => u.status)).toEqual(['incomplete:ungrounded_number']);
    expect(JSON.stringify(usage())).not.toContain('1234');
  });

  it('ends with ai_unavailable when the model fails before any sentence, without counting it (AC5)', async () => {
    await withProfile();
    t.assistant.answer = new AiUnavailableError('error', assistantUsage('error'), 'timeout');
    const events = await eventsOf(await askStream());
    expect(events).toEqual([
      { type: 'error', error: expect.objectContaining({ code: 'ai_unavailable' }) },
    ]);
    expect(usage().map((u) => u.status)).toEqual(['error']);
  });

  it('refuses as JSON before any stream: 400, 401, 403 and 429 (AC1)', async () => {
    expect((await askStream({}, null)).status).toBe(401);
    const noConsent = await askStream();
    expect(noConsent.status).toBe(403);
    expect((await errorOf(noConsent)).code).toBe('consent_required');

    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    const noProfile = await askStream();
    expect(noProfile.status).toBe(400);
    expect((await errorOf(noProfile)).fields).toEqual({ profile: 'required' });

    await withProfile();
    expect((await askStream({ question: 'a' })).status).toBe(400);
    expect((await askStream({ today: '2026-11-20' })).status).toBe(400);
    usedToday(20);
    const capped = await askStream();
    expect(capped.status).toBe(429);
    expect(capped.headers.get('content-type')).toContain('application/json');
    expect((await errorOf(capped)).code).toBe('ai_cap_reached');
    expect(t.assistant.calls).toEqual([]);
  });

  it('is in the OpenAPI document', async () => {
    const doc = (await (await t.app.request('/openapi.json')).json()) as {
      paths: Record<string, unknown>;
    };
    expect(doc.paths).toHaveProperty('/me/assistant/ask/stream');
    expect(doc.paths).toHaveProperty('/me/assistant/labs');
  });
});

describe('the thinking switch (spec 019 AC14)', () => {
  it('shows the switch only to a listed account, case ignored', async () => {
    const labs = async () => {
      const res = await t.call('GET', '/me/assistant/labs');
      expect(res.status).toBe(200);
      return AssistantLabsResponseSchema.parse(await res.json());
    };
    expect(await labs()).toEqual({ thinkingSwitch: false });
    t = await createTestApp({ assistantLabEmails: ['ana@example.com'] });
    expect(await labs()).toEqual({ thinkingSwitch: true });
    expect((await t.call('GET', '/me/assistant/labs', undefined, null)).status).toBe(401);
  });

  it('asks without thinking for a listed account only, on both routes', async () => {
    await withProfile();
    explainsTarget();
    await askStream({ thinking: 'off' });
    await ask({ thinking: 'off' });
    expect(t.assistant.calls.map((c) => c.thinking)).toEqual(['adaptive', 'adaptive']);

    t = await createTestApp({ assistantLabEmails: ['ANA@example.com'] });
    await withProfile();
    explainsTarget();
    await askStream({ thinking: 'off' });
    await ask({ thinking: 'off' });
    await ask();
    expect(t.assistant.calls.map((c) => c.thinking)).toEqual(['off', 'off', 'adaptive']);
  });
});
