import {
  ApiErrorSchema,
  ChallengesResponseSchema,
  CONSENT_VERSION,
  ExportResponseSchema,
  type ChallengeKind,
  type SafetyFlag,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { mealItem, workout } from '../../test/pro-fixtures';
import { createTestApp, profileInput, USER_ID } from '../../test/fakes';

/** Challenges, points and achievements (spec 036). The profile is saved on 11 November 2026. */
const WEEK = '2026-12-14';
const BASE = '/me/challenges';
const day = (n: number) => addDays(WEEK, n);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

async function setup() {
  const t = await createTestApp();
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  expect((await t.call('PUT', '/me/profile', profileInput())).status).toBe(200);
  t.clock.now = new Date(`${WEEK}T10:00:00Z`);
  return t;
}
type Setup = Awaited<ReturnType<typeof setup>>;

const at = (t: Setup, today: string) => {
  t.clock.now = new Date(`${today}T10:00:00Z`);
};
const checkin = (localDate: string) => ({
  localDate,
  sleepMinutes: 450,
  source: 'manual' as const,
  stress: 'normal' as const,
  workShift: null,
  shiftStartMinute: null,
  shiftEndMinute: null,
  recordedAt: `${localDate}T07:00:00.000Z`,
  deletedAt: null,
});
const parsed = async (res: Response) => {
  expect(res.status).toBe(200);
  return ChallengesResponseSchema.parse(await res.json());
};
const read = async (t: Setup, today = WEEK) => {
  at(t, today);
  return parsed(await t.call('GET', `${BASE}?today=${today}`));
};
const choose = (t: Setup, kind: ChallengeKind | null, today = WEEK, week = WEEK) => {
  at(t, today);
  return t.call('PUT', `${BASE}/${week}`, { kind, today });
};
const codeOf = async (res: Response) => ApiErrorSchema.parse(await res.json()).code;
const setFlags = (t: Setup, flags: SafetyFlag[]) => {
  t.store.rows(USER_ID).profile!.safetyFlags = flags;
};

describe('auth and consent (spec 036)', () => {
  it.each([
    ['GET', `${BASE}?today=2026-11-11`, undefined],
    ['PUT', `${BASE}/${WEEK}`, { kind: null, today: '2026-11-11' }],
    ['PUT', `${BASE}/settings`, { enabled: false }],
    ['POST', `${BASE}/seen`, { challenges: [], achievements: [] }],
  ])('%s %s answers 401 without a token and 403 without consent', async (method, path, body) => {
    const t = await createTestApp();
    expect((await t.call(method, path, body, null)).status).toBe(401);
    const res = await t.call(method, path, body);
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe('consent_required');
  });
});

describe('GET /me/challenges', () => {
  it('stores the offers of the week on its first read, and no later log changes them (AC2)', async () => {
    const t = await setup();
    const first = await read(t);
    expect(first.week).toMatchObject({ weekStart: WEEK, chosen: null, completedOn: null });
    expect(first.week!.offers.map((o) => o.kind)).toEqual([
      'log_days',
      'checkin_days',
      'plan_meals',
    ]);
    // Four weeks of check-ins that arrive late would have made another offer
    t.store.rows(USER_ID).checkins = range(28).map((d) => checkin(day(d - 28)));
    expect((await read(t, day(1))).week!.offers.map((o) => o.kind)).toEqual([
      'log_days',
      'checkin_days',
      'plan_meals',
    ]);
    expect(t.store.challenges.rows).toHaveLength(1);
  });

  it('answers 400 to a day far from the server date', async () => {
    const t = await setup();
    expect((await t.call('GET', `${BASE}?today=2026-10-01`)).status).toBe(400);
  });

  it("reads the week's water with its target (AC1)", async () => {
    const t = await setup();
    for (const d of [-14, -13, -7, -6]) {
      await t.store.upsertWaterEntry(
        USER_ID,
        {
          id: crypto.randomUUID(),
          localDate: day(d),
          ml: 2000,
          drankAt: `${day(d)}T09:00:00.000Z`,
          recordedAt: `${day(d)}T09:00:00.000Z`,
        },
        t.clock.now,
      );
    }
    expect((await read(t)).week!.offers).toMatchObject([{ kind: 'water_days', target: 2 }]);
  });
});

describe('PUT /me/challenges/{weekStart} (AC3, AC4)', () => {
  it('chooses, changes and drops', async () => {
    const t = await setup();
    await read(t);
    expect((await parsed(await choose(t, 'checkin_days'))).week!.chosen).toEqual({
      kind: 'checkin_days',
      target: 3,
      progress: 0,
    });
    expect((await parsed(await choose(t, 'log_days'))).week!.chosen!.kind).toBe('log_days');
    expect((await parsed(await choose(t, null))).week!.chosen).toBeNull();
  });

  it('refuses what is not offered, reached already or out of days', async () => {
    const t = await setup();
    await read(t);
    t.store.rows(USER_ID).checkins = [0, 1, 2].map((d) => checkin(day(d)));
    for (const [kind, today] of [
      ['water_days', WEEK],
      ['checkin_days', day(2)],
      ['log_days', day(5)],
    ] as const) {
      const res = await choose(t, kind, today);
      expect(res.status).toBe(409);
      expect(await codeOf(res)).toBe('challenge_not_available');
    }
  });

  it('answers 400 to a week that is not a Monday or has not come, and 404 to a past one', async () => {
    const t = await setup();
    expect((await choose(t, null, WEEK, day(1))).status).toBe(400);
    expect((await choose(t, null, WEEK, day(7))).status).toBe(400);
    expect((await choose(t, null, WEEK, day(-7))).status).toBe(404);
  });
});

describe('completing a challenge (AC7, AC8, AC12)', () => {
  it('is final, gives its points once and is told once', async () => {
    const t = await setup();
    await read(t);
    await choose(t, 'checkin_days');
    t.store.rows(USER_ID).checkins = [0, 1, 2].map((d) => checkin(day(d)));
    const done = await read(t, day(2));
    expect(done.week).toMatchObject({ completedOn: day(2), chosen: { progress: 3 } });
    expect(done.unseen).toMatchObject({
      challenges: [{ weekStart: WEEK, kind: 'checkin_days', target: 3, points: 20 }],
      achievements: ['challenges_1'],
    });
    expect(done.points).toBe(30);

    const seen = { challenges: [WEEK], achievements: ['challenges_1'] };
    expect((await t.call('POST', `${BASE}/seen`, seen)).status).toBe(204);
    t.store.rows(USER_ID).checkins = [];
    const later = await read(t, day(4));
    expect(later).toMatchObject({ points: 30, week: { completedOn: day(2) } });
    expect(later.unseen).toEqual({ challenges: [], achievements: [], recognised: [] });
    expect((await choose(t, 'log_days', day(4))).status).toBe(409);
    expect((await choose(t, null, day(4))).status).toBe(409);
  });

  it('counts a late log the week after, and says nothing of a week not reached', async () => {
    const t = await setup();
    await read(t);
    await choose(t, 'checkin_days');
    const silent = await read(t, day(7));
    expect(silent).toMatchObject({ points: 0, week: { weekStart: day(7), chosen: null } });
    expect(silent.unseen.challenges).toEqual([]);
    t.store.rows(USER_ID).checkins = [0, 1, 2].map((d) => checkin(day(d)));
    const late = await read(t, day(8));
    expect(late.points).toBe(30);
    expect(late.unseen.challenges).toMatchObject([{ weekStart: WEEK }]);
  });
});

describe('achievements (AC9, AC10)', () => {
  it('recognises what was done before with its date, without celebrating it', async () => {
    const t = await setup();
    await t.store.upsertWorkout(USER_ID, workout('2026-11-20'));
    t.store.firstRecipeOn.set(USER_ID, '2026-11-15');
    const response = await read(t);
    expect(response.achievements).toEqual([
      { code: 'first_recipe', earnedOn: '2026-11-15', points: 10 },
      { code: 'first_workout', earnedOn: '2026-11-20', points: 10 },
    ]);
    expect(response.unseen).toMatchObject({
      achievements: [],
      recognised: ['first_recipe', 'first_workout'],
    });
  });

  it('keeps one when its workout is deleted', async () => {
    const t = await setup();
    const first = workout(WEEK);
    await t.store.upsertWorkout(USER_ID, first);
    expect((await read(t)).unseen.achievements).toEqual(['first_workout']);
    await t.store.deleteWorkout(USER_ID, first.id, `${day(1)}T10:00:00.000Z`);
    expect((await read(t, day(1))).points).toBe(10);
  });
});

describe('safety and the switch (AC13, AC14, AC17)', () => {
  it.each(['ed_soft_stop', 'teen_limited'] as const)(
    '%s hides all, also the stored',
    async (flag) => {
      const t = await setup();
      await t.store.upsertWorkout(USER_ID, workout(WEEK));
      expect((await read(t)).points).toBe(10);
      setFlags(t, [flag]);
      const hidden = {
        status: 'hidden',
        week: null,
        achievements: [],
        points: 0,
        unseen: { challenges: [], achievements: [], recognised: [] },
      };
      expect(await read(t, day(1))).toEqual(hidden);
      expect((await choose(t, 'log_days', day(1))).status).toBe(404);
    },
  );

  it('brings the stored back when the signal is lifted, and challenges the next Monday', async () => {
    const t = await setup();
    await t.store.upsertWorkout(USER_ID, workout(WEEK));
    await read(t);
    t.store.rows(USER_ID).safetyEvents.push({
      flag: 'ed_soft_stop',
      action: 'lifted',
      source: 'user',
      createdAt: `${day(2)}T10:00:00.000Z`,
    });
    expect(await read(t, day(3))).toMatchObject({ status: 'on', week: null, points: 10 });
    expect((await read(t, day(7))).week).toMatchObject({ weekStart: day(7) });
  });

  it('drops a chosen kind the flags no longer allow, and does not count it later', async () => {
    const t = await setup();
    await read(t);
    await choose(t, 'log_days');
    for (const d of [0, 1, 2]) await t.store.upsertMealItem(USER_ID, mealItem(day(d)));
    setFlags(t, ['low_bmi']);
    const response = await read(t, day(2));
    expect(response.week).toMatchObject({ chosen: null, completedOn: null });
    expect(response.week!.offers.map((o) => o.kind)).toEqual(['checkin_days', 'plan_meals']);
    expect(response.points).toBe(0);
  });

  it('off computes and shows nothing; on again, the achievements return', async () => {
    const t = await setup();
    await t.store.upsertWorkout(USER_ID, workout(WEEK));
    await read(t);
    const off = await t.call('PUT', `${BASE}/settings`, { enabled: false });
    expect(await off.json()).toEqual({ enabled: false });
    expect(await read(t, day(7))).toMatchObject({ status: 'off', week: null, points: 0 });
    expect(t.store.challenges.rows).toHaveLength(1);
    await t.call('PUT', `${BASE}/settings`, { enabled: true });
    expect(await read(t, day(7))).toMatchObject({
      status: 'on',
      points: 10,
      week: { weekStart: day(7) },
    });
  });
});

describe('the export (AC18)', () => {
  it('includes the weeks, the achievements and the switch', async () => {
    const t = await setup();
    await t.store.upsertWorkout(USER_ID, workout(WEEK));
    await read(t);
    await choose(t, 'log_days');
    const body = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(body.weeklyChallenges).toMatchObject([{ weekStart: WEEK, chosenKind: 'log_days' }]);
    expect(body.achievements).toMatchObject([{ code: 'first_workout', earnedOn: WEEK }]);
    expect(body.challengesEnabled).toBe(true);
  });
});
