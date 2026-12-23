import type { WeeklyInsightsResponse } from '@pt/contracts';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { isApiError } from './client';
import {
  insightKeys,
  insightsQueryOptions,
  insightTextsMutationOptions,
  needsInsightTexts,
} from './insights';
import { reviewKey } from './keys';
import { MOCK_PLAN_KEY } from './mock/ai-jobs';
import { MOCK_INSIGHTS_KEY } from './mock/insights';
import { FIRST_REVIEW, REVIEWED_WEEK, reviewHistory } from './test/review-history';

/** The weekly insights on the device and in the mock backend (spec 035). */
async function setup(options: { plan?: string; nights?: [number, number]; mock?: object } = {}) {
  const h = reviewHistory();
  await h.onboard();
  h.storage.setItem(MOCK_PLAN_KEY, JSON.stringify({ plan: options.plan ?? 'beta_lab' }));
  h.storage.setItem(MOCK_INSIGHTS_KEY, JSON.stringify(options.mock ?? {}));
  h.seedNights(...(options.nights ?? [390, 450]));
  h.at(FIRST_REVIEW);
  const queryClient = new QueryClient();
  const read = () =>
    queryClient.fetchQuery({ ...insightsQueryOptions(h.api(), FIRST_REVIEW), staleTime: 0 });
  const write = (locale: 'es' | 'en' = 'es') =>
    new MutationObserver(queryClient, insightTextsMutationOptions(h.api(), queryClient)).mutate({
      weekStart: REVIEWED_WEEK,
      locale,
    });
  const cached = () => queryClient.getQueryData<WeeklyInsightsResponse>(insightKeys.current);
  return { h, queryClient, read, write, cached };
}

describe('the weekly insights (spec 035)', () => {
  it('computes the facts once and keeps them under the key of the review', async () => {
    const t = await setup();
    const first = await t.read();
    expect(first).toMatchObject({
      insights: { weekStart: REVIEWED_WEEK, patterns: [{ kind: 'sleep_change' }], texts: null },
      history: [],
      textsAvailable: true,
    });
    expect(insightKeys.current.slice(0, 1)).toEqual([...reviewKey]);
    t.h.seedNights(450, 450);
    expect((await t.read()).insights).toEqual(first.insights);
    expect((await t.h.api().exportData()).weeklyInsights).toEqual([first.insights]);
  });

  it('puts the text in the cache, once per language', async () => {
    const t = await setup();
    const response = await t.read();
    expect(needsInsightTexts(response, 'es')).toBe(true);
    await t.write();
    const texts = t.cached()!.insights!.texts!;
    expect(texts).toMatchObject({ locale: 'es', facts: [{ kind: 'sleep_change' }] });
    expect(texts.facts[0]!.text).not.toBeNull();
    expect(texts.facts[0]!.idea).not.toBeNull();
    expect(needsInsightTexts(t.cached(), 'es')).toBe(false);
    expect(needsInsightTexts(t.cached(), 'en')).toBe(true);
    await t.write('en');
    expect(t.cached()!.insights!.texts!.locale).toBe('en');
  });

  it('keeps the fixed wording after a failure and stops after three calls', async () => {
    const t = await setup({ mock: { fail: true } });
    for (let i = 0; i < 4; i++) {
      await t.read();
      await t.write();
      expect(t.cached()!.insights!.texts).toBeNull();
    }
    expect(needsInsightTexts(await t.read(), 'es')).toBe(false);
    const { aiUsage } = await t.h.api().exportData();
    expect(aiUsage.filter((u) => u.feature === 'weekly_insights')).toHaveLength(3);
  });

  it('offers nothing on the beta plan', async () => {
    const t = await setup({ plan: 'beta' });
    const response = await t.read();
    expect(response.insights).not.toBeNull();
    expect(needsInsightTexts(response, 'es')).toBe(false);
    const refusal = await t.write().catch((error: unknown) => error);
    expect(isApiError(refusal) && refusal.code).toBe('not_entitled');
  });

  it('asks for no text when nothing stands out, and gives nothing with a safety signal', async () => {
    const calm = await setup({ nights: [450, 450] });
    const response = await calm.read();
    expect(response.insights!.patterns).toEqual([]);
    expect(needsInsightTexts(response, 'es')).toBe(false);

    const t = await setup();
    await t.read();
    t.h.seed((record) => {
      record.profile!.safetyFlags = ['ed_soft_stop'];
    });
    expect(await t.read()).toEqual({ insights: null, history: [], textsAvailable: false });
  });
});
