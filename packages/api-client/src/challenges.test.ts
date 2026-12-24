import type { ChallengesResponse } from '@pt/contracts';
import { addDays } from '@pt/core';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import {
  challengesQueryOptions,
  challengesSeenMutationOptions,
  challengesSettingsMutationOptions,
  chooseChallengeMutationOptions,
} from './challenges';
import { checkinKeys, registerCheckinMutations, type SaveCheckinVariables } from './checkins';
import { isApiError } from './client';
import { challengesKey, reviewKey } from './keys';
import { MOCK_DB_KEY } from './mock/backend';
import { registerPlanMutations } from './plan';
import { reviewHistory } from './test/review-history';
import { registerWaterMutations, waterKeys } from './water';

/** Challenges and achievements on the device and in the mock backend (spec 036). */
const WEEK = '2026-12-14';
const day = (n: number) => addDays(WEEK, n);

async function setup() {
  const h = reviewHistory();
  await h.onboard();
  h.at(WEEK);
  const queryClient = new QueryClient();
  const read = (today = WEEK) => {
    h.at(today);
    return queryClient.fetchQuery({ ...challengesQueryOptions(h.api(), today), staleTime: 0 });
  };
  const choose = (kind: 'log_days' | 'checkin_days' | null, today = WEEK) => {
    h.at(today);
    return new MutationObserver(
      queryClient,
      chooseChallengeMutationOptions(h.api(), queryClient),
    ).mutate({ weekStart: WEEK, kind, today });
  };
  const checkin = async (localDate: string) => {
    h.at(localDate);
    await h.api().saveCheckin(localDate, {
      sleepMinutes: 450,
      stress: 'normal',
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      recordedAt: `${localDate}T09:00:00.000Z`,
      today: localDate,
    });
  };
  const cached = () => queryClient.getQueryData<ChallengesResponse>(challengesKey);
  return { h, queryClient, read, choose, checkin, cached };
}

describe('the weekly challenges in the mock', () => {
  it('offers, takes a choice, completes it and tells it once', async () => {
    const t = await setup();
    const first = await t.read();
    expect(first.week!.offers.map((o) => o.kind)).toEqual([
      'log_days',
      'checkin_days',
      'plan_meals',
    ]);
    await t.choose('checkin_days');
    expect(t.cached()!.week!.chosen).toEqual({ kind: 'checkin_days', target: 3, progress: 0 });
    for (const d of [0, 1, 2]) await t.checkin(day(d));

    const done = await t.read(day(2));
    expect(done).toMatchObject({ points: 30, week: { completedOn: day(2) } });
    expect(done.unseen).toMatchObject({
      challenges: [{ kind: 'checkin_days', points: 20 }],
      achievements: ['challenges_1'],
    });
    const seen = { challenges: [WEEK], achievements: ['challenges_1' as const] };
    await new MutationObserver(
      t.queryClient,
      challengesSeenMutationOptions(t.h.api(), t.queryClient),
    ).mutate(seen);
    const nothing = { challenges: [], achievements: [], recognised: [] };
    expect(t.cached()!.unseen).toEqual(nothing);
    expect((await t.read(day(2))).unseen).toEqual(nothing);
    expect((await t.h.api().exportData()).weeklyChallenges).toMatchObject([
      { weekStart: WEEK, completedOn: day(2), points: 20 },
    ]);
  });

  it('keeps what a test wrote in the storage while a read was on its way', async () => {
    const t = await setup();
    const api = t.h.api();
    const seeded = t.h.storage.getItem(MOCK_DB_KEY)!.replace('ana@example.com', 'eva@example.com');
    t.h.storage.setItem(MOCK_DB_KEY, seeded);
    expect((await api.getChallenges({ today: WEEK })).week!.offers).toHaveLength(3);
    expect(t.h.storage.getItem(MOCK_DB_KEY)).toBe(seeded);
  });

  it('refuses a choice out of days, and reads the week again', async () => {
    const t = await setup();
    await t.read();
    const error = await t.choose('log_days', day(5)).catch((e: unknown) => e);
    expect(isApiError(error) && error.code).toBe('challenge_not_available');
    expect(t.queryClient.getQueryState(challengesKey)!.isInvalidated).toBe(true);
  });

  it('shows nothing with an eating-disorder signal, nor with the switch off', async () => {
    const t = await setup();
    await new MutationObserver(
      t.queryClient,
      challengesSettingsMutationOptions(t.h.api(), t.queryClient),
    ).mutate({ enabled: false });
    expect(await t.read()).toMatchObject({ status: 'off', week: null });
    t.h.seed((record) => {
      record.profile!.safetyFlags = ['ed_soft_stop'];
    });
    expect(await t.read()).toMatchObject({ status: 'hidden', week: null });
  });
});

describe('what refreshes them (AC5)', () => {
  it('the writes of the review, by its key', () => {
    expect(challengesKey.slice(0, 1)).toEqual([...reviewKey]);
  });

  it('a check-in and a glass of water', async () => {
    const t = await setup();
    registerCheckinMutations(t.queryClient, t.h.api());
    registerWaterMutations(t.queryClient, t.h.api());
    registerPlanMutations(t.queryClient, t.h.api());
    const stale = () => t.queryClient.getQueryState(challengesKey)!.isInvalidated;

    await t.read();
    const save = new MutationObserver(t.queryClient, { mutationKey: checkinKeys.save });
    await save.mutate({
      localDate: WEEK,
      sleepMinutes: 450,
      stress: 'normal',
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      recordedAt: `${WEEK}T09:00:00.000Z`,
      today: WEEK,
    } as SaveCheckinVariables as never);
    expect(stale()).toBe(true);

    await t.read();
    expect(stale()).toBe(false);
    const drink = new MutationObserver(t.queryClient, { mutationKey: waterKeys.save });
    await drink.mutate({
      id: '6e000000-0000-4000-8000-000000000001',
      localDate: WEEK,
      ml: 250,
      drankAt: `${WEEK}T09:00:00.000Z`,
      recordedAt: `${WEEK}T09:00:00.000Z`,
      today: WEEK,
    } as never);
    expect(stale()).toBe(true);
  });
});
