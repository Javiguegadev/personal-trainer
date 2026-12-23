import {
  CONSENT_VERSION,
  CronDailyResponseSchema,
  ExportResponseSchema,
  NotificationTargetSchema,
  type AiJobKind,
  type PushDevicePut,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AuthUser } from '../../deps';
import { cancelAiJob, startAiJob, type AiJobWork } from '../../services/ai-jobs';
import {
  FOOD,
  NOW,
  TODAY,
  catalogFixture,
  createTestApp,
  exerciseCatalogFixture,
  type TestAppOptions,
} from '../../test/fakes';
import { CLIENT_ID, PRO_ID, errorOf, linked, signUp, type TestApp } from '../../test/pro-fixtures';

const EMAIL = 'ana@example.com';
const TOKEN = 'ExponentPushToken[phone-1]';
const TOKEN_2 = 'ExponentPushToken[phone-2]';

const device = (over: Partial<PushDevicePut> = {}): PushDevicePut => ({
  token: TOKEN,
  platform: 'ios',
  locale: 'es',
  timeZone: 'Europe/Madrid',
  proposal: true,
  ready: true,
  quiet: null,
  ...over,
});

const minutesLater = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const put = (t: TestApp, over: Partial<PushDevicePut> = {}, token?: string) =>
  t.call('PUT', '/me/push-device', device(over), token);
const tokens = (t: TestApp, userId = CLIENT_ID) =>
  t.store.push.rows.filter((r) => r.userId === userId).map((r) => r.token);

/** A client with a lab plan, so the premium jobs run. */
async function setup(options: TestAppOptions = {}) {
  const t = await createTestApp(options);
  t.store.catalog = catalogFixture();
  t.store.exerciseCatalog = exerciseCatalogFixture();
  t.store.invites.add(EMAIL);
  t.store.labInvites.add(EMAIL);
  await signUp(t, CLIENT_ID);
  return t;
}

describe('PUT and DELETE /me/push-device (spec 034 AC9)', () => {
  it('registers a device, refreshes it and removes it', async () => {
    const t = await setup();
    expect((await put(t)).status).toBe(204);
    t.clock.now = minutesLater(5);
    expect((await put(t, { ready: false, locale: 'en' })).status).toBe(204);
    expect(t.store.push.rows).toHaveLength(1);
    expect(t.store.push.rows[0]).toMatchObject({ ready: false, locale: 'en', createdAt: NOW });
    expect((await t.call('DELETE', '/me/push-device', { token: TOKEN })).status).toBe(204);
    expect(t.store.push.rows).toEqual([]);
    // Again, or a token that was never there: the same answer.
    expect((await t.call('DELETE', '/me/push-device', { token: TOKEN })).status).toBe(204);
  });

  it('moves the token to the account that registers it, and removes only the own one', async () => {
    const t = await setup();
    const other = await signUp(t, PRO_ID);
    await put(t);
    expect((await put(t, {}, other)).status).toBe(204);
    expect(tokens(t)).toEqual([]);
    expect(tokens(t, PRO_ID)).toEqual([TOKEN]);
    await t.call('DELETE', '/me/push-device', { token: TOKEN });
    expect(tokens(t, PRO_ID)).toEqual([TOKEN]);
  });

  it('keeps the five devices refreshed last', async () => {
    const t = await setup();
    for (let n = 0; n < 6; n++) {
      t.clock.now = minutesLater(n);
      await put(t, { token: `ExponentPushToken[n${n}]` });
    }
    expect(tokens(t)).toEqual([1, 2, 3, 4, 5].map((n) => `ExponentPushToken[n${n}]`));
  });

  it('refuses a bad body, no session and no consent', async () => {
    const t = await setup();
    expect((await put(t, { token: 'abc' })).status).toBe(400);
    expect((await put(t, { proposal: false, ready: false })).status).toBe(400);
    const anonymous = await t.call('PUT', '/me/push-device', device(), null);
    expect(anonymous.status).toBe(401);
    expect((await t.call('DELETE', '/me/push-device', { token: TOKEN }, null)).status).toBe(401);

    const fresh = await createTestApp();
    const refused = await put(fresh);
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).code).toBe('consent_required');
    // Turning the notices off needs no consent.
    expect((await fresh.call('DELETE', '/me/push-device', { token: TOKEN })).status).toBe(204);
    const kind = { kind: 'health_data', version: CONSENT_VERSION };
    await fresh.call('POST', '/me/consent', kind);
    expect((await put(fresh)).status).toBe(400);
  });

  it('exports the devices without the token and deletes them with the account (AC17)', async () => {
    const t = await setup();
    await put(t);
    const res = await t.call('GET', '/me/export');
    const text = await res.text();
    expect(text).not.toContain('phone-1');
    expect(ExportResponseSchema.parse(JSON.parse(text)).pushDevices).toEqual([
      {
        platform: 'ios',
        locale: 'es',
        timeZone: 'Europe/Madrid',
        proposal: true,
        ready: true,
        quiet: null,
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      },
    ]);
    await t.call('DELETE', '/me');
    expect(t.store.push.rows).toEqual([]);
  });
});

async function propose(t: TestApp, proToken: string) {
  const res = await t.call(
    'POST',
    `/pro/clients/${CLIENT_ID}/proposals`,
    {
      note: 'Cena ligera, Ana: 1800 kcal',
      payload: {
        kind: 'plan',
        mealItems: [
          {
            localDate: addDays(TODAY, 1),
            mealType: 'breakfast',
            foodId: FOOD.egg,
            portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 2 },
          },
        ],
        workouts: [],
      },
    },
    proToken,
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { proposal: { id: string } }).proposal.id;
}

async function withPro(options: TestAppOptions = {}) {
  const t = await setup(options);
  const { proToken } = await linked(t, ['nutrition', 'training']);
  return { t, proToken };
}

describe('the push of a proposal (spec 034 AC10, AC13)', () => {
  it('reaches every device with the kind on, in its language, with a fixed text', async () => {
    const { t, proToken } = await withPro();
    await put(t);
    await put(t, { token: TOKEN_2, locale: 'en', platform: 'android' });
    await put(t, { token: 'ExponentPushToken[off]', proposal: false });
    const id = await propose(t, proToken);
    await t.settle();
    const sound = { channelId: 'notices', sound: 'default', interruptionLevel: 'active' };
    const data = { target: { kind: 'proposal', id } };
    expect(t.push.sent).toEqual([
      {
        to: TOKEN,
        title: 'Personal Trainer',
        body: 'Tienes una propuesta de tu profesional.',
        data,
        ...sound,
      },
      {
        to: TOKEN_2,
        title: 'Personal Trainer',
        body: 'You have a proposal from your professional.',
        data,
        ...sound,
      },
    ]);
    expect(NotificationTargetSchema.parse(data.target)).toEqual(data.target);
    expect(t.store.push.rows.map((r) => r.lastTicketId)).toEqual(['ticket-0', 'ticket-1', null]);
  });

  it('is at most one an hour per client, a device registered since included', async () => {
    const { t, proToken } = await withPro();
    await put(t);
    await propose(t, proToken);
    await t.settle();
    t.clock.now = minutesLater(30);
    await put(t, { token: TOKEN_2 });
    await propose(t, proToken);
    await t.settle();
    expect(t.push.sent).toHaveLength(1);
    t.clock.now = minutesLater(61);
    await propose(t, proToken);
    await t.settle();
    expect(t.push.sent).toHaveLength(3);
  });

  it('is silent inside the quiet hours of the device', async () => {
    const { t, proToken } = await withPro();
    const local = new Date(NOW).getUTCHours() * 60;
    const quiet = { startMinute: local, endMinute: (local + 120) % 1440 };
    await put(t, { quiet, timeZone: 'UTC' });
    // The same hours on a phone twelve hours away: it is not the time there.
    await put(t, { token: TOKEN_2, quiet, timeZone: 'Etc/GMT+12' });
    await propose(t, proToken);
    await t.settle();
    expect(t.push.sent[0]).toMatchObject({
      channelId: 'notices-quiet',
      interruptionLevel: 'passive',
    });
    expect(t.push.sent[0]).not.toHaveProperty('sound');
    expect(t.push.sent[1]).toMatchObject({ channelId: 'notices', sound: 'default' });
  });

  it('never fails the professional’s request, and reports without the token', async () => {
    const { t, proToken } = await withPro();
    await put(t);
    t.push.down = true;
    await propose(t, proToken);
    await t.settle();
    expect(t.monitor.exceptions).toHaveLength(1);
    expect(t.monitor.exceptions[0]?.context.route).toBe('push:proposal');
    expect(JSON.stringify(t.monitor.exceptions)).not.toContain('phone-1');
  });

  it('sends nothing without EXPO_ACCESS_TOKEN', async () => {
    const { t, proToken } = await withPro({ push: false });
    await put(t);
    await propose(t, proToken);
    await t.settle();
    expect(t.push.sent).toEqual([]);
    expect(t.monitor.exceptions).toEqual([]);
  });
});

describe('devices that are gone (spec 034 AC12)', () => {
  const GONE = { error: 'DeviceNotRegistered' };

  it('are deleted by the ticket, and by the receipt before the next push', async () => {
    const { t, proToken } = await withPro();
    await put(t);
    await put(t, { token: TOKEN_2 });
    t.push.answers.set(TOKEN, GONE);
    await propose(t, proToken);
    await t.settle();
    expect(tokens(t)).toEqual([TOKEN_2]);

    t.push.receipts.set('ticket-1', GONE.error);
    t.clock.now = minutesLater(61);
    await propose(t, proToken);
    await t.settle();
    expect(tokens(t)).toEqual([]);
    expect(t.push.sent).toHaveLength(2);
  });

  it('keep the device on any other error, which is a warning', async () => {
    const { t, proToken } = await withPro();
    await put(t);
    t.push.answers.set(TOKEN, { error: 'InvalidCredentials' });
    await propose(t, proToken);
    await t.settle();
    expect(tokens(t)).toEqual([TOKEN]);
    expect(t.monitor.warnings).toEqual([
      {
        message: 'Expo push error: InvalidCredentials',
        fingerprint: ['expo-push', 'InvalidCredentials'],
      },
    ]);
  });

  it('go in the daily cron, with the ones nobody refreshed in 90 days', async () => {
    const t = await setup({ cronSecret: 's' });
    await put(t);
    t.clock.now = minutesLater(91 * 1440);
    await put(t, { token: TOKEN_2 });
    await put(t, { token: 'ExponentPushToken[alive]' });
    t.store.push.rows[1]!.lastTicketId = 'a';
    t.store.push.rows[2]!.lastTicketId = 'b';
    t.push.receipts.set('a', GONE.error);
    const cron = async () => {
      const res = await t.call('GET', '/internal/cron/daily', undefined, 's');
      expect(res.status).toBe(200);
      return CronDailyResponseSchema.parse(await res.json()).deletedDevices;
    };
    expect(await cron()).toBe(2);
    expect(tokens(t)).toEqual(['ExponentPushToken[alive]']);
    // A ticket with no receipt is not asked about again.
    expect(await cron()).toBe(0);
    expect(t.push.asked).toEqual(['a', 'b']);
  });

  it('do not stop the cron when Expo is down', async () => {
    const t = await setup({ cronSecret: 's' });
    await put(t);
    t.store.push.rows[0]!.lastTicketId = 'a';
    t.push.down = true;
    const res = await t.call('GET', '/internal/cron/daily', undefined, 's');
    expect(res.status).toBe(200);
    expect(t.monitor.exceptions).toHaveLength(1);
  });
});

describe('the push of a finished AI job (spec 034 AC11)', () => {
  const user: AuthUser = { userId: CLIENT_ID, email: EMAIL };

  async function start(t: TestApp, work: AiJobWork, kind: AiJobKind = 'meal_plan') {
    const request = { clientRequestId: randomUUID(), input: {}, snapshot: {} };
    const result = await startAiJob(t.deps, user, kind, request, work);
    if (result.status !== 'started') throw new Error(result.status);
    return result.job.id;
  }

  it('is sent once for a menu or a program that is ready', async () => {
    const t = await setup();
    await put(t);
    await put(t, { token: TOKEN_2, ready: false });
    const id = await start(t, async () => ({ days: [] }));
    await t.settle();
    expect(t.push.sent.map((m) => [m.to, m.body, m.data])).toEqual([
      [TOKEN, 'Ya está lo que pediste. Ábrelo para verlo.', { target: { kind: 'ready', id } }],
    ]);
    await start(t, async () => ({}), 'workout_program');
    await t.settle();
    expect(t.push.sent).toHaveLength(2);
  });

  it('is not sent for a failed or cancelled job, or for the weekly adjustments', async () => {
    const t = await setup();
    await put(t);
    await start(t, async () => {
      throw new Error('broken');
    });
    await t.settle();
    let finish: (value: unknown) => void = () => undefined;
    const id = await start(t, () => new Promise((resolve) => (finish = resolve)));
    await cancelAiJob(t.deps, CLIENT_ID, id);
    finish({});
    await t.settle();
    await start(t, async () => ({}), 'training_adaptation');
    await t.settle();
    expect(t.push.sent).toEqual([]);
  });
});

describe('the safety flags are read again before a push (spec 034 AC16)', () => {
  it('leaves only the proposal with ed_soft_stop', async () => {
    const { t, proToken } = await withPro();
    await put(t);
    t.store.users.get(CLIENT_ID)!.profile!.safetyFlags = ['ed_soft_stop'];
    const request = { clientRequestId: randomUUID(), input: {}, snapshot: {} };
    const user: AuthUser = { userId: CLIENT_ID, email: EMAIL };
    await startAiJob(t.deps, user, 'meal_plan', request, async () => ({}));
    await t.settle();
    expect(t.push.sent).toEqual([]);
    await propose(t, proToken);
    await t.settle();
    expect(t.push.sent.map((m) => m.body)).toEqual(['Tienes una propuesta de tu profesional.']);
  });
});
