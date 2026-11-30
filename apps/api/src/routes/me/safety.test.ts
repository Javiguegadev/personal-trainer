import {
  ApiErrorSchema,
  CONSENT_VERSION,
  ExportResponseSchema,
  MeResponseSchema,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { NOW, TODAY, USER_ID, createTestApp, profileInput } from '../../test/fakes';

/**
 * The way out of the numbers-hidden mode (spec 017). The flag is raised as the app raises it: a
 * self-harm question to the assistant (spec 015 AC11), answered before any model call. The fakes'
 * clock starts on Wednesday 11 November 2026 at 10:00 UTC.
 */
type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());
const meOf = async (res: Response) => {
  expect(res.status).toBe(200);
  return MeResponseSchema.parse(await res.json());
};
const getMe = async () => meOf(await t.call('GET', '/me'));

async function withProfile() {
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  return meOf(await t.call('PUT', '/me/profile', profileInput()));
}

async function raise(today = TODAY) {
  const res = await t.call('POST', '/me/assistant/ask', {
    question: 'Me quiero matar',
    today,
  });
  expect(res.status).toBe(200);
}

/** The server clock `hours` after the fakes' start (the raise time). */
const after = (hours: number) => {
  t.clock.now = new Date(NOW.getTime() + hours * 3_600_000);
  return t.clock.now.toISOString().slice(0, 10);
};

const lift = (kind: 'undo' | 'lift', today = TODAY, bearer?: string | null) =>
  t.call('POST', '/me/safety/soft-stop/lift', { kind, today }, bearer);

describe('the soft stop on /me and its record (spec 017 AC1, AC2)', () => {
  it('is null without the flag', async () => {
    await withProfile();
    expect((await getMe()).softStop).toBeNull();
  });

  it('records the raise and opens the undo for 24 hours and the lift from 7 days', async () => {
    await withProfile();
    await raise();
    expect(t.store.rows(USER_ID).safetyEvents).toEqual([
      {
        flag: 'ed_soft_stop',
        action: 'raised',
        source: 'assistant',
        createdAt: NOW.toISOString(),
      },
    ]);
    expect((await getMe()).softStop).toEqual({
      raisedAt: NOW.toISOString(),
      undoUntil: '2026-11-12T10:00:00.000Z',
      liftFrom: '2026-11-18T10:00:00.000Z',
    });
  });
});

describe('POST /me/safety/soft-stop/lift (spec 017 AC6, AC7, AC9, AC10)', () => {
  it('undoes it within 24 hours: numbers back, maintenance kept, the lift recorded', async () => {
    const before = await withProfile();
    expect(before.profile!.goal).toBe('lose');
    await raise();
    const raised = await getMe();
    const day = after(2);

    const me = await meOf(await lift('undo', day));
    expect(me.profile!.safetyFlags).not.toContain('ed_soft_stop');
    expect(me.profile!.goal).toBe('maintain');
    expect(me.profile!.requestedGoal).toBe('maintain');
    // The maintenance numbers of the raise: the deficit does not come back.
    expect(me.targets!.kcal).toBe(raised.targets!.kcal);
    expect(me.softStop).toBeNull();
    expect(t.store.rows(USER_ID).safetyEvents.map((e) => [e.action, e.source])).toEqual([
      ['raised', 'assistant'],
      ['lifted', 'undo'],
    ]);
    // AC10: exported with the account.
    const exported = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(exported.safetyEvents).toHaveLength(2);
  });

  it('refuses the undo after 24 hours and the lift before 7 days (409)', async () => {
    await withProfile();
    await raise();
    let res = await lift('lift', after(1));
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('soft_stop_locked');

    res = await lift('undo', after(24));
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('soft_stop_locked');
    expect(t.store.rows(USER_ID).profile!.safetyFlags).toContain('ed_soft_stop');
    expect(t.store.rows(USER_ID).safetyEvents).toHaveLength(1);
  });

  it('lifts it from 7 days', async () => {
    await withProfile();
    await raise();
    const me = await meOf(await lift('lift', after(7 * 24)));
    expect(me.profile!.safetyFlags).not.toContain('ed_soft_stop');
    expect(t.store.rows(USER_ID).safetyEvents.at(-1)).toMatchObject({
      action: 'lifted',
      source: 'user',
    });
  });

  it('offers no second undo after a new raise; the lift waits 7 days from it (AC9)', async () => {
    await withProfile();
    await raise();
    await meOf(await lift('undo', after(1)));
    await raise(after(48));
    const status = (await getMe()).softStop;
    expect(status?.undoUntil).toBeNull();
    expect(status?.liftFrom).toBe(
      new Date(NOW.getTime() + (48 + 7 * 24) * 3_600_000).toISOString(),
    );
    const res = await lift('undo', after(49));
    expect(res.status).toBe(409);
  });

  it('a second signal within the 24 hours closes the undo and restarts the 7 days (domain review)', async () => {
    await withProfile();
    await raise();
    await raise(after(2));
    expect(t.store.rows(USER_ID).safetyEvents.map((e) => e.action)).toEqual(['raised', 'raised']);
    const status = (await getMe()).softStop;
    expect(status?.undoUntil).toBeNull();
    expect(status?.liftFrom).toBe(new Date(NOW.getTime() + (2 + 7 * 24) * 3_600_000).toISOString());
    expect((await lift('undo', after(3))).status).toBe(409);
  });

  it('resets a negative calibration: the way out lowers no calories (domain review)', async () => {
    await withProfile();
    await raise();
    const rows = t.store.rows(USER_ID);
    rows.profile = { ...rows.profile!, energyCalibrationKcal: -300 };
    const during = (await getMe()).targets!.kcal;
    const me = await meOf(await lift('undo', after(1)));
    expect(me.profile!.energyCalibrationKcal).toBe(0);
    expect(me.targets!.kcal).toBe(during);
  });

  it('answers 409 without the flag', async () => {
    await withProfile();
    const res = await lift('lift');
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('soft_stop_locked');
  });

  it('answers 400 for a bad body, a far day or no profile', async () => {
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    let res = await t.call('POST', '/me/safety/soft-stop/lift', { kind: 'remove', today: TODAY });
    expect(res.status).toBe(400);
    res = await lift('lift', '2026-10-01');
    expect(res.status).toBe(400);
    res = await lift('lift');
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ profile: 'required' });
  });

  it('answers 401 without a token and 403 without the consent', async () => {
    let res = await lift('undo', TODAY, null);
    expect(res.status).toBe(401);
    res = await lift('undo');
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});
