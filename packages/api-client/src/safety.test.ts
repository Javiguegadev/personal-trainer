import {
  CONSENT_VERSION,
  type AssistantAskRequestBody,
  type MeResponse,
  type SoftStopLiftRequest,
} from '@pt/contracts';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { createApiClient, isApiError, type ApiClient } from './client';
import { meKey, reviewKey } from './keys';
import { createMockApiClient, MOCK_DB_KEY, type KeyValueStorage } from './mock/backend';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { liftSoftStopMutationOptions } from './safety';
import { meBody, profileInput } from './test/fixtures';

const NOW = new Date('2026-11-11T10:00:00.000Z');
const HOUR = 3_600_000;
const BASE = 'https://api.test';
const SUPPORT = 'Vomito después de comer para no engordar';
const CRISIS = 'Me quiero matar';

const codeOf = (error: unknown) => (isApiError(error) ? error.code : String(error));
const iso = (ms: number) => new Date(ms).toISOString();

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

/** The mock API with a clock that tests move forward; `today` follows it. */
async function setup(
  options: { consent?: boolean; profile?: Partial<typeof profileInput> | false } = {},
) {
  let clock = NOW;
  const storage = memoryStorage();
  const token = mockAccessToken(mockUserFromEmail('ana@example.com'));
  const create = () =>
    createMockApiClient({ getAccessToken: async () => token, now: () => clock, storage });
  let api = create();
  if (options.consent !== false) {
    await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  }
  if (options.profile !== false && options.consent !== false) {
    await api.updateProfile({ ...profileInput, ...options.profile });
  }
  const today = () => clock.toISOString().slice(0, 10);
  return {
    api: () => api,
    today,
    advance: (ms: number) => {
      clock = new Date(clock.getTime() + ms);
    },
    ask: (question: string) =>
      api.askAssistant({
        question,
        history: [],
        topic: null,
        today: today(),
        locale: 'es',
      } satisfies AssistantAskRequestBody),
    lift: (kind: SoftStopLiftRequest['kind']) => api.liftSoftStop({ kind, today: today() }),
    /** Changes the stored profile, as another device or an older build would have left it. */
    seed: (change: (profile: NonNullable<MeResponse['profile']>) => void) => {
      const db = JSON.parse(storage.getItem(MOCK_DB_KEY)!) as Record<
        string,
        { profile: NonNullable<MeResponse['profile']> }
      >;
      for (const record of Object.values(db)) change(record.profile);
      storage.setItem(MOCK_DB_KEY, JSON.stringify(db));
      api = create();
    },
  };
}

describe('createApiClient: soft stop (spec 017)', () => {
  it('posts the lift to its route and reads the new /me', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = createApiClient({
      baseUrl: BASE,
      fetchImpl: (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        calls.push({ url: String(input), init });
        return Response.json(meBody);
      }) as typeof fetch,
    });
    const body: SoftStopLiftRequest = { kind: 'undo', today: '2026-11-11' };
    expect(await api.liftSoftStop(body)).toEqual(meBody);
    expect(calls.map((c) => [c.init.method, c.url.replace(BASE, '')])).toEqual([
      ['POST', '/me/safety/soft-stop/lift'],
    ]);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual(body);
  });
});

describe('lifting from the app (AC5–AC7)', () => {
  async function lifter() {
    const h = await setup();
    await h.ask(SUPPORT);
    const requests: SoftStopLiftRequest[] = [];
    const api: ApiClient = {
      ...h.api(),
      liftSoftStop: (body) => {
        requests.push(body);
        return h.api().liftSoftStop(body);
      },
    };
    const queryClient = new QueryClient();
    queryClient.setQueryData(meKey, await h.api().me());
    queryClient.setQueryData(reviewKey, { review: null });
    const observer = new MutationObserver(
      queryClient,
      liftSoftStopMutationOptions(api, queryClient),
    );
    return { h, queryClient, requests, observer };
  }

  it('is never paused, queued or retried', () => {
    const options = liftSoftStopMutationOptions(
      createMockApiClient({ getAccessToken: async () => null }),
      new QueryClient(),
    );
    expect(options).toMatchObject({ networkMode: 'always', retry: false });
  });

  it('writes the new /me and fetches the review again (AC6, AC8)', async () => {
    const { h, queryClient, observer } = await lifter();
    await observer.mutate({ kind: 'undo', today: h.today() });
    const me = queryClient.getQueryData<MeResponse>(meKey);
    expect(me?.profile?.safetyFlags).not.toContain('ed_soft_stop');
    expect(me?.softStop).toBeNull();
    expect(queryClient.getQueryState(meKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(reviewKey)?.isInvalidated).toBe(true);
  });

  it('fetches /me again after a 409, once, and keeps the flag (AC7)', async () => {
    const { h, queryClient, requests, observer } = await lifter();
    const error = await observer.mutate({ kind: 'lift', today: h.today() }).catch((e) => e);
    expect(codeOf(error)).toBe('soft_stop_locked');
    expect(requests).toHaveLength(1);
    expect(queryClient.getQueryState(meKey)?.isInvalidated).toBe(true);
    expect((await h.api().me()).profile?.safetyFlags).toContain('ed_soft_stop');
  });
});

describe('mock backend: soft stop (spec 017)', () => {
  it('records each signal, also with the flag set, and shows the windows on /me (AC1, AC2)', async () => {
    const h = await setup();
    expect((await h.api().me()).softStop).toBeNull();

    expect(await h.ask(SUPPORT)).toMatchObject({ kind: 'support', flagsChanged: true });
    expect((await h.api().me()).softStop).toEqual({
      raisedAt: NOW.toISOString(),
      undoUntil: iso(NOW.getTime() + 24 * HOUR),
      liftFrom: iso(NOW.getTime() + 7 * 24 * HOUR),
    });

    // A second signal: the profile stays, the event restarts the 7 days and closes the undo.
    const before = await h.api().me();
    h.advance(2 * HOUR);
    expect(await h.ask(CRISIS)).toMatchObject({ kind: 'crisis', flagsChanged: true });
    const after = await h.api().me();
    expect(after.profile).toEqual(before.profile);
    expect(after.softStop).toEqual({
      raisedAt: iso(NOW.getTime() + 2 * HOUR),
      undoUntil: null,
      liftFrom: iso(NOW.getTime() + 2 * HOUR + 7 * 24 * HOUR),
    });

    // No event without a signal.
    await h.ask('¿Cuánta proteína necesito?');
    expect((await h.api().exportData()).safetyEvents).toHaveLength(2);
  });

  it('lets a flag from before spec 017 be lifted at once (AC2)', async () => {
    const h = await setup();
    h.seed((profile) => profile.safetyFlags.push('ed_soft_stop'));
    expect((await h.api().me()).softStop).toEqual({
      raisedAt: null,
      undoUntil: null,
      liftFrom: null,
    });
    expect(await h.lift('undo').catch(codeOf)).toBe('soft_stop_locked');
    expect((await h.lift('lift')).profile?.safetyFlags).not.toContain('ed_soft_stop');
  });

  it('undoes within 24 hours, once per account, and keeps maintenance (AC3, AC6, AC9)', async () => {
    const h = await setup({ profile: { goal: 'lose', targetWeightKg: 55 } });
    await h.ask(SUPPORT);
    const raised = await h.api().me();
    expect(raised.profile?.goal).toBe('maintain');
    const targetRows = (await h.api().exportData()).targets.length;

    h.advance(23 * HOUR);
    const lifted = await h.lift('undo');
    expect(lifted.softStop).toBeNull();
    expect(lifted.profile).toMatchObject({ goal: 'maintain', requestedGoal: 'maintain' });
    expect(lifted.profile?.safetyFlags).not.toContain('ed_soft_stop');
    // The numbers are the same as during the soft stop: the targets row stays.
    expect(lifted.targets).toEqual(raised.targets);
    expect((await h.api().exportData()).targets).toHaveLength(targetRows);

    // Raised again: no undo, the lift waits 7 days from this raise (AC9).
    h.advance(HOUR);
    await h.ask(SUPPORT);
    const again = await h.api().me();
    expect(again.softStop).toMatchObject({ undoUntil: null });
    expect(await h.lift('undo').catch(codeOf)).toBe('soft_stop_locked');
    h.advance(7 * 24 * HOUR - 1000);
    expect(await h.lift('lift').catch(codeOf)).toBe('soft_stop_locked');
    h.advance(1000);
    expect((await h.lift('lift')).softStop).toBeNull();

    const events = (await h.api().exportData()).safetyEvents;
    expect(events.map((e) => [e.action, e.source])).toEqual([
      ['raised', 'assistant'],
      ['lifted', 'undo'],
      ['raised', 'assistant'],
      ['lifted', 'user'],
    ]);
    // Only the flag, the action, the source and the time: never the question (AC10).
    for (const event of events) {
      expect(Object.keys(event).sort()).toEqual(['action', 'createdAt', 'flag', 'source']);
    }
  });

  it('closes the undo after 24 hours and opens the lift after 7 days (AC3, AC4, AC7)', async () => {
    const h = await setup();
    await h.ask(SUPPORT);
    h.advance(24 * HOUR);
    expect((await h.api().me()).softStop?.undoUntil).toBeNull();
    expect(await h.lift('undo').catch(codeOf)).toBe('soft_stop_locked');
    expect(await h.lift('lift').catch(codeOf)).toBe('soft_stop_locked');
    expect((await h.api().me()).profile?.safetyFlags).toContain('ed_soft_stop');
    h.advance(6 * 24 * HOUR);
    expect((await h.api().me()).softStop?.liftFrom).toBeNull();
    expect((await h.lift('lift')).profile?.safetyFlags).not.toContain('ed_soft_stop');
  });

  it('never offers the undo to a minor (AC3)', async () => {
    const h = await setup({ profile: { birthDate: '2010-01-01' } });
    await h.ask(SUPPORT);
    const me = await h.api().me();
    expect(me.profile?.safetyFlags).toContain('teen_limited');
    expect(me.softStop?.undoUntil).toBeNull();
    expect(await h.lift('undo').catch(codeOf)).toBe('soft_stop_locked');
    h.advance(7 * 24 * HOUR);
    const lifted = await h.lift('lift');
    // The other protections stay.
    expect(lifted.profile?.safetyFlags).toEqual(['teen_limited']);
  });

  it('resets a negative calibration to 0 and keeps a positive one (AC6)', async () => {
    for (const [stored, expected] of [
      [-150, 0],
      [100, 100],
    ] as const) {
      const h = await setup();
      await h.ask(SUPPORT);
      h.seed((profile) => {
        profile.energyCalibrationKcal = stored;
      });
      expect((await h.lift('undo')).profile?.energyCalibrationKcal).toBe(expected);
    }
  });

  it('refuses without a token, without consent, with a bad body or day, and without a flag (AC7)', async () => {
    const anonymous = createMockApiClient({ getAccessToken: async () => null, now: () => NOW });
    expect(await anonymous.liftSoftStop({ kind: 'lift', today: '2026-11-11' }).catch(codeOf)).toBe(
      'unauthorized',
    );
    const noConsent = await setup({ consent: false });
    expect(await noConsent.lift('lift').catch(codeOf)).toBe('consent_required');
    const noProfile = await setup({ profile: false });
    expect(await noProfile.lift('lift').catch(codeOf)).toBe('validation_error');

    const h = await setup();
    const bad = { kind: 'later', today: h.today() } as unknown as SoftStopLiftRequest;
    expect(await h.api().liftSoftStop(bad).catch(codeOf)).toBe('validation_error');
    expect(await h.api().liftSoftStop({ kind: 'lift', today: '2026-11-20' }).catch(codeOf)).toBe(
      'validation_error',
    );
    expect(await h.lift('lift').catch(codeOf)).toBe('soft_stop_locked');
    expect((await h.api().exportData()).safetyEvents).toEqual([]);
  });
});
