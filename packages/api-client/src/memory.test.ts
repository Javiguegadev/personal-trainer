import { CONSENT_VERSION, type MemoryListResponse } from '@pt/contracts';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import {
  decideMemoryMutationOptions,
  decideMemoryPatternMutationOptions,
  deleteAllMemoriesMutationOptions,
  deleteMemoryMutationOptions,
  memoriesQueryOptions,
  memoryKeys,
  memorySettingsMutationOptions,
  proposeMemoriesMutationOptions,
  updateMemoryMutationOptions,
} from './memory';
import { createMockApiClient } from './mock/backend';
import { MOCK_CATALOG, toMockFood } from './mock/foods';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { profileInput } from './test/fixtures';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const TODAY = '2026-12-22';
const ZONE = 'Europe/Madrid';

/** A signed-in user with a profile and the memory list in the cache. */
async function setup() {
  const token = mockAccessToken(mockUserFromEmail('ana@example.com'));
  const api = createMockApiClient({ getAccessToken: async () => token, now: () => NOW });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile({ ...profileInput, today: TODAY });
  const queryClient = new QueryClient();
  const read = () =>
    queryClient.fetchQuery({ ...memoriesQueryOptions(api, TODAY, ZONE), staleTime: 0 });
  await read();
  const cached = () => queryClient.getQueryData<MemoryListResponse>(memoryKeys.list)!;
  const observer = <R, V>(options: { mutationFn: (variables: V) => Promise<R> }) =>
    new MutationObserver<R, unknown, V>(queryClient, options);
  const propose = (text: string) =>
    observer(proposeMemoriesMutationOptions(api, queryClient)).mutate({
      text,
      source: 'assistant',
      locale: 'es',
    });
  return { api, queryClient, read, cached, observer, propose };
}

const PRESS = 'No me gusta la prensa, ¿qué hago?';

describe('the memory on the mock (spec 032)', () => {
  it('proposes, remembers with an edit, and does not repeat (AC1, AC6, AC8)', async () => {
    const s = await setup();
    const { proposals } = await s.propose(PRESS);
    expect(proposals).toMatchObject([{ text: 'No te gusta la prensa', status: 'proposed' }]);
    expect(s.cached().proposals).toEqual(proposals);

    const decide = s.observer(decideMemoryMutationOptions(s.api, s.queryClient));
    await decide.mutate({
      id: proposals[0]!.id,
      decision: 'remember',
      text: 'Prefieres la sentadilla',
    });
    expect(s.cached()).toMatchObject({
      proposals: [],
      active: [{ text: 'Prefieres la sentadilla', edited: true }],
    });
    expect(await s.read()).toEqual(s.cached());
    expect((await s.propose(PRESS)).proposals).toEqual([]);
  });

  it('points to a field, and shows nothing for a safety term or a failure (AC2–AC4)', async () => {
    const s = await setup();
    expect(await s.propose('No me gusta el pescado')).toEqual({
      proposals: [],
      pointers: [{ target: 'dislikes' }],
    });
    const nothing = { proposals: [], pointers: [] };
    expect(await s.propose('Me provoco el vómito; no me gusta la prensa')).toEqual(nothing);
    expect(await s.propose('[503] no me gusta la prensa')).toEqual(nothing);
    s.api.proposeMemories = () => Promise.reject(new TypeError('offline'));
    expect(await s.propose(PRESS)).toEqual(nothing);
  });

  it('refuses a text the memory does not keep (AC10)', async () => {
    const s = await setup();
    const [proposal] = (await s.propose(PRESS)).proposals;
    const decide = s.observer(decideMemoryMutationOptions(s.api, s.queryClient));
    await expect(
      decide.mutate({ id: proposal!.id, decision: 'remember', text: 'Tengo diabetes' }),
    ).rejects.toMatchObject({ code: 'memory_not_allowed', fields: { text: 'health' } });
    expect(s.cached().proposals).toHaveLength(1);
  });

  it('edits, deletes one, deletes all and reaches the export (AC9, AC18)', async () => {
    const s = await setup();
    const [proposal] = (await s.propose(PRESS)).proposals;
    const id = proposal!.id;
    const decide = s.observer(decideMemoryMutationOptions(s.api, s.queryClient));
    await decide.mutate({ id, decision: 'remember' });
    const update = s.observer(updateMemoryMutationOptions(s.api, s.queryClient));
    await update.mutate({ id, text: 'Prefieres la sentadilla' });
    expect(s.cached().active).toMatchObject([{ id, text: 'Prefieres la sentadilla' }]);
    expect((await s.api.exportData()).memories).toMatchObject([{ id, status: 'active' }]);
    await s.observer(deleteMemoryMutationOptions(s.api, s.queryClient)).mutate(id);
    expect(s.cached().active).toEqual([]);

    const [again] = (await s.propose(PRESS)).proposals;
    await decide.mutate({ id: again!.id, decision: 'dismiss' });
    expect((await s.propose(PRESS)).proposals).toEqual([]);
    await s.observer(deleteAllMemoriesMutationOptions(s.api, s.queryClient)).mutate(undefined);
    expect((await s.propose(PRESS)).proposals).toHaveLength(1);
  });

  it('shows a habit of the logs, and hides it with the switch off (AC5, AC12)', async () => {
    const s = await setup();
    const food = toMockFood(
      MOCK_CATALOG.find((f) => f.unit !== 'ml')!,
      'es',
    );
    for (let i = 0; i < 8; i++) {
      await s.api.saveMealItem(`a2310000-0000-4000-8000-00000000000${i}`, {
        kind: 'food',
        today: TODAY,
        localDate: `2026-12-${22 - i}`,
        mealType: 'breakfast',
        foodId: food.id,
        portion: { kind: 'grams', grams: 60, unit: 'g' },
        inputMethod: 'search',
        recordedAt: NOW.toISOString(),
        locale: 'es',
      });
    }
    const [pattern] = (await s.read()).patterns;
    expect(pattern).toMatchObject({ kind: 'usual_food', mealType: 'breakfast' });

    const settings = s.observer(memorySettingsMutationOptions(s.api, s.queryClient));
    await settings.mutate({ enabled: false });
    expect(s.cached()).toMatchObject({ enabled: false, patterns: [] });
    expect((await s.propose(PRESS)).proposals).toEqual([]);
    await settings.mutate({ enabled: true });

    await s.read();
    const decide = s.observer(decideMemoryPatternMutationOptions(s.api, s.queryClient));
    await decide.mutate({
      patternKey: pattern!.key,
      decision: 'remember',
      text: 'Sueles desayunar lo mismo',
      today: TODAY,
      timeZone: ZONE,
    });
    expect(s.cached()).toMatchObject({ patterns: [], active: [{ source: 'pattern' }] });
    expect(await s.read()).toEqual(s.cached());
  });
});
