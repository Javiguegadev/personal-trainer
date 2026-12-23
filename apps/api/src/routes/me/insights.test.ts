import { AiUnavailableError } from '@pt/ai';
import {
  ApiErrorSchema,
  CONSENT_VERSION,
  ExportResponseSchema,
  InsightsAiSliceSchema,
  WeeklyInsightsResponseSchema,
  WeeklyInsightsSchema,
  type InsightsAiOutput,
  type InsightsAiSlice,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { describe, expect, it } from 'vitest';
import {
  USER_ID,
  createTestApp,
  insightsUsage,
  profileInput,
  type TestAppOptions,
} from '../../test/fakes';
import { linked, workout } from '../../test/pro-fixtures';

/**
 * The weekly insights (spec 035). The profile is saved on 11 November 2026, so the first review is on Monday
 * 7 December, of the week of 30 November.
 */
const EMAIL = 'ana@example.com';
const TODAY = '2026-12-07';
const WEEK = '2026-11-30';
const BASE = '/me/insights';

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

async function setup(options: TestAppOptions & { lab?: boolean; logs?: boolean } = {}) {
  const t = await createTestApp(options);
  t.store.invites.add(EMAIL);
  if (options.lab !== false) t.store.labInvites.add(EMAIL);
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  expect((await t.call('PUT', '/me/profile', profileInput())).status).toBe(200);
  if (options.logs !== false) {
    // 7 h 30 min a night until the reviewed week, 6 h 30 min in it; 60 min a week, then 200.
    t.store.rows(USER_ID).checkins = Array.from({ length: 56 }, (_, i) => {
      const localDate = addDays('2026-10-12', i);
      return {
        localDate,
        sleepMinutes: localDate < WEEK ? 450 : 390,
        source: 'manual' as const,
        stress: 'normal' as const,
        workShift: null,
        shiftStartMinute: null,
        shiftEndMinute: null,
        recordedAt: `${localDate}T07:00:00.000Z`,
        deletedAt: null,
      };
    });
    for (let w = 0; w < 8; w++) {
      const monday = addDays('2026-10-12', 7 * w);
      await t.store.upsertWorkout(USER_ID, {
        ...workout(monday),
        minutes: monday === WEEK ? 200 : 60,
      });
    }
  }
  t.clock.now = new Date(`${TODAY}T10:00:00Z`);
  return { ...t, labToken: await t.tokens.sign({ email: EMAIL }) };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const read = async (t: Setup, today = TODAY) => {
  const res = await t.call('GET', `${BASE}?today=${today}`, undefined, t.labToken);
  expect(res.status).toBe(200);
  return WeeklyInsightsResponseSchema.parse(await res.json());
};
const write = (t: Setup, locale = 'es', week = WEEK) =>
  t.call('POST', `${BASE}/${week}/texts`, { locale }, t.labToken);
const written = async (res: Response) => {
  expect(res.status).toBe(200);
  return WeeklyInsightsSchema.parse(await res.json());
};

const words = (slice: InsightsAiSlice): InsightsAiOutput => ({
  opening:
    slice.locale === 'es' ? 'Tu descanso y tus entrenos se han movido.' : 'Your weeks have moved.',
  facts: slice.facts.map(({ ref }) => ({
    ref,
    text: slice.locale === 'es' ? 'Es un cambio frente a otras semanas.' : 'It is a change.',
    idea: null,
    cited: [],
  })),
});

describe('auth and consent (spec 035)', () => {
  it.each([
    ['GET', `${BASE}?today=2026-11-11`],
    ['POST', `${BASE}/${WEEK}/texts`],
  ])('%s %s answers 401 without a token and 403 without consent', async (method, path) => {
    const t = await createTestApp();
    const body = method === 'POST' ? { locale: 'es' } : undefined;
    expect((await t.call(method, path, body, null)).status).toBe(401);
    const res = await t.call(method, path, body);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});

describe('GET /me/insights (AC1 to AC6, AC12)', () => {
  it('computes the facts of the last complete week once and stores them', async () => {
    const t = await setup();
    const first = await read(t);
    expect(first.insights).toMatchObject({ weekStart: WEEK, rulesVersion: 'insights-v1' });
    expect(first.insights!.patterns.map((p) => p.kind).sort()).toEqual([
      'sleep_change',
      'training_change',
    ]);
    expect(first.insights!.patterns.find((p) => p.kind === 'sleep_change')).toMatchObject({
      averageMinutes: 390,
      beforeMinutes: 450,
    });
    expect(first.insights!.missing).toContain('food');
    expect(first).toMatchObject({ history: [], textsAvailable: true });
    // A log added later rewrites nothing
    t.store.rows(USER_ID).checkins = [];
    expect((await read(t)).insights).toEqual(first.insights);
  });

  it('gives the week before as history the week after', async () => {
    const t = await setup();
    const first = await read(t);
    t.clock.now = new Date('2026-12-14T10:00:00Z');
    const next = await read(t, '2026-12-14');
    expect(next.insights!.weekStart).toBe(TODAY);
    expect(next.history).toEqual([first.insights]);
  });

  it('has none before the first review, nor with an eating-disorder signal, stored or not', async () => {
    const t = await setup();
    t.clock.now = new Date('2026-11-25T10:00:00Z');
    const none = { insights: null, history: [], textsAvailable: false };
    expect(await read(t, '2026-11-25')).toEqual(none);
    t.clock.now = new Date(`${TODAY}T10:00:00Z`);
    expect((await read(t)).insights).not.toBeNull();
    t.store.rows(USER_ID).profile!.safetyFlags = ['ed_soft_stop'];
    expect(await read(t)).toEqual(none);
    expect((await write(t)).status).toBe(404);
    expect(t.insightModel.calls).toEqual([]);
  });

  it('refuses a date far from the server one', async () => {
    const t = await setup({ logs: false });
    const res = await t.call('GET', `${BASE}?today=2026-12-20`);
    expect(res.status).toBe(400);
  });

  it('tells what a linked professional looks after without an idea (AC14)', async () => {
    const t = await setup();
    t.clock.now = new Date('2026-11-11T10:00:00Z');
    await linked(t, ['training']);
    t.clock.now = new Date(`${TODAY}T10:00:00Z`);
    const { patterns } = (await read(t)).insights!;
    expect(patterns.find((p) => p.kind === 'training_change')!.limits).toContain('no_idea');
    expect(patterns.find((p) => p.kind === 'sleep_change')!.limits).toEqual([]);
  });
});

describe('POST /me/insights/{weekStart}/texts (AC7 to AC10)', () => {
  it('writes the texts once, from a slice without personal data (AC16)', async () => {
    const t = await setup();
    t.insightModel.answer = words;
    const { insights } = await read(t);
    const first = await written(await write(t));
    expect(first).toMatchObject({ patterns: insights!.patterns, texts: { locale: 'es' } });
    expect(first.texts!.facts).toHaveLength(2);
    expect(await written(await write(t))).toEqual(first);
    expect((await read(t)).insights).toEqual(first);
    expect(t.insightModel.calls).toHaveLength(1);

    const [slice] = t.insightModel.calls;
    expect(InsightsAiSliceSchema.strict().safeParse(slice).success).toBe(true);
    expect(Object.keys(slice!).sort()).toEqual(['ageBand', 'facts', 'focus', 'goal', 'locale']);
    expect(Object.keys(slice!.facts[0]!).sort()).toEqual([
      'coincidence',
      'fact',
      'ideaAllowed',
      'kind',
      'passages',
      'ref',
    ]);
    expect(slice!.facts.map((f) => f.fact)).toContain(
      'Has dormido alrededor de 6 h 30 min de media, 1 h menos que en las semanas anteriores.',
    );
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([{ feature: 'weekly_insights' }]);
  });

  it('refuses the beta plan and offers it nothing', async () => {
    const t = await setup({ lab: false });
    expect(await read(t)).toMatchObject({ textsAvailable: false });
    const res = await write(t);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('not_entitled');
  });

  it('keeps the fixed wording after a failure, and stops at 3 calls a week', async () => {
    const t = await setup();
    t.insightModel.answer = new AiUnavailableError('error', insightsUsage('error'), 'timeout');
    await read(t);
    for (let i = 0; i < 4; i++) expect((await written(await write(t))).texts).toBeNull();
    expect(t.insightModel.calls).toHaveLength(3);
    expect((await read(t)).textsAvailable).toBe(false);
  });

  it('keeps nothing when no text passes the checks of core (AC9)', async () => {
    const t = await setup();
    t.insightModel.answer = (slice) => ({
      opening: 'Debes dormir 9 h.',
      facts: slice.facts.map(({ ref }) => ({
        ref,
        text: 'Debes dormir 9 h.',
        idea: null,
        cited: [],
      })),
    });
    await read(t);
    expect((await written(await write(t))).texts).toBeNull();
  });

  it('makes no call and takes none of the week when the budget is spent', async () => {
    const t = await setup({ aiDailyBudgetUsd: 2 });
    t.insightModel.answer = words;
    await read(t);
    t.store.orphanAiUsage.push({
      ...insightsUsage(),
      costUsd: 1.6,
      createdAt: `${TODAY}T09:00:00.000Z`,
    });
    expect((await written(await write(t))).texts).toBeNull();
    expect(t.insightModel.calls).toEqual([]);
    t.store.orphanAiUsage = [];
    expect((await written(await write(t))).texts).not.toBeNull();
  });

  it('writes again in another language, within the same calls (AC10)', async () => {
    const t = await setup();
    t.insightModel.answer = words;
    await read(t);
    await write(t);
    expect((await written(await write(t, 'en'))).texts!.locale).toBe('en');
    expect(t.insightModel.calls).toHaveLength(2);
  });

  it('answers 429 past the daily cap, 404 for another week and 400 for a day that is no Monday', async () => {
    const t = await setup();
    await read(t);
    expect((await write(t, 'es', '2026-11-23')).status).toBe(404);
    expect((await write(t, 'es', '2026-12-01')).status).toBe(400);
    expect((await write(t, 'fr')).status).toBe(400);
    for (let i = 0; i < 10; i++) {
      await t.store.recordAiUsage(USER_ID, insightsUsage(), t.clock.now);
    }
    const res = await write(t);
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('ai_cap_reached');
  });
});

describe('the user’s data (AC16)', () => {
  it('goes in the export and leaves with the account', async () => {
    const t = await setup();
    t.insightModel.answer = words;
    await read(t);
    await write(t);
    const res = await t.call('GET', '/me/export', undefined, t.labToken);
    const exported = ExportResponseSchema.parse(await res.json());
    expect(exported.weeklyInsights).toMatchObject([{ weekStart: WEEK, texts: { locale: 'es' } }]);
    expect(exported.weeklyInsights[0]).not.toHaveProperty('aiCalls');
    expect((await t.call('DELETE', '/me', undefined, t.labToken)).status).toBe(204);
    expect(t.store.insights.rows).toEqual([]);
  });
});
