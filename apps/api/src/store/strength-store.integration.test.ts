/**
 * Spec 024 against the real dev database (migration `0024`, `import:strength`): the cohort job's SQL
 * reads every user of a group with what `cohortEligible` needs, and each user who must not count is
 * left out (AC8); the user's lifts, the setting and its export; a cohort published or only dated
 * (D9). Opt-in (it creates and deletes real auth users, and restores the bench press cohort of men):
 *
 *   pnpm --filter @pt/api test:integration
 *
 * Skipped unless DATABASE_URL, SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * are set. Never point it at production.
 */
import { CONSENT_VERSION, type Sex, type StrengthCohort, type Workout } from '@pt/contracts';
import { addDays } from '@pt/core';
import { and, createDb, eq, schema } from '@pt/db';
import { afterAll, describe, expect, it } from 'vitest';
import { cohortOf } from '../services/strength';
import { profileInput } from '../test/fakes';
import { createDrizzleStore } from './drizzle-store';
import { createSupabaseAuthAdmin } from './supabase-admin';

const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const { DATABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const enabled = Boolean(supabaseUrl && DATABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!enabled)('strength standing on the dev database (spec 024 AC8, D9)', () => {
  const db = enabled ? createDb(DATABASE_URL as string) : (null as never);
  const store = enabled ? createDrizzleStore(db) : (null as never);
  const created: string[] = [];
  const now = new Date();
  const TODAY = now.toISOString().slice(0, 10);
  const FROM = addDays(TODAY, -364);
  let restoreCohort: (() => Promise<void>) | null = null;

  afterAll(async () => {
    const admin = createSupabaseAuthAdmin({
      supabaseUrl: supabaseUrl as string,
      serviceRoleKey: SUPABASE_SERVICE_ROLE_KEY as string,
    });
    for (const id of created) await admin.deleteUser(id);
    await restoreCohort?.();
    await db?.$client.end();
  });

  async function benchId(): Promise<string> {
    const [row] = await db
      .select({ id: schema.exercises.id })
      .from(schema.exercises)
      .where(eq(schema.exercises.key, 'press-banca'));
    expect(row, 'run import:exercises').toBeDefined();
    return row!.id;
  }

  interface UserSpec {
    sex?: Sex;
    birthDate?: string;
    flags?: string[];
    consentVersion?: string | null;
    compare?: boolean;
    group?: 'female' | 'male' | null;
    synthetic?: boolean;
    sessions?: number;
    /** The bench press as a multiple of the 80 kg body weight, one rep. */
    ratio?: number;
  }

  async function makeUser(exerciseId: string, spec: UserSpec = {}): Promise<string> {
    const base = (supabaseUrl as string).replace(/\/+$/, '');
    const key = SUPABASE_SERVICE_ROLE_KEY as string;
    const res = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `s024-${crypto.randomUUID()}@example.test`,
        email_confirm: true,
      }),
    });
    expect(res.status).toBe(200);
    const id = ((await res.json()) as { id: string }).id;
    created.push(id);
    const version = spec.consentVersion === undefined ? CONSENT_VERSION : spec.consentVersion;
    if (version !== null) await store.grantConsent(id, 'health_data', version, now);
    const input = profileInput();
    await store.saveProfile(
      id,
      {
        profile: {
          sex: spec.sex ?? 'male',
          birthDate: spec.birthDate ?? '1990-01-01',
          heightCm: 180,
          weightKg: 80,
          targetWeightKg: null,
          jobActivity: 'sedentary',
          plannedActivities: [],
          requestedGoal: 'maintain',
          goal: 'maintain',
          trainingFocus: 'strength',
          safetyFlags: [],
          injuries: null,
          units: 'metric',
          locale: 'es',
        },
        dietaryPrefs: input.dietaryPrefs,
        targets: null,
        today: TODAY,
      },
      now,
    );
    await db
      .update(schema.profiles)
      .set({ safetyFlags: spec.flags ?? [], synthetic: spec.synthetic ?? false })
      .where(eq(schema.profiles.id, id));
    if (spec.compare === false || spec.group) {
      await store.setStrengthComparison(
        id,
        { enabled: spec.compare ?? true, group: spec.group ?? null },
        now,
      );
    }
    const kg = Math.round((spec.ratio ?? 1) * 80 * 2) / 2;
    const top = { setNumber: 2, reps: 1, weightKg: kg, durationS: null, distanceM: null };
    // A warm-up set only with the default ratio: a user would rank with a plausible one (M1).
    const sets =
      spec.ratio === undefined
        ? [
            { setNumber: 1, reps: 5, weightKg: 40, durationS: null, distanceM: null, restS: 90 },
            { ...top, restS: null },
          ]
        : [{ ...top, setNumber: 1, restS: null }];
    for (let i = 0; i < (spec.sessions ?? 2); i++) {
      const localDate = addDays(TODAY, -10 + i);
      const workout: Workout = {
        id: crypto.randomUUID(),
        localDate,
        kind: 'gym',
        activity: null,
        name: null,
        startedAt: `${localDate}T10:00:00.000Z`,
        minutes: 60,
        sessionRpe: null,
        inputMethod: 'live',
        programSessionId: null,
        plannedWorkoutId: null,
        importPlatform: null,
        originName: null,
        exercises: [
          {
            exerciseId,
            label: 'Press de banca',
            tracking: 'weight_reps',
            sets,
          },
        ],
        recordedAt: now.toISOString(),
      };
      expect(await store.upsertWorkout(id, workout)).not.toBeNull();
    }
    return id;
  }

  it('reads the cohort of a group and leaves out every user who must not count (AC8)', async () => {
    const bench = await benchId();
    const users = {
      eligible: await makeUser(bench),
      otherInGroup: await makeUser(bench, { sex: 'other', group: 'male' }),
      teen: await makeUser(bench, { birthDate: addDays(TODAY, -17 * 365) }),
      edSoftStop: await makeUser(bench, { flags: ['ed_soft_stop'] }),
      lowBmi: await makeUser(bench, { flags: ['low_bmi'] }),
      pregnancy: await makeUser(bench, { flags: ['pregnancy'] }),
      off: await makeUser(bench, { compare: false }),
      oldConsent: await makeUser(bench, { consentVersion: '2026-12-v14' }),
      oneSession: await makeUser(bench, { sessions: 1 }),
      implausible: await makeUser(bench, { ratio: 4 }),
      synthetic: await makeUser(bench, { synthetic: true }),
    };
    const woman = await makeUser(bench, { sex: 'female' });

    // The user's own lifts: the bench press with its two sessions, oldest first.
    const lifts = await store.listStrengthLifts(users.eligible, FROM, TODAY);
    expect(lifts).toHaveLength(1);
    expect(lifts[0]).toMatchObject({ exerciseId: bench, nameEs: 'Press de banca', custom: false });
    expect(lifts[0]!.sessions.map((s) => s.localDate)).toEqual([
      addDays(TODAY, -10),
      addDays(TODAY, -9),
    ]);
    expect(lifts[0]!.sessions[0]!.sets).toEqual([
      { setNumber: 1, weightKg: 40, reps: 5 },
      { setNumber: 2, weightKg: 80, reps: 1 },
    ]);

    const references = await store.listStrengthReferences('male', [bench]);
    expect(references.length, 'run import:strength').toBeGreaterThan(0);
    const referenceMax = Math.max(...references.flatMap((r) => Object.values(r.quantiles)));

    const mine = new Set<string>(Object.values(users));
    const records = (await store.listCohortUsers('male', [bench], FROM, TODAY)).filter((r) =>
      mine.has(r.userId),
    );
    expect(records.map((r) => r.userId).sort()).toEqual([...mine].sort());
    expect(
      (await store.listCohortUsers('male', [bench], FROM, TODAY)).some((r) => r.userId === woman),
    ).toBe(false);
    const record = records.find((r) => r.userId === users.eligible)!;
    expect(record.candidate).toMatchObject({
      sex: 'male',
      consentVersion: CONSENT_VERSION,
      compareStrength: true,
      synthetic: false,
    });
    expect(record.weights).toEqual([{ localDate: TODAY, weightKg: 80 }]);
    expect(record.lifts[bench]).toHaveLength(2);

    const counted = (includeSynthetic: boolean) =>
      Object.fromEntries(
        Object.entries(users).map(([name, id]) => [
          name,
          cohortOf(
            records.filter((r) => r.userId === id),
            bench,
            referenceMax,
            { today: TODAY, includeSynthetic },
          ).n,
        ]),
      );
    expect(counted(false)).toEqual({
      eligible: 1,
      otherInGroup: 1,
      teen: 0,
      edSoftStop: 0,
      lowBmi: 0,
      pregnancy: 0,
      off: 0,
      oldConsent: 0,
      oneSession: 0,
      implausible: 0,
      synthetic: 0,
    });
    expect(counted(true).synthetic).toBe(1);

    // AC13, AC14: the setting and its export.
    expect(await store.getStrengthComparison(users.otherInGroup)).toEqual({
      enabled: true,
      group: 'male',
    });
    expect((await store.exportUser(users.off)).strengthComparison).toEqual({
      enabled: false,
      group: null,
    });
  }, 120_000);

  it('publishes a cohort, or only moves its date (D9)', async () => {
    const bench = await benchId();
    const [previous] = await store.listStrengthCohorts('male', [bench]);
    restoreCohort = async () => {
      if (previous) await store.saveStrengthCohort(previous, true);
      else {
        await db
          .delete(schema.strengthCohorts)
          .where(
            and(
              eq(schema.strengthCohorts.exerciseId, bench),
              eq(schema.strengthCohorts.sex, 'male'),
            ),
          );
      }
    };
    const first: StrengthCohort = {
      exerciseId: bench,
      sex: 'male',
      n: 77,
      quantiles: { '5': 0.7, '50': 1.1, '95': 1.6 },
      includesSynthetic: false,
      computedAt: '2026-12-01T10:00:00.000Z',
    };
    await store.saveStrengthCohort(first, true);
    expect(await store.listStrengthCohorts('male', [bench])).toEqual([first]);
    await store.saveStrengthCohort(
      {
        ...first,
        n: 80,
        quantiles: { '5': 0.8, '95': 1.7 },
        computedAt: '2026-12-02T10:00:00.000Z',
      },
      false,
    );
    expect(await store.listStrengthCohorts('male', [bench])).toEqual([
      { ...first, computedAt: '2026-12-02T10:00:00.000Z' },
    ]);
  });
});
