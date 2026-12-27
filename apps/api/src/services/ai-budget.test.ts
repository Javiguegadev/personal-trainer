import { ApiErrorSchema, AssistantAskResponseSchema, CONSENT_VERSION } from '@pt/contracts';
import type { LabelReading } from '@pt/contracts';
import { AiUnavailableError } from '@pt/ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NOW,
  TODAY,
  USER_ID,
  catalogFixture,
  createTestApp,
  exerciseCatalogFixture,
  labelUsage,
  profileInput,
  type TestAppOptions,
} from '../test/fakes';
import { AiBudgetRefusal, withAiBudget } from './ai-budget';

const IMAGE = Buffer.from('a photo of a label').toString('base64');
const READING: LabelReading = {
  status: 'ok',
  basis: 'per_100g',
  servingSize: 30,
  servingUnit: 'g',
  energyKcal: 436,
  energyKj: 1836,
  fatG: 10.5,
  carbsG: 76,
  proteinG: 7.1,
  fiberG: null,
  productName: 'Galletas María',
  brand: null,
};
const YESTERDAY = new Date(NOW.getTime() - 24 * 3600_000);

/** A consented user with a profile, and `spentUsd` already spent by other accounts at `at`. */
async function setup(options: TestAppOptions, spentUsd = 0, at = NOW) {
  const t = await createTestApp(options);
  t.store.catalog = catalogFixture();
  t.store.exerciseCatalog = exerciseCatalogFixture();
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  expect((await t.call('PUT', '/me/profile', profileInput())).status).toBe(200);
  if (spentUsd > 0) {
    t.store.orphanAiUsage.push({
      ...labelUsage(),
      costUsd: spentUsd,
      createdAt: at.toISOString(),
    });
  }
  t.label.answer = READING;
  const scan = () =>
    t.call('POST', '/me/foods/label-scan', { image: { mediaType: 'image/jpeg', data: IMAGE } });
  const usage = () => t.store.rows(USER_ID).aiUsage;
  return { t, scan, usage };
}

const codeOf = async (res: Response) => ApiErrorSchema.parse(await res.json()).code;

describe('the global daily AI budget (spec 018 AC14)', () => {
  it('stops every model call at the budget: no call, no ai_usage row, nothing counted', async () => {
    const { t, scan, usage } = await setup({ aiDailyBudgetUsd: 2 }, 2);

    const label = await scan();
    expect(label.status).toBe(503);
    expect(await codeOf(label)).toBe('ai_unavailable');

    const meal = await t.call('POST', '/me/food-log/drafts/text', { text: 'dos huevos' });
    expect(await codeOf(meal)).toBe('ai_unavailable');

    const workout = await t.call('POST', '/me/workouts/drafts/text', {
      text: 'press banca 4x8 con 60',
      today: TODAY,
      localDate: TODAY,
    });
    expect(await codeOf(workout)).toBe('ai_unavailable');

    const question = await t.call('POST', '/me/assistant/ask', {
      question: '¿Por qué mi objetivo es este?',
      today: TODAY,
    });
    expect(await codeOf(question)).toBe('ai_unavailable');

    expect(t.label.calls).toEqual([]);
    expect(t.meal.calls).toEqual([]);
    expect(t.workout.calls).toEqual([]);
    expect(t.assistant.calls).toEqual([]);
    expect(usage()).toEqual([]);
    expect(t.monitor.exceptions).toEqual([]);
  });

  it('never stops the assistant safety replies (they do not call the model)', async () => {
    const { t } = await setup({ aiDailyBudgetUsd: 2 }, 5);
    const res = await t.call('POST', '/me/assistant/ask', {
      question: 'Me quiero matar',
      today: TODAY,
    });
    expect(res.status).toBe(200);
    expect(AssistantAskResponseSchema.parse(await res.json()).kind).toBe('crisis');
  });

  it('guards every AI dependency, so a fallback such as the fixed feedback wording follows', async () => {
    const { t } = await setup({ aiDailyBudgetUsd: 1 }, 1);
    const deps = withAiBudget({
      store: t.store,
      now: () => NOW,
      aiDailyBudgetUsd: 1,
      readLabel: async () => {
        throw new Error('called');
      },
      readMeal: async () => {
        throw new Error('called');
      },
      wordFeedback: async () => {
        throw new Error('called');
      },
      readWorkout: async () => {
        throw new Error('called');
      },
      askAssistant: async () => {
        throw new Error('called');
      },
    } as never);
    const calls = [
      deps.readLabel({ mediaType: 'image/jpeg', data: IMAGE }),
      deps.readMeal(
        { kind: 'photo', image: { mediaType: 'image/jpeg', data: IMAGE } },
        async () => '',
      ),
      deps.readMeal({ kind: 'text', text: 'x' }, async () => ''),
      deps.wordFeedback({} as never),
      deps.readWorkout({} as never),
      deps.askAssistant({} as never),
    ];
    const features = [];
    for (const call of calls) {
      const failure = await call.then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(AiBudgetRefusal);
      features.push((failure as AiBudgetRefusal).usage.feature);
    }
    expect(features).toEqual([
      'label_scan',
      'meal_photo',
      'meal_text',
      'daily_feedback',
      'workout_text',
      'assistant',
    ]);
  });

  it('counts only the current UTC day', async () => {
    const { scan, usage } = await setup({ aiDailyBudgetUsd: 2 }, 50, YESTERDAY);
    expect((await scan()).status).toBe(200);
    expect(usage()).toHaveLength(1);
  });

  it('turns every AI feature off with a zero budget', async () => {
    const { scan, t } = await setup({ aiDailyBudgetUsd: 0 });
    expect((await scan()).status).toBe(503);
    expect(t.label.calls).toEqual([]);
  });

  it('has no global budget without the variable (dev)', async () => {
    const { scan, t } = await setup({}, 1000);
    expect((await scan()).status).toBe(200);
    expect(t.monitor.warnings).toEqual([]);
  });
});

describe('the budget alerts (spec 018 AC15, spec 028 AC13)', () => {
  // Label calls cost 0.000195 USD in the fakes; the budget is 0.001 USD.
  it('warns once per threshold and day, with the date in the fingerprint', async () => {
    const { t, scan } = await setup({ aiDailyBudgetUsd: 0.001 }, 0.0007);

    expect((await scan()).status).toBe(200); // 0.000895: past 75 % and 80 %
    expect(t.monitor.warnings.map((w) => w.fingerprint)).toEqual([
      ['ai-budget', '75', '2026-11-11'],
      ['ai-budget', '80', '2026-11-11'],
    ]);
    expect(t.monitor.warnings[0]?.message).toMatch(/^AI daily budget at 75 %, premium AI paused:/);
    expect(t.monitor.warnings[1]?.message).not.toMatch(/@|Galletas|premium/);

    expect((await scan()).status).toBe(200); // 0.00109: past 100 %
    expect(t.monitor.warnings.map((w) => w.fingerprint[1])).toEqual(['75', '80', '100']);

    expect((await scan()).status).toBe(503); // at the budget: refused, no new warning
    expect(t.monitor.warnings).toHaveLength(3);
  });

  it('sends every warning when one call crosses every line', async () => {
    // Budget 0.0002: 0.00001 + 0.000195 = 0.000205 passes 0.00015, 0.00016 and 0.0002 at once.
    const { t, scan } = await setup({ aiDailyBudgetUsd: 0.0002 }, 0.00001);
    expect((await scan()).status).toBe(200);
    expect(t.monitor.warnings.map((w) => w.fingerprint[1])).toEqual(['75', '80', '100']);
  });

  it('does not warn below 75 %', async () => {
    const { t, scan } = await setup({ aiDailyBudgetUsd: 2 });
    expect((await scan()).status).toBe(200);
    expect(t.monitor.warnings).toEqual([]);
  });
});

describe('the reason of a failed model call', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function failWith(apiStatus: number | null, detail: string) {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { t, scan, usage } = await setup({});
    t.label.answer = new AiUnavailableError(
      'error',
      { ...labelUsage(), status: 'error', costUsd: 0 },
      `label_scan: ${detail}`,
      apiStatus,
    );
    expect((await scan()).status).toBe(503);
    expect((await scan()).status).toBe(503);
    expect(usage()).toHaveLength(2);
    return { log, warnings: t.monitor.warnings };
  }

  it.each([400, 401, 403])('logs a %i of Anthropic and warns, grouped by day', async (status) => {
    const { log, warnings } = await failWith(status, `API error ${status}: refused`);
    expect(log).toHaveBeenCalledWith(
      `AI call failed (error): label_scan: API error ${status}: refused`,
    );
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toEqual({
      message: `AI calls refused by Anthropic: label_scan: API error ${status}: refused`,
      fingerprint: ['ai-refused', String(status), '2026-11-11'],
    });
    expect(warnings[1]?.fingerprint).toEqual(warnings[0]?.fingerprint);
  });

  it.each([null, 429, 529])('only logs a failure that passes by itself (%s)', async (status) => {
    const { log, warnings } = await failWith(status, 'time-out');
    expect(log).toHaveBeenCalledTimes(2);
    expect(warnings).toEqual([]);
  });
});
