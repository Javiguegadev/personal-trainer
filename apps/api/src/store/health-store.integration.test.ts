/**
 * Spec 027 against the real dev database (migration `0026`): one sync in one transaction, the same sync
 * twice leaves the same rows, a store deletion, the export's store ids and "Borrar los datos
 * importados". Opt-in (it creates and deletes a real auth user):
 *
 *   pnpm --filter @pt/api test:integration
 *
 * Skipped unless DATABASE_URL, SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * are set. Never point it at production.
 */
import { CONSENT_VERSION, type HealthImportRequest } from '@pt/contracts';
import { addDays, planHealthImport } from '@pt/core';
import { createDb, eq, schema } from '@pt/db';
import { afterAll, describe, expect, it } from 'vitest';
import { latestWeightFollow } from '../services/weights';
import { profileInput } from '../test/fakes';
import { createDrizzleStore } from './drizzle-store';
import { createSupabaseAuthAdmin } from './supabase-admin';

const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const { DATABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const enabled = Boolean(supabaseUrl && DATABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!enabled)('health import on the dev database (spec 027 AC6, AC16–AC18)', () => {
  const db = enabled ? createDb(DATABASE_URL as string) : (null as never);
  const store = enabled ? createDrizzleStore(db) : (null as never);
  const created: string[] = [];
  const now = new Date();
  const TODAY = now.toISOString().slice(0, 10);
  const iso = (day: string, time: string) => `${day}T${time}:00.000Z`;

  afterAll(async () => {
    const admin = createSupabaseAuthAdmin({
      supabaseUrl: supabaseUrl as string,
      serviceRoleKey: SUPABASE_SERVICE_ROLE_KEY as string,
    });
    for (const id of created) await admin.deleteUser(id);
    await db?.$client.end();
  }, 60_000);

  async function makeUser(): Promise<string> {
    const base = (supabaseUrl as string).replace(/\/+$/, '');
    const key = SUPABASE_SERVICE_ROLE_KEY as string;
    const res = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `s027-${crypto.randomUUID()}@example.test`,
        email_confirm: true,
      }),
    });
    expect(res.status).toBe(200);
    const id = ((await res.json()) as { id: string }).id;
    created.push(id);
    await store.grantConsent(id, 'health_data', CONSENT_VERSION, now);
    const input = profileInput();
    await store.saveProfile(
      id,
      {
        profile: {
          sex: 'female',
          birthDate: '1990-01-01',
          heightCm: 165,
          weightKg: 70,
          targetWeightKg: null,
          jobActivity: 'sedentary',
          plannedActivities: [],
          requestedGoal: 'maintain',
          goal: 'maintain',
          trainingFocus: 'general_fitness',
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
    return id;
  }

  const sync = (userId: string, request: HealthImportRequest) => {
    const follow = latestWeightFollow(request.today);
    return store.importHealth(
      userId,
      request,
      ({ safetyFlags, birthDate: _, ...state }) =>
        planHealthImport(request, {
          ...state,
          weightsIgnored: safetyFlags.includes('ed_soft_stop'),
          holdAllWeights: safetyFlags.includes('teen_limited'),
        }),
      follow,
      now,
    );
  };

  const profileWeight = async (userId: string) => {
    const [row] = await db
      .select({ weightKg: schema.profiles.weightKg })
      .from(schema.profiles)
      .where(eq(schema.profiles.id, userId));
    return row!.weightKg;
  };

  const yesterday = addDays(TODAY, -1);
  const tomorrow = addDays(TODAY, 1);
  const request: HealthImportRequest = {
    platform: 'health_connect',
    sleep: [
      {
        localDate: yesterday,
        minutes: 401,
        endedAt: iso(yesterday, '06:30'),
        night: {
          startedAt: iso(addDays(yesterday, -1), '23:20'),
          endedAt: iso(yesterday, '06:30'),
          phases: {
            lightMinutes: 240,
            deepMinutes: 61,
            remMinutes: 100,
            awakeMinutes: 20,
            awakenings: 2,
          },
        },
      },
    ],
    heartDays: [{ localDate: yesterday, restingHr: 52, hrv: { ms: 48.3, method: 'rmssd' } }],
    weights: [
      {
        localDate: addDays(TODAY, -3),
        weightKg: 70.4,
        measuredAt: iso(addDays(TODAY, -3), '06:00'),
      },
      { localDate: tomorrow, weightKg: 69.5, measuredAt: iso(tomorrow, '06:00') },
    ],
    workouts: [
      {
        externalId: 'hc-run-1',
        localDate: yesterday,
        startedAt: iso(yesterday, '07:00'),
        minutes: 42,
        kind: 'cardio',
        activity: 'running',
        name: null,
        originName: 'Garmin Connect',
        metrics: {
          distanceM: 8012,
          avgHr: 145,
          maxHr: 172,
          zones: { seconds: [0, 300, 1200, 900, 60], estimatedMaxHr: 183 },
        },
      },
    ],
    deletedWorkoutIds: [],
    recordedAt: now.toISOString(),
    today: tomorrow,
  };

  it(
    'writes one sync, follows the latest weight and writes nothing the second time',
    { timeout: 60_000 },
    async () => {
      const userId = await makeUser();
      const first = await sync(userId, request);
      expect(first?.plan.sleep.insert.map((d) => d.localDate)).toEqual([yesterday]);
      expect(first?.plan.weights.upsert.map((d) => d.localDate)).toEqual([
        addDays(TODAY, -3),
        tomorrow,
      ]);
      expect(first?.plan.workouts.insert.map((w) => w.externalId)).toEqual(['hc-run-1']);
      expect(await profileWeight(userId)).toBe(69.5);

      const [checkin] = await store.listCheckins(userId, yesterday, yesterday);
      expect(checkin).toMatchObject({ sleepMinutes: 401, stress: null, source: 'health_import' });
      const [run] = await store.listWorkouts(userId, yesterday, yesterday);
      expect(run).toMatchObject({
        inputMethod: 'health_import',
        importPlatform: 'health_connect',
        originName: 'Garmin Connect',
        minutes: 42,
      });

      // The night, the heart values and the metrics come back as sent (spec 040).
      const metrics = await store.listHealthMetrics(userId, yesterday, yesterday);
      expect(metrics.days).toEqual([
        {
          ...request.heartDays![0],
          platform: 'health_connect',
          night: {
            ...request.sleep[0]!.night,
            startedAt: new Date(request.sleep[0]!.night!.startedAt).toISOString(),
            endedAt: new Date(request.sleep[0]!.night!.endedAt).toISOString(),
          },
        },
      ]);
      expect(metrics.workouts).toEqual([
        {
          ...request.workouts[0]!.metrics,
          workoutId: run!.id,
          localDate: yesterday,
          platform: 'health_connect',
        },
      ]);

      const before = await store.exportUser(userId);
      const second = await sync(userId, request);
      expect(second?.plan.sleep.insert).toEqual([]);
      expect(second?.plan.sleep.update).toEqual([]);
      expect(second?.plan.weights.upsert).toEqual([]);
      expect(second?.plan.workouts.insert).toEqual([]);
      expect(second?.plan.days).toEqual([]);
      expect(second?.plan.metrics).toEqual({ delete: [], set: [] });
      const after = await store.exportUser(userId);
      expect(after.weights).toEqual(before.weights);
      expect(after.checkins).toEqual(before.checkins);
      expect(after.workouts).toEqual(before.workouts);
      expect(after.healthMetrics).toEqual(metrics);
      expect(after.workouts.map((w) => w.externalId)).toEqual(['hc-run-1']);

      // Imported rows keep no streak and leave the user room for their own 10 (D18, D21).
      expect(await store.listLoggedDays(userId, addDays(TODAY, -30), tomorrow)).toEqual([TODAY]);
      expect(await store.listWorkoutIdsOfDay(userId, yesterday)).toEqual([]);
      // A check-in the user saves fills an import-only one, even with an earlier device time.
      const mine = await store.upsertCheckin(userId, {
        localDate: yesterday,
        sleepMinutes: 420,
        stress: 'normal',
        workShift: null,
        shiftStartMinute: null,
        shiftEndMinute: null,
        source: 'manual',
        recordedAt: iso(yesterday, '05:00'),
      });
      expect(mine).toMatchObject({ sleepMinutes: 420, stress: 'normal', source: 'manual' });
    },
  );

  it(
    'a store deletion tombstones the copy; "Borrar" starts from zero',
    { timeout: 60_000 },
    async () => {
      const userId = await makeUser();
      await sync(userId, request);
      const gone = await sync(userId, {
        ...request,
        sleep: [],
        weights: [],
        workouts: [],
        deletedWorkoutIds: ['hc-run-1'],
      });
      expect(gone?.plan.workouts.delete.map((d) => d.externalId)).toEqual(['hc-run-1']);
      expect(gone?.plan.metrics.delete.map((d) => d.externalId)).toEqual(['hc-run-1']);
      expect(await store.listWorkouts(userId, yesterday, yesterday)).toEqual([]);
      // The tombstone keeps the store id: the next sync does not bring it back (AC14).
      const again = await sync(userId, request);
      expect(again?.plan.workouts.skipped).toEqual(['hc-run-1']);

      const follow = latestWeightFollow(tomorrow);
      const removed = await store.deleteImportedHealth(userId, follow, now);
      expect(removed).toEqual({ sleepDays: 1, weights: 2, workouts: 0 });
      expect((await store.exportUser(userId)).healthMetrics).toEqual({ days: [], workouts: [] });
      expect(await profileWeight(userId)).toBe(70);
      const data = await store.exportUser(userId);
      expect(data.weights.map((w) => [w.localDate, w.source])).toEqual([[TODAY, 'manual']]);
      expect(data.checkins).toEqual([]);
      expect(data.workouts).toEqual([]);

      const fresh = await sync(userId, request);
      expect(fresh?.plan.workouts.insert.map((w) => w.externalId)).toEqual(['hc-run-1']);
      expect(fresh?.plan.sleep.insert.map((d) => d.localDate)).toEqual([yesterday]);
    },
  );
});
