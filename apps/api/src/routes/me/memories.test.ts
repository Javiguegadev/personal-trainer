import { AiUnavailableError } from '@pt/ai';
import {
  ApiErrorSchema,
  CONSENT_VERSION,
  CronDailyResponseSchema,
  ExportResponseSchema,
  MEMORY_LIMITS,
  MemoryListResponseSchema,
  MemoryProposeResponseSchema,
  MemorySaveResponseSchema,
  type MealItem,
  type MemoryReading,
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
  memoryUsage,
  profileInput,
} from '../../test/fakes';

/** The AI's memory (spec 032): proposals, decisions, patterns, the switch and the three prompts. */

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

async function withProfile(app = t, bearer?: string) {
  const consent = { kind: 'health_data', version: CONSENT_VERSION };
  expect((await app.call('POST', '/me/consent', consent, bearer)).status).toBe(204);
  expect((await app.call('PUT', '/me/profile', profileInput(), bearer)).status).toBe(200);
}

beforeEach(async () => {
  t = await createTestApp();
  t.store.catalog = catalogFixture();
  await withProfile();
});

const finds = (...items: MemoryReading['items']) => {
  t.memoryModel.answer = { items };
};
const PRESS = { kind: 'training', text: 'No te gusta la prensa' } as const;

async function propose(text = 'No me gusta la prensa, ¿qué hago?') {
  const res = await t.call('POST', '/me/memories/propose', {
    text,
    source: 'assistant',
    locale: 'es',
  });
  expect(res.status).toBe(200);
  return MemoryProposeResponseSchema.parse(await res.json());
}

async function list(bearer?: string) {
  const path = `/me/memories?today=${TODAY}&timeZone=Europe/Madrid`;
  const res = await t.call('GET', path, undefined, bearer);
  expect(res.status).toBe(200);
  return MemoryListResponseSchema.parse(await res.json());
}

const decide = (id: string, body: object) => t.call('POST', `/me/memories/${id}/decision`, body);
const decidePattern = (body: object) =>
  t.call('POST', '/me/memories/patterns/decision', {
    today: TODAY,
    timeZone: 'Europe/Madrid',
    ...body,
  });
const savedOf = async (res: Response) => {
  expect(res.status).toBe(200);
  return MemorySaveResponseSchema.parse(await res.json()).memory;
};

/** A proposal confirmed as it was made. */
async function remembered(item: MemoryReading['items'][number] = PRESS) {
  finds(item);
  const [proposal] = (await propose()).proposals;
  return (await savedOf(await decide(proposal!.id, { decision: 'remember' })))!;
}

/** The same food at breakfast on the last `days` days. */
function usualBreakfast(days: number, foodId: string = FOOD.bread, label = 'Pan') {
  for (let i = 0; i < days; i++) {
    const item: MealItem & { deleted: boolean } = {
      id: `50000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      localDate: addDays(TODAY, -i),
      mealType: 'breakfast',
      foodId,
      servingId: null,
      servings: null,
      servingLabel: null,
      grams: 60,
      unit: 'g',
      label,
      nutrients: { kcal: 150, proteinG: 5, carbsG: 30, fatG: 1, fiberG: 2 },
      inputMethod: 'search',
      plannedItemId: null,
      recordedAt: NOW.toISOString(),
      deleted: false,
    };
    t.store.rows(USER_ID).mealItems.push(item);
  }
}

describe('access', () => {
  const routes: [string, string, object?][] = [
    ['GET', `/me/memories?today=${TODAY}&timeZone=Europe/Madrid`],
    ['POST', '/me/memories/propose', { text: 'x', source: 'assistant', locale: 'es' }],
    ['POST', `/me/memories/${FOOD.egg}/decision`, { decision: 'dismiss' }],
    [
      'POST',
      '/me/memories/patterns/decision',
      { patternKey: 'k', decision: 'dismiss', today: TODAY, timeZone: 'Europe/Madrid' },
    ],
    ['PATCH', `/me/memories/${FOOD.egg}`, { text: 'x' }],
    ['DELETE', `/me/memories/${FOOD.egg}`],
    ['DELETE', '/me/memories'],
    ['PUT', '/me/memories/settings', { enabled: false }],
  ];

  it.each(routes)('%s %s is 401 without a session and 403 without consent', async (...route) => {
    const [method, path, body] = route;
    expect((await t.call(method, path, body, null)).status).toBe(401);
    const other = await t.tokens.sign({ sub: OTHER_USER_ID });
    const res = await t.call(method, path, body, other);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });

  it('refuses a far `today` and an unknown time zone', async () => {
    const far = await t.call('GET', '/me/memories?today=2020-01-01&timeZone=Europe/Madrid');
    expect(far.status).toBe(400);
    const zone = await t.call('GET', `/me/memories?today=${TODAY}&timeZone=Mars/Base`);
    expect(zone.status).toBe(400);
  });
});

describe('POST /me/memories/propose', () => {
  it('stores what passes the screen as waiting and records the call (AC1)', async () => {
    finds(PRESS);
    const { proposals, pointers } = await propose();
    expect(proposals).toMatchObject([
      { category: 'training', text: PRESS.text, source: 'assistant', status: 'proposed' },
    ]);
    expect(pointers).toEqual([]);
    expect((await list()).proposals).toEqual(proposals);
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([{ feature: 'memory', status: 'ok' }]);
  });

  it('keeps nothing of a refused text but a count, and points to a field (AC4)', async () => {
    finds(
      { kind: 'other', text: 'Tienes diabetes' },
      { kind: 'dislikes', text: 'No comes pescado' },
    );
    expect(await propose()).toEqual({ proposals: [], pointers: [{ target: 'dislikes' }] });
    expect(t.store.memory.rows).toEqual([]);
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([{ status: 'screened:1' }]);
  });

  it('never calls the model for a safety term, with the switch off or at the cap (AC2, AC3, AC12)', async () => {
    finds(PRESS);
    const nothing = { proposals: [], pointers: [] };
    expect(await propose('Me provoco el vómito después de cenar')).toEqual(nothing);
    await t.call('PUT', '/me/memories/settings', { enabled: false });
    expect(await propose()).toEqual(nothing);
    await t.call('PUT', '/me/memories/settings', { enabled: true });
    for (let i = 0; i < MEMORY_LIMITS.perDay; i++) {
      t.store.rows(USER_ID).aiUsage.push({ ...memoryUsage(), createdAt: NOW.toISOString() });
    }
    expect(await propose()).toEqual(nothing);
    expect(t.memoryModel.calls).toEqual([]);
  });

  it('answers empty when the model fails, and records it (AC2)', async () => {
    t.memoryModel.answer = new AiUnavailableError('error', memoryUsage('error'), 'memory: error');
    expect(await propose()).toEqual({ proposals: [], pointers: [] });
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([{ feature: 'memory', status: 'error' }]);
  });

  it('answers empty over the global budget, without a call', async () => {
    t = await createTestApp({ aiDailyBudgetUsd: 1 });
    await withProfile();
    finds(PRESS);
    t.store
      .rows(USER_ID)
      .aiUsage.push({ ...memoryUsage(), costUsd: 1, createdAt: NOW.toISOString() });
    expect(await propose()).toEqual({ proposals: [], pointers: [] });
    expect(t.memoryModel.calls).toEqual([]);
  });

  it('does not repeat a waiting, active, edited or dismissed one (AC6)', async () => {
    finds(PRESS);
    const [first] = (await propose()).proposals;
    expect((await propose()).proposals).toEqual([]);
    const edited = 'Prefieres sentadilla a prensa';
    await savedOf(await decide(first!.id, { decision: 'remember', text: edited }));
    finds({ ...PRESS, text: 'No te gusta la PRENSA.' });
    expect((await propose()).proposals).toEqual([]);
    finds({ ...PRESS, text: edited });
    expect((await propose()).proposals).toEqual([]);

    finds({ kind: 'other', text: 'Prefieres respuestas cortas' });
    const [other] = (await propose()).proposals;
    expect(await savedOf(await decide(other!.id, { decision: 'dismiss' }))).toBeNull();
    expect((await propose()).proposals).toEqual([]);
  });

  it('keeps at most ten waiting', async () => {
    for (let i = 0; i < MEMORY_LIMITS.proposedMax + 1; i++) {
      finds({ kind: 'training', text: `Te gusta el ejercicio ${'abcdefghijkl'[i]}` });
      await propose();
    }
    expect((await list()).proposals).toHaveLength(MEMORY_LIMITS.proposedMax);
  });
});

describe('decisions and edits (AC8–AC11)', () => {
  it('remembers with or without an edit, and repeats safely', async () => {
    finds(PRESS);
    const [proposal] = (await propose()).proposals;
    const body = { decision: 'remember', text: 'Prefieres sentadilla' };
    const memory = await savedOf(await decide(proposal!.id, body));
    expect(memory).toMatchObject({ status: 'active', edited: true, text: 'Prefieres sentadilla' });
    expect(await savedOf(await decide(proposal!.id, body))).toEqual(memory);
    expect((await list()).active).toEqual([memory]);
  });

  it('erases the text of a dismissed one', async () => {
    finds(PRESS);
    const [proposal] = (await propose()).proposals;
    await decide(proposal!.id, { decision: 'dismiss' });
    expect(t.store.memory.rows).toMatchObject([{ status: 'dismissed', text: null }]);
    expect(await list()).toMatchObject({ proposals: [], active: [] });
    expect((await decide(proposal!.id, { decision: 'remember' })).status).toBe(404);
  });

  it('refuses a text the screen does not keep, with the reason', async () => {
    finds(PRESS);
    const [proposal] = (await propose()).proposals;
    const res = await decide(proposal!.id, { decision: 'remember', text: 'Tengo asma' });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toMatchObject({
      code: 'memory_not_allowed',
      fields: { text: 'health' },
    });
    const { id } = await remembered({ kind: 'other', text: 'Prefieres respuestas cortas' });
    const patch = await t.call('PATCH', `/me/memories/${id}`, { text: 'Peso 80 kg' });
    expect((await errorOf(patch)).fields).toEqual({ text: 'amounts' });
  });

  it('stops at thirty active', async () => {
    for (let i = 0; i < MEMORY_LIMITS.activeMax; i++) {
      const at = new Date(NOW.getTime() - i * 1000);
      await t.store.memory.decideMemoryPattern(
        USER_ID,
        {
          category: 'other',
          text: `n${i}`,
          status: 'active',
          patternKey: `${i}`,
          textHash: `${i}`,
        },
        at,
      );
    }
    finds(PRESS);
    const [proposal] = (await propose()).proposals;
    const res = await decide(proposal!.id, { decision: 'remember' });
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('memory_limit');
    expect(await savedOf(await decide(proposal!.id, { decision: 'dismiss' }))).toBeNull();
  });

  it('edits, deletes one and deletes all with the hashes', async () => {
    const { id } = await remembered();
    const patch = await t.call('PATCH', `/me/memories/${id}`, { text: 'Prefieres sentadilla' });
    expect(await savedOf(patch)).toMatchObject({ edited: true, text: 'Prefieres sentadilla' });
    expect((await t.call('DELETE', `/me/memories/${id}`)).status).toBe(204);
    expect(t.store.memory.rows).toEqual([]);

    finds(PRESS);
    const [proposal] = (await propose()).proposals;
    await decide(proposal!.id, { decision: 'dismiss' });
    expect((await t.call('DELETE', '/me/memories')).status).toBe(204);
    expect((await propose()).proposals).toHaveLength(1);
  });

  it("never touches another user's memory", async () => {
    const { id } = await remembered();
    const other = await t.tokens.sign({ sub: OTHER_USER_ID });
    await withProfile(t, other);
    const patch = await t.call('PATCH', `/me/memories/${id}`, { text: 'x' }, other);
    expect(patch.status).toBe(404);
    await t.call('DELETE', `/me/memories/${id}`, undefined, other);
    await t.call('DELETE', '/me/memories', undefined, other);
    expect((await list(other)).active).toEqual([]);
    expect((await list()).active).toHaveLength(1);
  });
});

describe('patterns of the logs (AC5)', () => {
  const key = `usual_food:breakfast:${FOOD.bread}`;

  it('shows a usual food, remembers it with the text shown, and not again once deleted', async () => {
    usualBreakfast(8);
    expect((await list()).patterns).toMatchObject([{ kind: 'usual_food', key }]);
    const res = await decidePattern({
      patternKey: key,
      decision: 'remember',
      text: 'Sueles desayunar pan',
    });
    const memory = await savedOf(res);
    expect(memory).toMatchObject({ category: 'food', source: 'pattern', status: 'active' });
    expect((await list()).patterns).toEqual([]);
    await t.call('DELETE', `/me/memories/${memory!.id}`);
    expect(t.store.memory.rows).toMatchObject([{ status: 'dismissed', text: null }]);
    expect(await list()).toMatchObject({ patterns: [], active: [] });
  });

  it('dismisses one, and refuses a pattern the logs do not show or a text not allowed', async () => {
    usualBreakfast(8);
    const unknown = { patternKey: 'usual_food:dinner:x', decision: 'dismiss' };
    expect((await decidePattern(unknown)).status).toBe(404);
    const health = { patternKey: key, decision: 'remember', text: 'Tienes diabetes' };
    expect((await decidePattern(health)).status).toBe(400);
    expect(await savedOf(await decidePattern({ patternKey: key, decision: 'dismiss' }))).toBeNull();
    expect((await list()).patterns).toEqual([]);
  });

  it('never reads a drink, an own food or anything with the switch off (AC12)', async () => {
    usualBreakfast(8, FOOD.cola, 'Refresco de cola');
    expect((await list()).patterns).toEqual([]);
    t.store.rows(USER_ID).mealItems.length = 0;
    usualBreakfast(8, 'f9000000-0000-4000-8000-000000000001', 'Mi mezcla');
    expect((await list()).patterns).toEqual([]);
    t.store.rows(USER_ID).mealItems.length = 0;
    usualBreakfast(8);
    await t.call('PUT', '/me/memories/settings', { enabled: false });
    expect(await list()).toMatchObject({ enabled: false, patterns: [] });
  });
});

describe('use and privacy', () => {
  const ask = () =>
    t.call('POST', '/me/assistant/ask', {
      question: '¿Por qué mi objetivo es este?',
      today: TODAY,
    });

  it('gives the assistant only the confirmed ones, and none with the switch off (AC12, AC14)', async () => {
    t.assistant.answer = () => ({
      kind: 'no_source',
      text: '',
      passageIds: [],
      contextRefs: [],
      signals: [],
      dataEntry: null,
      language: 'es',
    });
    await remembered();
    finds({ kind: 'other', text: 'Prefieres respuestas cortas' });
    await propose();
    await ask();
    expect(t.assistant.calls[0]!.context.memories).toEqual([
      { category: 'training', text: PRESS.text },
    ]);
    await t.call('PUT', '/me/memories/settings', { enabled: false });
    await ask();
    expect(t.assistant.calls[1]!.context.memories).toEqual([]);
    expect((await list()).active).toHaveLength(1);
  });

  it('exports every state and deletes them with the account (AC18)', async () => {
    await remembered();
    finds({ kind: 'other', text: 'Prefieres respuestas cortas' });
    const [proposal] = (await propose()).proposals;
    await decide(proposal!.id, { decision: 'dismiss' });
    const res = await t.call('GET', '/me/export');
    const body = ExportResponseSchema.parse(await res.json());
    expect(body.memoryEnabled).toBe(true);
    expect(body.memories.map((m) => [m.status, m.text]).sort()).toEqual([
      ['active', PRESS.text],
      ['dismissed', null],
    ]);
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.store.memory.rows).toEqual([]);
  });

  it('the daily cron deletes the proposals nobody answered in 30 days', async () => {
    t = await createTestApp({ cronSecret: 'cron-secret' });
    await withProfile();
    await remembered();
    finds({ kind: 'other', text: 'Prefieres respuestas cortas' });
    await propose();
    t.clock.now = new Date(NOW.getTime() + MEMORY_LIMITS.proposedDays * 86_400_000 + 1000);
    const res = await t.call('GET', '/internal/cron/daily', undefined, 'cron-secret');
    expect(CronDailyResponseSchema.parse(await res.json()).deletedMemories).toBe(1);
    expect(t.store.memory.rows).toMatchObject([{ status: 'active' }]);
  });
});
