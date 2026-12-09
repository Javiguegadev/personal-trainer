import {
  ApiErrorSchema,
  CONSENT_VERSION,
  ExportResponseSchema,
  MeResponseSchema,
  type PlannedActivity,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { TODAY, USER_ID, createTestApp, profileInput } from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

const consent = () =>
  t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });

async function errorOf(res: Response) {
  return ApiErrorSchema.parse(await res.json());
}

describe('auth (AC5)', () => {
  it.each([
    ['GET', '/me'],
    ['POST', '/me/consent'],
    ['PUT', '/me/profile'],
    ['GET', '/me/export'],
    ['DELETE', '/me'],
  ])('%s %s without a token → 401', async (method, path) => {
    const res = await t.call(method, path, undefined, null);
    expect(res.status).toBe(401);
    expect((await errorOf(res)).code).toBe('unauthorized');
  });

  it('rejects an expired token', async () => {
    const expired = await t.tokens.sign({}, new Date(Date.now() - 60_000));
    expect((await t.call('GET', '/me', undefined, expired)).status).toBe(401);
  });

  it('rejects a token for another audience or issuer', async () => {
    const anon = await t.tokens.sign({ aud: 'anon' });
    const foreign = await t.tokens.sign({ iss: 'https://evil.example/auth/v1' });
    expect((await t.call('GET', '/me', undefined, anon)).status).toBe(401);
    expect((await t.call('GET', '/me', undefined, foreign)).status).toBe(401);
  });

  it('rejects a garbage token', async () => {
    expect((await t.call('GET', '/me', undefined, 'not-a-jwt')).status).toBe(401);
  });
});

describe('GET /me + POST /me/consent (AC6)', () => {
  it('reports no consent and no onboarding for a new user', async () => {
    const res = await t.call('GET', '/me');
    expect(res.status).toBe(200);
    const me = MeResponseSchema.parse(await res.json());
    expect(me).toMatchObject({
      userId: USER_ID,
      consent: { healthData: false, version: null },
      onboardingCompleted: false,
      profile: null,
      targets: null,
    });
  });

  it('records consent', async () => {
    expect((await consent()).status).toBe(204);
    const me = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(me.consent).toEqual({ healthData: true, version: CONSENT_VERSION });
  });

  it('rejects an invalid consent body with 400', async () => {
    const res = await t.call('POST', '/me/consent', { kind: 'marketing' });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe('validation_error');
  });
});

describe('consent version (spec 002 AC14)', () => {
  const OLD_VERSION = '2026-11';
  const grantOld = () =>
    t.store.grantConsent(USER_ID, 'health_data', OLD_VERSION, new Date('2026-11-01T10:00:00Z'));

  it('rejects a consent for a version that is not the current one with 409 consent_outdated', async () => {
    // An app older than the API shows and sends the previous text.
    const res = await t.call('POST', '/me/consent', { kind: 'health_data', version: OLD_VERSION });
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toMatchObject({ code: 'consent_outdated' });
    expect(t.store.rows(USER_ID).consents).toEqual([]);
  });

  it('still answers 400 validation_error to a consent without a version', async () => {
    const res = await t.call('POST', '/me/consent', { kind: 'health_data', version: '' });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toMatchObject({ code: 'validation_error' });
  });

  it('does not count a consent given to an older version, and keeps the stored data', async () => {
    await consent();
    await t.call('PUT', '/me/profile', profileInput());
    // The account as it was before the text changed: its only consent is for the old version.
    t.store.rows(USER_ID).consents = [];
    await grantOld();

    const me = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(me.consent).toEqual({ healthData: false, version: OLD_VERSION });
    expect(me.onboardingCompleted).toBe(true);
    expect(me.profile).not.toBeNull();
    expect(me.targets).not.toBeNull();

    for (const [method, path] of [
      ['PUT', '/me/profile'],
      ['POST', '/onboarding/targets-preview'],
    ] as const) {
      const res = await t.call(method, path, profileInput());
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe('consent_required');
    }
  });

  it('counts again once the current version is accepted', async () => {
    await grantOld();
    expect((await consent()).status).toBe(204);
    const me = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(me.consent).toEqual({ healthData: true, version: CONSENT_VERSION });
    expect((await t.call('PUT', '/me/profile', profileInput())).status).toBe(200);
    expect(t.store.rows(USER_ID).consents).toHaveLength(2);
  });
});

describe('PUT /me/profile', () => {
  it('requires consent (AC7) and stores nothing', async () => {
    const res = await t.call('PUT', '/me/profile', profileInput());
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
    expect(t.store.rows(USER_ID).profile).toBeNull();
  });

  it('stores profile, prefs and targets, and completes onboarding (AC10, AC13)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput());
    expect(res.status).toBe(200);
    const me = MeResponseSchema.parse(await res.json());
    expect(me.onboardingCompleted).toBe(true);
    expect(me.profile).toMatchObject({ requestedGoal: 'lose', goal: 'lose', heightCm: 165 });
    expect(me.targets).toMatchObject({ formulaVersion: 'targets-v4', clampedReason: null });
    expect(me.targets?.kcal).toBeGreaterThan(1200);
  });

  it('stores what the user trains for and computes targets-v3 with it (spec 004 AC6, AC10)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ trainingFocus: 'hypertrophy' }));
    expect(res.status).toBe(200);
    const me = MeResponseSchema.parse(await res.json());
    expect(me.profile?.trainingFocus).toBe('hypertrophy');
    // 70 kg, lose, muscle: 2.0 g/kg = 140 g, above 35 % of 1560 kcal → ⌊136.5⌋ = 136 g
    expect(me.targets).toMatchObject({ kcal: 1560, proteinG: 136, formulaVersion: 'targets-v4' });
    expect(t.store.rows(USER_ID).profile?.trainingFocus).toBe('hypertrophy');
  });

  it('needs a named sport for sport performance, and stores nothing (spec 004 AC3)', async () => {
    await consent();
    const sport = {
      kind: 'sport' as const,
      label: null,
      sessionsPerWeek: 3,
      minutesPerSession: 90,
      intensity: 'moderate' as const,
      days: [],
    };
    const noSport = await t.call(
      'PUT',
      '/me/profile',
      profileInput({ trainingFocus: 'sport_performance' }),
    );
    expect(noSport.status).toBe(400);
    expect((await errorOf(noSport)).fields).toEqual({ plannedActivities: 'too_small' });

    const unnamed = await t.call(
      'POST',
      '/onboarding/targets-preview',
      profileInput({ trainingFocus: 'sport_performance', plannedActivities: [sport] }),
    );
    expect(unnamed.status).toBe(400);
    expect((await errorOf(unnamed)).fields).toEqual({ 'plannedActivities.0.label': 'too_small' });
    expect(t.store.rows(USER_ID).profile).toBeNull();

    const named = await t.call(
      'PUT',
      '/me/profile',
      profileInput({
        trainingFocus: 'sport_performance',
        plannedActivities: [{ ...sport, label: 'fútbol' }],
      }),
    );
    expect(named.status).toBe(200);
  });

  it('returns field errors for implausible values (AC22)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ heightCm: 250, weightKg: 20 }));
    expect(res.status).toBe(400);
    const body = await errorOf(res);
    expect(body.fields).toMatchObject({ heightCm: 'too_big', weightKg: 'too_small' });
  });

  it('rejects a birth date in the future (AC22)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ birthDate: '2026-12-01' }));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ birthDate: 'in_future' });
  });

  it('rejects a client date more than a day away from the server date', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ today: '2026-11-14' }));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ today: 'implausible' });
  });

  it('blocks under-16s with 422 and stores nothing (AC17)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ birthDate: '2011-01-01' }));
    expect(res.status).toBe(422);
    expect((await errorOf(res)).code).toBe('age_blocked');
    expect(t.store.rows(USER_ID).profile).toBeNull();
    expect(t.store.rows(USER_ID).targets).toEqual([]);
  });

  it('applies limited mode to 16–17-year-olds (AC18)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ birthDate: '2009-06-01' }));
    const me = MeResponseSchema.parse(await res.json());
    expect(me.profile).toMatchObject({ requestedGoal: 'lose', goal: 'maintain' });
    expect(me.profile?.safetyFlags).toContain('teen_limited');
  });

  it('stores no targets when pregnancy is reported (AC19)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ healthFlags: ['pregnancy'] }));
    expect(res.status).toBe(200);
    const me = MeResponseSchema.parse(await res.json());
    expect(me.targets).toBeNull();
    expect(me.profile?.safetyFlags).toContain('pregnancy');
    expect(me.onboardingCompleted).toBe(true);
  });

  it('keeps ed_soft_stop once stored, whatever later edits say (AC20)', async () => {
    await consent();
    await t.call('PUT', '/me/profile', profileInput());
    // Only the assistant raises it (spec 017): an explicit eating-disorder question.
    await t.call('POST', '/me/assistant/ask', {
      question: 'Tomo laxantes para adelgazar',
      today: TODAY,
    });
    const res = await t.call('PUT', '/me/profile', profileInput({ healthFlags: [], goal: 'lose' }));
    const me = MeResponseSchema.parse(await res.json());
    expect(me.profile?.goal).toBe('maintain');
    expect(me.profile?.safetyFlags).toContain('ed_soft_stop');
  });

  it('never sets ed_soft_stop from the form (spec 017: only the assistant raises it)', async () => {
    await consent();
    const res = await t.call('PUT', '/me/profile', profileInput({ healthFlags: ['ed_soft_stop'] }));
    const me = MeResponseSchema.parse(await res.json());
    expect(me.profile?.safetyFlags).not.toContain('ed_soft_stop');
    expect(me.softStop).toBeNull();
  });

  it('stores injuries as free text and flags them (AC21)', async () => {
    await consent();
    const res = await t.call(
      'PUT',
      '/me/profile',
      profileInput({ injuries: '  rodilla izquierda ' }),
    );
    const me = MeResponseSchema.parse(await res.json());
    expect(me.profile?.injuries).toBe('rodilla izquierda');
    expect(me.profile?.safetyFlags).toContain('injury');
  });

  it('records calorie_floor when the targets were clamped (AC14)', async () => {
    await consent();
    const res = await t.call(
      'PUT',
      '/me/profile',
      profileInput({
        heightCm: 150,
        weightKg: 50,
        targetWeightKg: null,
        birthDate: '1960-01-01',
      }),
    );
    const me = MeResponseSchema.parse(await res.json());
    expect(me.targets?.clampedReason).toBe('calorie_floor');
    expect(me.profile?.safetyFlags).toContain('calorie_floor');
  });

  it('stores the job and the weekly training, and returns them in /me (spec 002 AC1–AC3)', async () => {
    await consent();
    const training = [
      {
        kind: 'strength',
        label: null,
        sessionsPerWeek: 3,
        minutesPerSession: 60,
        intensity: 'moderate',
        days: [] as PlannedActivity['days'],
      },
      {
        kind: 'sport',
        label: 'fútbol',
        sessionsPerWeek: 2,
        minutesPerSession: 90,
        intensity: 'hard',
        days: [] as PlannedActivity['days'],
      },
    ] as const;
    const res = await t.call(
      'PUT',
      '/me/profile',
      profileInput({ jobActivity: 'standing', plannedActivities: [...training] }),
    );
    expect(res.status).toBe(200);
    const me = MeResponseSchema.parse(await res.json());
    expect(me.profile).toMatchObject({ jobActivity: 'standing', plannedActivities: training });

    const again = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(again.profile?.plannedActivities).toEqual(training);
  });

  it('recomputes the targets when the job or the training changes (spec 002 AC5)', async () => {
    await consent();
    const kcalOf = async (overrides: Parameters<typeof profileInput>[0]) => {
      const res = await t.call('PUT', '/me/profile', profileInput(overrides));
      return MeResponseSchema.parse(await res.json()).targets?.kcal ?? 0;
    };
    const seated = await kcalOf({});
    const physical = await kcalOf({ jobActivity: 'physical' });
    const withGym = await kcalOf({
      jobActivity: 'physical',
      plannedActivities: [
        {
          kind: 'strength',
          label: null,
          sessionsPerWeek: 4,
          minutesPerSession: 60,
          intensity: 'moderate',
          days: [],
        },
      ],
    });
    expect(physical).toBeGreaterThan(seated);
    expect(withGym).toBeGreaterThan(physical);

    const history = t.store.rows(USER_ID).targets;
    expect(history).toHaveLength(3);
    expect(history.map((row) => row.validTo === null)).toEqual([false, false, true]);
    expect(history[2]?.kcal).toBe(withGym);
  });

  it.each([
    ['a job that is not an option', { jobActivity: 'moderate' }, 'jobActivity'],
    [
      '15 sessions per week',
      { plannedActivities: [{ sessionsPerWeek: 15 }] },
      'plannedActivities.0.sessionsPerWeek',
    ],
    [
      'a session of 5 minutes',
      { plannedActivities: [{ minutesPerSession: 5 }] },
      'plannedActivities.0.minutesPerSession',
    ],
    [
      'more than 1200 minutes per week',
      { plannedActivities: [{ sessionsPerWeek: 6, minutesPerSession: 240 }] },
      'plannedActivities',
    ],
  ])('400 for %s (spec 002 AC4)', async (_name, override, field) => {
    await consent();
    const gym = {
      kind: 'strength',
      label: null,
      sessionsPerWeek: 3,
      minutesPerSession: 60,
      intensity: 'moderate',
      days: [],
    };
    const body = {
      ...profileInput(),
      ...override,
      ...('plannedActivities' in override
        ? { plannedActivities: override.plannedActivities.map((a) => ({ ...gym, ...a })) }
        : {}),
    };
    const res = await t.call('PUT', '/me/profile', body);
    expect(res.status).toBe(400);
    expect(Object.keys((await errorOf(res)).fields ?? {})).toEqual([field]);
    expect(t.store.rows(USER_ID).profile).toBeNull();
  });

  it('stores high_training_load from 600 planned minutes per week (spec 002 AC11)', async () => {
    await consent();
    const res = await t.call(
      'PUT',
      '/me/profile',
      profileInput({
        plannedActivities: [
          {
            kind: 'cardio',
            label: null,
            sessionsPerWeek: 5,
            minutesPerSession: 120,
            intensity: 'moderate',
            days: [],
          },
        ],
      }),
    );
    const me = MeResponseSchema.parse(await res.json());
    expect(me.profile?.safetyFlags).toContain('high_training_load');
  });

  it('records activity_ceiling when the activity factor was limited (spec 002 AC10)', async () => {
    await consent();
    const res = await t.call(
      'PUT',
      '/me/profile',
      profileInput({
        jobActivity: 'physical',
        plannedActivities: [
          {
            kind: 'cardio',
            label: null,
            sessionsPerWeek: 7,
            minutesPerSession: 120,
            intensity: 'hard',
            days: [],
          },
        ],
      }),
    );
    const me = MeResponseSchema.parse(await res.json());
    expect(me.targets?.clampedReason).toBe('activity_ceiling');
  });

  it('lets an account from before spec 002 complete the form again (spec 002 AC17)', async () => {
    await consent();
    await t.call('PUT', '/me/profile', profileInput());
    // What migration 0002 leaves behind: the profile without a job and with onboarding to redo.
    const rows = t.store.rows(USER_ID);
    rows.profile = { ...rows.profile!, jobActivity: null, onboardingCompletedAt: null };

    const before = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(before.onboardingCompleted).toBe(false);
    expect(before.profile).toMatchObject({ heightCm: 165, jobActivity: null });

    const res = await t.call('PUT', '/me/profile', profileInput({ jobActivity: 'standing' }));
    const after = MeResponseSchema.parse(await res.json());
    expect(after.onboardingCompleted).toBe(true);
    expect(after.profile?.jobActivity).toBe('standing');
    expect(after.targets?.formulaVersion).toBe('targets-v4');
  });

  it('moves an account to the current formula on its next save, keeping the old rows (spec 004 AC10, AC13; spec 014)', async () => {
    await consent();
    await t.call('PUT', '/me/profile', profileInput());
    // An account from before spec 004: targets-v2, and the focus the backfill gave it.
    const rows = t.store.rows(USER_ID);
    rows.targets = rows.targets.map((row) => ({ ...row, formulaVersion: 'targets-v2' }));
    expect(rows.profile?.trainingFocus).toBe('general_fitness');

    await t.call('PUT', '/me/profile', profileInput({ weightKg: 69 }));
    expect(t.store.rows(USER_ID).targets.map((row) => row.formulaVersion)).toEqual([
      'targets-v2',
      'targets-v4',
    ]);
  });

  it('keeps old targets with valid_to when the profile is edited (AC16)', async () => {
    await consent();
    await t.call('PUT', '/me/profile', profileInput());
    const res = await t.call(
      'PUT',
      '/me/profile',
      profileInput({ weightKg: 66, goal: 'maintain' }),
    );
    const me = MeResponseSchema.parse(await res.json());
    const history = t.store.rows(USER_ID).targets;
    expect(history).toHaveLength(2);
    expect(history[0]?.validTo).not.toBeNull();
    expect(history[1]?.validTo).toBeNull();
    expect(me.targets?.kcal).toBe(history[1]?.kcal);
    expect(me.targets?.kcal).not.toBe(history[0]?.kcal);
  });
});

describe('GET /me/export (AC23)', () => {
  it('returns every row as a JSON attachment', async () => {
    await consent();
    const football = {
      kind: 'sport',
      label: 'fútbol',
      sessionsPerWeek: 2,
      minutesPerSession: 90,
      intensity: 'moderate',
      days: [] as PlannedActivity['days'],
    } as const;
    await t.call(
      'PUT',
      '/me/profile',
      profileInput({ jobActivity: 'standing', plannedActivities: [football] }),
    );
    const res = await t.call('GET', '/me/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename=".+\.json"$/);
    const body = ExportResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ userId: USER_ID, email: 'ana@example.com' });
    // Spec 002 AC16: the job and the training list are part of the file.
    expect(body.profile).toMatchObject({ jobActivity: 'standing', plannedActivities: [football] });
    expect(body.dietaryPrefs).not.toBeNull();
    expect(body.targets).toHaveLength(1);
    expect(body.consents).toHaveLength(1);
  });
});

describe('DELETE /me (AC24)', () => {
  it('deletes the auth user and every row', async () => {
    await consent();
    await t.call('PUT', '/me/profile', profileInput());
    const res = await t.call('DELETE', '/me');
    expect(res.status).toBe(204);
    expect(t.deleted).toEqual([USER_ID]);
    expect(t.store.users.has(USER_ID)).toBe(false);
  });
});
