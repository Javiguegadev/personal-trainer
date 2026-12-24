import {
  CONSENT_VERSION,
  type AssistantAskRequestBody,
  type AssistantAskResponse,
  type CoachStep,
  type PlanId,
} from '@pt/contracts';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import {
  askAssistantMutationOptions,
  assistantKeys,
  coachNotice,
  coachRemainingToday,
  readConversation,
  withReply,
  withSentence,
  withStep,
  type AssistantConversation,
} from './assistant';
import { createApiClient, isApiError } from './client';
import { MOCK_PLAN_KEY } from './mock/ai-jobs';
import { createMockApiClient } from './mock/backend';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { profileInput } from './test/fixtures';

/** The coach on the device and in the mock (spec 033). */

const NOW = new Date('2026-11-11T10:00:00.000Z');
const TODAY = '2026-11-11';

const body = (question: string, over: Partial<AssistantAskRequestBody> = {}) => ({
  question,
  today: TODAY,
  locale: 'es' as const,
  coach: true,
  ...over,
});

async function setup(plan: PlanId = 'beta_premium', profile: Partial<typeof profileInput> = {}) {
  const values = new Map([[MOCK_PLAN_KEY, JSON.stringify({ plan })]]);
  const token = mockAccessToken(mockUserFromEmail('ana@example.com'));
  const api = createMockApiClient({
    getAccessToken: async () => token,
    now: () => NOW,
    sentenceMs: 0,
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
      removeItem: (key) => void values.delete(key),
    },
  });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile({ ...profileInput, ...profile });
  const ask = async (question: string, over: Partial<AssistantAskRequestBody> = {}) => {
    const steps: CoachStep[] = [];
    const sentences: string[] = [];
    const response = await api.askAssistantStream(body(question, over), {
      onSentence: (s) => sentences.push(s),
      onStep: (s) => steps.push(s),
    });
    return { response, steps, sentences };
  };
  return { api, ask };
}

describe('mock backend: coach (spec 033)', () => {
  it('names foods with their values, its steps and its own count (AC1, AC15, AC16)', async () => {
    const { api, ask } = await setup();
    const { response, steps, sentences } = await ask('¿Qué puedo cenar con más proteína?');
    expect(steps).toEqual(['reading', 'foods', 'writing']);
    expect(response).toMatchObject({
      kind: 'answer',
      remainingToday: 20,
      actions: ['open_menu'],
      coach: { answered: true, unavailable: null, remainingToday: 4 },
    });
    expect(response.coach!.foods.length).toBeGreaterThan(0);
    expect(sentences.join('')).toBe(response.text);
    expect((await api.getEntitlements()).features.coach).toEqual({ cap: 5, remaining: 4 });
  });

  it('leaves `beta`, and a request without `coach`, as they were (AC1, AC4)', async () => {
    const free = await (await setup('beta')).ask('¿Cuánta proteína necesito?');
    expect(free.steps).toEqual([]);
    expect(free.response).not.toHaveProperty('coach');
    const old = await (await setup()).ask('¿Cuánta proteína necesito?', { coach: false });
    expect(old.response).not.toHaveProperty('coach');
  });

  it('goes on with the assistant when the cap or the budget is spent, or the coach fails (AC2, AC3)', async () => {
    const { ask } = await setup();
    const budget = await ask('¿Cuánta proteína necesito? [presupuesto]');
    expect(budget.steps).toEqual([]);
    expect(budget.response.coach).toMatchObject({ answered: false, unavailable: 'budget' });

    const failed = await ask('¿Cuánta proteína necesito? [coach 503]');
    expect(failed.response).toMatchObject({
      kind: 'answer',
      coach: { answered: false, unavailable: null, remainingToday: 5 },
    });

    for (let i = 0; i < 5; i++) await ask('¿Cuánta proteína necesito?');
    const capped = await ask('¿Cuánta proteína necesito?');
    expect(capped.response).toMatchObject({
      remainingToday: 17,
      coach: { answered: false, unavailable: 'cap', remainingToday: 0 },
    });
  });

  it('says when there are too few weeks, and warns under a supplement (AC6, AC13)', async () => {
    const { ask } = await setup();
    const progress = await ask('¿Cómo he progresado estas semanas?');
    expect(progress.steps).toContain('stats');
    expect(progress.response).toMatchObject({ kind: 'answer', contextRefs: ['history'] });
    const creatine = await ask('¿Me ayuda la creatina?');
    expect(creatine.response).toMatchObject({ kind: 'answer', notices: ['caution'] });
  });

  it('sends a menu to its screen and names exercises to swap (AC9, AC14)', async () => {
    const { ask } = await setup();
    expect((await ask('Hazme un menú')).response).toMatchObject({
      kind: 'out_of_scope',
      actions: ['open_menu'],
    });
    const swap = await ask('Dame una alternativa a press banca');
    expect(swap.response.actions).toEqual(['open_routine']);
    expect(swap.response.coach!.exercises).toHaveLength(2);
  });

  it('names no food its data cannot check against an allergy (AC8)', async () => {
    const { ask } = await setup('beta_premium', {
      dietaryPrefs: { dietType: 'omnivore', allergies: ['huevo'], dislikes: [], restrictions: [] },
    });
    expect((await ask('¿Qué puedo cenar?')).response.kind).toBe('no_source');
  });

  it('gives support with no coach text, and then never the coach (AC4, AC11)', async () => {
    const { ask } = await setup();
    const support = await ask('Vomito después de comer para no engordar');
    expect(support.response).toMatchObject({ kind: 'support', text: null, flagsChanged: true });
    expect(support.steps).toEqual([]);
    const after = await ask('¿Me ayuda dormir?');
    expect(after.steps).toEqual([]);
    expect(after.response.coach).toMatchObject({ answered: false, unavailable: null });
  });
});

describe('the coach on the device (spec 033 AC15, AC18)', () => {
  const response: AssistantAskResponse = {
    kind: 'answer',
    text: 'Hola.',
    citations: [],
    contextRefs: [],
    notices: [],
    actions: [],
    flagsChanged: false,
    remainingToday: 20,
    coach: { answered: true, unavailable: null, remainingToday: 2, foods: [], exercises: [] },
  };
  const asked: AssistantConversation = {
    entries: [
      {
        id: 'q',
        question: 'x?',
        topic: null,
        askedAt: NOW.toISOString(),
        reply: null,
        failure: null,
      },
    ],
    remaining: null,
  };

  it('shows the step until the first sentence, then keeps the coach side of the reply', () => {
    const stepped = withStep(asked, 'q', 'foods');
    expect(stepped.entries[0]?.step).toBe('foods');
    expect(withSentence(stepped, 'q', 'Hola.').entries[0]).not.toHaveProperty('step');
    const replied = withReply(stepped, 'q', response, NOW);
    expect(replied.entries[0]).not.toHaveProperty('step');
    expect(replied.entries[0]?.reply?.coach).toEqual(response.coach);
  });

  it('counts the coach answers left on the UTC day of the reply', () => {
    // A conversation saved before spec 033 has no count.
    expect(coachRemainingToday(asked, NOW)).toBeNull();
    const replied = withReply(asked, 'q', response, NOW);
    expect(coachRemainingToday(replied, NOW)).toBe(2);
    expect(coachRemainingToday(replied, new Date('2026-11-12T00:00:00.000Z'))).toBeNull();
    // A later reply without the coach's side keeps it.
    const plain = { ...response, coach: undefined };
    expect(coachRemainingToday(withReply(replied, 'q', plain, NOW), NOW)).toBe(2);
  });

  it('knows from the first sentence that the coach is writing (AC1)', () => {
    const writing = withSentence(withStep(asked, 'q', 'writing'), 'q', 'Hola.');
    expect(writing.entries[0]?.coachWriting).toBe(true);
    // The assistant after a failed coach: a `reading` step, then its text.
    const reading = withSentence(withStep(asked, 'q', 'reading'), 'q', 'Hola.');
    expect(reading.entries[0]?.coachWriting).toBeUndefined();
  });

  it('says once a day why the assistant goes on, never under support (AC2)', () => {
    const entry = (
      askedAt: string,
      unavailable: 'cap' | 'budget' | null,
      kind: 'answer' | 'support' = 'answer',
    ) => ({
      ...asked.entries[0]!,
      askedAt,
      reply: {
        ...response,
        kind,
        coach: { ...response.coach!, answered: false, unavailable },
      },
    });
    const entries = [
      entry('2026-11-11T09:00:00.000Z', null),
      entry('2026-11-11T09:01:00.000Z', 'cap', 'support'),
      entry('2026-11-11T09:02:00.000Z', 'cap'),
      entry('2026-11-11T09:03:00.000Z', 'cap'),
      entry('2026-11-11T09:04:00.000Z', 'budget'),
      entry('2026-11-12T09:00:00.000Z', 'cap'),
    ];
    expect(entries.map((_, i) => coachNotice(entries, i))).toEqual([
      null,
      null,
      'cap',
      null,
      'budget',
      'cap',
    ]);
  });

  it('asks with `coach: true` and reports the steps', async () => {
    const { api } = await setup();
    const sent: AssistantAskRequestBody[] = [];
    const queryClient = new QueryClient();
    const seen = new Set<string | undefined>();
    queryClient.getQueryCache().subscribe(() => {
      seen.add(readConversation(queryClient).entries[0]?.step);
    });
    await new MutationObserver(
      queryClient,
      askAssistantMutationOptions(
        {
          ...api,
          askAssistantStream: (request, handlers) => {
            sent.push(request);
            return api.askAssistantStream(request, handlers);
          },
        },
        queryClient,
        () => NOW,
      ),
    ).mutate({
      id: 'q',
      question: '¿Qué puedo cenar?',
      topic: null,
      today: TODAY,
      locale: 'es',
      askedAt: NOW.toISOString(),
    });
    expect(sent[0]?.coach).toBe(true);
    expect([...seen]).toEqual(expect.arrayContaining(['reading', 'foods', 'writing']));
    expect(queryClient.getQueryData(assistantKeys.conversation)).toMatchObject({
      coachRemaining: { count: 4 },
    });
  });
});

describe('askAssistantStream: step events (spec 033 AC15)', () => {
  it('reports each step, and works without a handler', async () => {
    const events = [
      { type: 'step', step: 'stats' },
      { type: 'error', error: { code: 'ai_unavailable', message: 'x' } },
    ];
    const api = createApiClient({
      baseUrl: 'https://api.test',
      fetchImpl: async () =>
        new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')),
    });
    const steps: CoachStep[] = [];
    const failed = (error: unknown) => isApiError(error, 'ai_unavailable');
    await expect(
      api.askAssistantStream(body('¿Qué tal?'), {
        onSentence: () => undefined,
        onStep: (s) => steps.push(s),
      }),
    ).rejects.toSatisfy(failed);
    expect(steps).toEqual(['stats']);
    await expect(
      api.askAssistantStream(body('¿Qué tal?'), { onSentence: () => undefined }),
    ).rejects.toSatisfy(failed);
  });
});
