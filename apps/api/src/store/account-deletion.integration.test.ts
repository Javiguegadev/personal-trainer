/**
 * AC24 against the real dev database: deleting the auth user leaves no row that references it, and
 * `ai_usage` rows survive without a user id. Opt-in (it creates and deletes a real auth user):
 *
 *   pnpm --filter @pt/api test:integration
 *
 * Skipped unless DATABASE_URL, SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 * are set. Never point it at production.
 */
import { CONSENT_VERSION, type ProScope } from '@pt/contracts';
import { addDays, aliasKey, statusAfterReport, targetsOnly } from '@pt/core';
import { createDb, eq, inArray, schema, sql } from '@pt/db';
import { afterAll, describe, expect, it } from 'vitest';
import type { Store } from '../deps';
import { silentMonitor } from '../monitor';
import { deleteAccount } from '../services/account';
import { profileInput } from '../test/fakes';
import { createDrizzleStore } from './drizzle-store';
import { mealPhotoPath } from './meal-photo-store';
import { createSupabasePhotoFiles } from './photo-files';
import { createSupabaseAuthAdmin } from './supabase-admin';

const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const { DATABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const enabled = Boolean(supabaseUrl && DATABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

/** Every table that holds user rows. Add a table here only together with its rows in the test below. */
const COVERED_USER_TABLES = [
  'profiles',
  'body_measurements',
  'lifestyle_profiles',
  'training_profiles',
  'planned_activities',
  'dietary_prefs',
  'nutrition_targets',
  'consents',
  'ai_usage',
  'meal_items',
  'meal_photos',
  'favourite_foods',
  // Spec 006: the user's own foods (`owner_id`); catalog foods and products have no owner.
  'foods',
  // Spec 009: the training log and the user's own exercises (`owner_id`).
  'exercises',
  'workouts',
  // Spec 040: what the watch says of a day and of a workout.
  'health_days',
  'workout_metrics',
  'workout_sets',
  // Spec 010: the typical week and the routine.
  'work_blocks',
  'planned_activity_days',
  'workout_programs',
  'program_sessions',
  'program_exercises',
  // Spec 011: the daily check-in.
  'daily_checkins',
  // Spec 013: the plan.
  'planned_meal_items',
  'planned_workouts',
  // Spec 014: the weekly reviews.
  'weekly_reviews',
  // Spec 031: the weekly training proposals.
  'training_adaptations',
  // Spec 035: the weekly insights.
  'weekly_insights',
  // Spec 036: the weekly challenges and the achievements.
  'weekly_challenges',
  'user_achievements',
  // Spec 017: the raises and lifts of the numbers-hidden mode.
  'safety_events',
  // Spec 018: the Apple refresh token (revoked by the API before the deletion).
  'apple_tokens',
  // Spec 022: the professional side, the client's code and the links of both sides.
  'professional_profiles',
  'pro_link_codes',
  'pro_links',
  // Spec 022 part (b): the proposals of both sides and the client's override.
  'pro_proposals',
  'target_overrides',
  // Spec 023: the water counter and the hot days.
  'water_entries',
  'user_memories',
  'water_days',
  // Spec 026: the publications (`author_id`), the stars given and the reports made (`reporter_id`).
  'published_recipes',
  'recipe_ratings',
  'recipe_reports',
  // Spec 028: the AI jobs and the plan containers.
  'ai_jobs',
  'plan_containers',
  // Spec 034: the phones that get notices.
  'push_devices',
] as const;

/** Spec 034 AC9, AC10, AC12: the device by its token, the hourly claim and the limit of five. */
async function pushDeviceChecks(store: Store, userId: string, now: Date) {
  const token = (n: number) => `ExponentPushToken[${userId}-${n}]`;
  const device = {
    platform: 'ios' as const,
    locale: 'es' as const,
    timeZone: 'Europe/Madrid',
    proposal: true,
    ready: false,
    quiet: { startMinute: 1320, endMinute: 480 },
  };
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  for (let n = 0; n < 6; n++) {
    expect(await store.savePushDevice(userId, { ...device, token: token(n) }, later(n))).toBe(true);
  }
  await store.savePushDevice(userId, { ...device, quiet: null, token: token(1) }, later(6));
  const devices = await store.listPushDevices(userId);
  expect(devices.map((d) => d.token)).toEqual([1, 2, 3, 4, 5].map(token));
  expect(devices[0]?.quiet).toBeNull();

  const claims = await Promise.all(
    [0, 1].map(() => store.claimProposalPush(userId, later(10), later(-50))),
  );
  expect(claims.map((c) => c.length).sort()).toEqual([0, 5]);
  // A device registered after the push waits with the others.
  await store.savePushDevice(userId, { ...device, token: token(7) }, later(11));
  expect(await store.claimProposalPush(userId, later(30), later(-30))).toEqual([]);
  expect(await store.claimProposalPush(userId, later(80), later(20))).toHaveLength(5);

  const [first, second] = await store.listPushDevices(userId);
  await store.setPushTickets([{ id: first!.id, ticketId: 'ticket' }]);
  expect((await store.listTicketedPushDevices()).map((d) => d.id)).toContain(first!.id);
  expect(await store.deletePushDevices([first!.id])).toBe(1);
  await store.deletePushDevice(userId, second!.token);
  expect(await store.listPushDevices(userId)).toHaveLength(3);
}

describe.skipIf(!enabled)('account deletion (AC24, dev DB)', () => {
  const db = enabled ? createDb(DATABASE_URL as string) : (null as never);
  let userId: string | null = null;
  /** The other side of the links of spec 022. */
  let otherId: string | null = null;
  const email = `ac24-${crypto.randomUUID()}@example.test`;

  afterAll(async () => {
    if (userId) {
      await createSupabaseAuthAdmin({
        supabaseUrl: supabaseUrl as string,
        serviceRoleKey: SUPABASE_SERVICE_ROLE_KEY as string,
      }).deleteUser(userId);
    }
    if (otherId) {
      await createSupabaseAuthAdmin({
        supabaseUrl: supabaseUrl as string,
        serviceRoleKey: SUPABASE_SERVICE_ROLE_KEY as string,
      }).deleteUser(otherId);
    }
    await db?.delete(schema.betaInvites).where(eq(schema.betaInvites.email, email));
    await db?.$client.end();
  });

  it('cascades every user row and unlinks ai_usage', async () => {
    const base = (supabaseUrl as string).replace(/\/+$/, '');
    const key = SUPABASE_SERVICE_ROLE_KEY as string;
    const created = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email, email_confirm: true }),
    });
    expect(created.status).toBe(200);
    userId = ((await created.json()) as { id: string }).id;
    const id = userId;

    const store = createDrizzleStore(db);
    const now = new Date();
    const TODAY = now.toISOString().slice(0, 10);
    const input = profileInput();
    // Spec 018 AC7: the invite list and "the account never used the app".
    expect(await store.isInvited(email)).toBe(false);
    await db.insert(schema.betaInvites).values({ email, note: 'integration test' });
    expect(await store.isInvited(email)).toBe(true);
    expect(await store.hasAccountData(id)).toBe(false);
    await store.grantConsent(id, 'health_data', CONSENT_VERSION, now);
    expect(await store.hasAccountData(id)).toBe(true);
    await store.saveProfile(
      id,
      {
        profile: {
          sex: input.sex,
          birthDate: input.birthDate,
          heightCm: input.heightCm,
          weightKg: input.weightKg,
          targetWeightKg: input.targetWeightKg,
          jobActivity: 'standing',
          plannedActivities: [
            {
              kind: 'sport',
              label: 'fútbol',
              sessionsPerWeek: 2,
              minutesPerSession: 90,
              intensity: 'moderate',
              days: [],
            },
          ],
          requestedGoal: input.goal,
          goal: input.goal,
          trainingFocus: 'sport_performance',
          safetyFlags: [],
          injuries: null,
          units: input.units,
          locale: input.locale,
        },
        dietaryPrefs: input.dietaryPrefs,
        targets: {
          kcal: 1800,
          proteinG: 126,
          carbsG: 196,
          fatG: 50,
          fiberG: 25,
          formulaVersion: 'targets-v2',
          clampedReason: null,
        },
        today: TODAY,
      },
      now,
    );
    await store.recordAiUsage(
      id,
      {
        feature: 'label_scan',
        model: 'claude-haiku-5-5',
        inputTokens: 1,
        outputTokens: 1,
        costUsd: 0.000123,
        latencyMs: 1,
        status: 'ok',
      },
      now,
    );
    const [usageRow] = await db
      .select({ id: schema.aiUsage.id })
      .from(schema.aiUsage)
      .where(eq(schema.aiUsage.userId, id));
    expect(usageRow).toBeDefined();
    // Spec 018 AC14: the day's spend of every user, as a number.
    expect(await store.sumAiCost(new Date(now.getTime() - 1))).toBeGreaterThanOrEqual(0.000123);

    // Spec 028: an AI job (AC1–AC6), its unique indexes and checks, and its usage row.
    const jobId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const newJob = {
      id: jobId,
      kind: 'meal_plan' as const,
      clientRequestId: requestId,
      input: { days: 7 },
      snapshot: { kcal: 2100 },
      startedAt: now,
    };
    expect(await store.insertAiJob(id, newJob)).toBe('inserted');
    // The same request id (a retry), and a second running job of the kind: nothing written.
    expect(await store.insertAiJob(id, { ...newJob, id: crypto.randomUUID() })).toBe('conflict');
    expect(
      await store.insertAiJob(id, {
        ...newJob,
        id: crypto.randomUUID(),
        clientRequestId: crypto.randomUUID(),
      }),
    ).toBe('conflict');
    expect((await store.findAiJobByRequest(id, requestId))?.id).toBe(jobId);
    expect((await store.findRunningAiJob(id, 'meal_plan'))?.id).toBe(jobId);
    expect(await store.findRunningAiJob(id, 'workout_program')).toBeNull();
    await store.setAiJobStep(id, jobId, 'checking');
    expect(await store.getAiJob(id, jobId)).toMatchObject({ status: 'running', step: 'checking' });
    expect(await store.listUnseenAiJobs(id, now)).toHaveLength(1);
    await store.recordAiUsage(
      id,
      {
        feature: 'workout_text',
        model: 'claude-opus-5-5',
        inputTokens: 1,
        outputTokens: 1,
        costUsd: 0.000321,
        latencyMs: 1,
        status: 'ok',
      },
      now,
      jobId,
    );
    const jobEnd = new Date(now.getTime() + 1000);
    expect(
      await store.finishAiJob(id, jobId, { status: 'succeeded', result: { ok: 1 } }, jobEnd),
    ).toBe(true);
    // A finished job keeps its outcome (AC5: a cancel after the end changes nothing).
    expect(await store.finishAiJob(id, jobId, { status: 'cancelled' }, jobEnd)).toBe(false);
    expect(await store.getAiJob(id, jobId)).toMatchObject({
      status: 'succeeded',
      step: null,
      failure: null,
      result: { ok: 1 },
      finishedAt: jobEnd.toISOString(),
    });
    expect(await store.getAiJob(crypto.randomUUID(), jobId)).toBeNull();
    // A budget refusal does not use the cap (AC13).
    const refusedId = crypto.randomUUID();
    await store.insertAiJob(id, { ...newJob, id: refusedId, clientRequestId: crypto.randomUUID() });
    await store.finishAiJob(id, refusedId, { status: 'failed', failure: 'budget' }, jobEnd);
    expect(await store.countAiJobs(id, 'meal_plan', new Date(now.getTime() - 1))).toBe(1);
    expect((await store.listUnseenAiJobs(id, now)).map((j) => j.id).sort()).toEqual(
      [jobId, refusedId].sort(),
    );
    expect(await store.markAiJobSeen(id, jobId, jobEnd)).toBe(true);
    expect(await store.markAiJobSeen(crypto.randomUUID(), jobId, jobEnd)).toBe(false);
    expect((await store.listUnseenAiJobs(id, now)).map((j) => j.id)).toEqual([refusedId]);
    // The daily cron (AC7): a job of 40 days ago goes, today's stay.
    const oldId = crypto.randomUUID();
    await store.insertAiJob(id, {
      ...newJob,
      id: oldId,
      kind: 'workout_program',
      clientRequestId: crypto.randomUUID(),
      startedAt: new Date(now.getTime() - 40 * 86_400_000),
    });
    expect(
      await store.deleteAiJobsBefore(new Date(now.getTime() - 30 * 86_400_000)),
    ).toBeGreaterThanOrEqual(1);
    expect(await store.getAiJob(id, oldId)).toBeNull();
    expect((await store.exportUser(id)).aiJobs.map((j) => j.id).sort()).toEqual(
      [jobId, refusedId].sort(),
    );
    const [jobUsage] = await db
      .select({ id: schema.aiUsage.id })
      .from(schema.aiUsage)
      .where(eq(schema.aiUsage.jobId, jobId));
    expect(jobUsage).toBeDefined();
    // Spec 032: a proposal is stored once, confirmed with an edit, dismissed without text, exported.
    const proposals = [
      { category: 'food', text: 'Te gusta el picante', source: 'assistant', textHash: 'h1' },
      {
        category: 'other',
        text: 'Prefieres respuestas cortas',
        source: 'assistant',
        textHash: 'h2',
      },
    ] as const;
    const [spicy, short] = await store.addMemoryProposals(id, proposals, now);
    expect(await store.addMemoryProposals(id, proposals, now)).toEqual([]);
    expect(
      await store.decideMemory(id, spicy!.id, { status: 'active', text: 'Te va el picante' }, now),
    ).toMatchObject({ status: 'active', edited: true, text: 'Te va el picante' });
    expect(await store.decideMemory(id, short!.id, { status: 'dismissed' }, now)).toMatchObject({
      status: 'dismissed',
      text: null,
    });
    const pattern = await store.decideMemoryPattern(
      id,
      {
        category: 'schedule',
        text: 'Sueles entrenar por la tarde',
        status: 'active',
        patternKey: 'training_time:afternoon',
        textHash: 'h3',
      },
      now,
    );
    if (typeof pattern === 'string') throw new Error(pattern);
    await store.deleteMemory(id, pattern.id, now);
    expect(await store.updateMemoryText(id, spicy!.id, 'Te gusta el picante')).toMatchObject({
      edited: true,
    });
    expect(await store.updateMemoryText(crypto.randomUUID(), spicy!.id, 'x')).toBeNull();
    expect(await store.getMemoryEnabled(id)).toBe(true);
    expect(await store.setMemoryEnabled(id, false, now)).toBe(true);
    const memoryExport = await store.exportUser(id);
    expect(memoryExport.memoryEnabled).toBe(false);
    expect(memoryExport.memories.map((m) => m.text).sort()).toEqual([
      'Te gusta el picante',
      null,
      null,
    ]);

    // Spec 018 AC11: a Sign in with Apple token goes with the auth user.
    expect(await store.getAppleToken(id)).toBeNull();
    await store.saveAppleToken(id, 'first-refresh-token', now);
    await store.saveAppleToken(id, 'test-refresh-token', now);
    await pushDeviceChecks(store, id, now);
    expect(await store.getAppleToken(id)).toBe('test-refresh-token');
    const me = await store.getMe(id);
    expect(me.targets?.kcal).toBe(1800);
    expect(me.profile).toMatchObject({
      jobActivity: 'standing',
      trainingFocus: 'sport_performance',
      plannedActivities: [{ kind: 'sport', label: 'fútbol', sessionsPerWeek: 2 }],
    });
    expect((await store.exportUser(id)).profile).toMatchObject({
      trainingFocus: 'sport_performance',
      plannedActivities: [{ kind: 'sport' }],
    });

    // Spec 003: the profile save stored today's entry (AC13); a write recorded earlier loses (AC20);
    // the latest weight reaches the profile and the targets in one transaction (AC10).
    expect(await store.listWeights(id, TODAY, TODAY)).toEqual([
      {
        localDate: TODAY,
        weightKg: input.weightKg,
        source: 'manual',
        recordedAt: now.toISOString(),
      },
    ]);
    const stale = await store.writeWeight(
      id,
      {
        localDate: TODAY,
        recentFrom: TODAY,
        entry: {
          weightKg: 90,
          source: 'manual',
          recordedAt: new Date(now.getTime() - 60_000).toISOString(),
        },
      },
      () => null,
      now,
    );
    expect(stale?.entry?.weightKg).toBe(input.weightKg);
    const later = new Date(now.getTime() + 1000);
    const written = await store.writeWeight(
      id,
      {
        localDate: TODAY,
        recentFrom: TODAY,
        entry: { weightKg: 69.4, source: 'manual', recordedAt: later.toISOString() },
      },
      ({ profile, latest }) => ({
        weightKg: latest?.weightKg ?? profile.weightKg,
        goal: 'maintain',
        safetyFlags: ['low_bmi'],
        newTargets: {
          kcal: 2000,
          proteinG: 120,
          carbsG: 240,
          fatG: 60,
          fiberG: 28,
          formulaVersion: 'targets-v2',
          clampedReason: null,
        },
      }),
      later,
    );
    expect(written).toMatchObject({ entry: { weightKg: 69.4 }, previousTargets: { kcal: 1800 } });
    expect(await store.getSafetyContext(id, TODAY)).toMatchObject({
      flags: ['low_bmi'],
      weightKg: 69.4,
      weights: [{ localDate: TODAY, weightKg: 69.4 }],
    });
    const after = await store.getMe(id);
    expect(after.profile).toMatchObject({
      weightKg: 69.4,
      goal: 'maintain',
      safetyFlags: ['low_bmi'],
    });
    expect(after.targets?.kcal).toBe(2000);
    const exported = await store.exportUser(id);
    expect(exported.weights).toHaveLength(1);
    expect(exported.targets).toHaveLength(2);
    const removed = await store.writeWeight(
      id,
      { localDate: TODAY, recentFrom: TODAY, entry: null },
      () => null,
      later,
    );
    expect(removed).toMatchObject({ entry: null });
    // Deleting again succeeds (AC9); put one back so the cascade below has a row to remove.
    await store.writeWeight(
      id,
      { localDate: TODAY, recentFrom: TODAY, entry: null },
      () => null,
      later,
    );
    await store.writeWeight(
      id,
      {
        localDate: TODAY,
        recentFrom: TODAY,
        entry: { weightKg: 70, source: 'manual', recordedAt: later.toISOString() },
      },
      () => null,
      later,
    );

    // Spec 005: the food log on the real SQL (needs the imported catalog: pnpm --filter @pt/db import:foods).
    const catalog = await store.listCatalog();
    expect(catalog.length).toBeGreaterThan(500);
    const egg = catalog.find((f) => f.servings.length > 0)!;
    const itemId = crypto.randomUUID();
    const item = {
      id: itemId,
      localDate: TODAY,
      mealType: 'breakfast' as const,
      foodId: egg.id,
      servingId: egg.servings[0]!.id,
      servings: 2,
      servingLabel: egg.servings[0]!.labelEs,
      grams: egg.servings[0]!.grams * 2,
      unit: 'g' as const,
      label: egg.nameEs,
      nutrients: { kcal: 150.25, proteinG: 12.5, carbsG: 1, fatG: 10, fiberG: null },
      inputMethod: 'search' as const,
      plannedItemId: null,
      recordedAt: now.toISOString(),
    };
    expect(await store.upsertMealItem(id, item)).toEqual(item);
    // AC20: an older write loses; a delete leaves a tombstone that an older write cannot undo.
    const older = new Date(now.getTime() - 60_000).toISOString();
    expect(
      await store.upsertMealItem(id, { ...item, mealType: 'lunch', recordedAt: older }),
    ).toEqual(item);
    await store.deleteMealItem(id, itemId, later.toISOString());
    expect(await store.listMealItems(id, TODAY, TODAY)).toEqual([]);
    expect(await store.upsertMealItem(id, item)).toBeNull();
    const again = { ...item, id: crypto.randomUUID(), recordedAt: later.toISOString() };
    await store.upsertMealItem(id, again);
    expect(await store.countMealItems(id, TODAY)).toBe(1);
    expect((await store.listRecentFoodItems(id, TODAY, 20)).map((i) => i.id)).toEqual([again.id]);
    await store.setFavouriteFood(id, egg.id, true, now);
    await store.setFavouriteFood(id, egg.id, true, now);
    expect(await store.listFavouriteFoodIds(id)).toEqual([egg.id]);
    const withFood = await store.exportUser(id);
    expect(withFood.mealItems.map((i) => i.id)).toEqual([again.id]);
    expect(withFood.favouriteFoods).toEqual([
      { foodId: egg.id, key: egg.key, createdAt: now.toISOString() },
    ]);

    // Spec 006: a custom food and a scanned product on the real SQL (needs the `open-food-facts` and
    // `user` rows of knowledge_sources: pnpm --filter @pt/db import:foods).
    const foodId = crypto.randomUUID();
    const servingId = crypto.randomUUID();
    const custom = {
      name: 'Yogur AC22',
      brand: 'Prueba',
      unit: 'g' as const,
      per100g: { kcal: 61, proteinG: 3.5, carbsG: 4.7, fatG: 3.1, fiberG: null },
      serving: { id: servingId, label: '1 tarrina', grams: 125 },
      barcode: '96385074',
      origin: 'manual' as const,
    };
    expect(await store.upsertCustomFood(id, foodId, custom, now)).toMatchObject({
      id: foodId,
      ownerId: id,
      origin: 'manual',
      servings: [{ id: servingId, labelEs: '1 tarrina', grams: 125 }],
    });
    // Idempotent; a second food cannot take the barcode; another user's id is refused.
    expect(
      await store.upsertCustomFood(id, foodId, { ...custom, serving: null }, later),
    ).toMatchObject({ id: foodId, servings: [] });
    expect(await store.upsertCustomFood(id, crypto.randomUUID(), custom, now)).toBe(
      'barcode_taken',
    );
    expect(await store.upsertCustomFood(id, egg.id, custom, now)).toBe('not_owner');
    expect((await store.findFoodsByBarcode(id, '96385074')).own?.id).toBe(foodId);
    expect((await store.listCustomFoods(id)).map((f) => f.id)).toEqual([foodId]);
    expect((await store.getFoods(id, [foodId, egg.id])).map((f) => f.id).sort()).toEqual(
      [foodId, egg.id].sort(),
    );
    // Another user cannot read it (AC13).
    expect(await store.getFoods(crypto.randomUUID(), [foodId])).toEqual([]);
    expect((await store.exportUser(id)).customFoods.map((f) => f.id)).toEqual([foodId]);
    expect(await store.countAiUsage(id, 'label_scan', new Date(0))).toBe(1);

    // Spec 020: drinks in ml carry their density, and a recipe of own and catalog foods on the real
    // SQL. Its ingredients go with the recipe (cascade, checked after the deletion below) and keep their
    // snapshot when their food is deleted (AC16).
    const drink = catalog.find((f) => f.unit === 'ml')!;
    expect(drink.density).toBeGreaterThanOrEqual(0.5);
    const extraId = crypto.randomUUID();
    expect(
      await store.upsertCustomFood(
        id,
        extraId,
        { ...custom, name: 'Aceite AC16', barcode: null, serving: null },
        now,
      ),
    ).toMatchObject({ id: extraId });
    const recipeId = crypto.randomUUID();
    const recipeServing = crypto.randomUUID();
    const values = { kcal: 61, proteinG: 3.5, carbsG: 4.7, fatG: 3.1, fiberG: null };
    const ingredient = (foodId: string, label: string) => ({
      id: crypto.randomUUID(),
      foodId,
      servingId: null,
      servings: null,
      servingLabel: null,
      quantity: 100,
      unit: 'g' as const,
      label,
      nutrients: values,
    });
    const ingredients = [
      ingredient(foodId, 'Yogur AC22'),
      {
        ...ingredient(egg.id, egg.nameEs),
        servingId: egg.servings[0]!.id,
        servings: 1,
        servingLabel: egg.servings[0]!.labelEs,
      },
      ingredient(extraId, 'Aceite AC16'),
    ];
    const recipeWrite = {
      name: 'Receta AC19',
      unit: 'g' as const,
      per100g: values,
      servings: [{ id: recipeServing, labelEs: '1 ración', labelEn: '1 serving', grams: 300 }],
      recipeServings: 1,
      recipeTotal: null,
      ingredients,
    };
    expect(await store.upsertRecipe(id, recipeId, recipeWrite, now)).toMatchObject({
      id: recipeId,
      origin: 'recipe',
      ownerId: id,
      recipe: { servings: 1, total: null, ingredients: 3 },
      servings: [{ id: recipeServing, grams: 300 }],
    });
    // Idempotent, and a second write replaces the values and keeps the ingredient rows.
    expect(
      await store.upsertRecipe(id, recipeId, { ...recipeWrite, recipeTotal: 280 }, later),
    ).toMatchObject({ recipe: { total: 280, ingredients: 3 } });
    expect((await store.getRecipe(id, recipeId))?.ingredients.map((i) => i.id)).toEqual(
      ingredients.map((i) => i.id),
    );
    // A recipe is not a plain own food, an own food is not a recipe, and another user sees neither.
    expect(await store.upsertCustomFood(id, recipeId, custom, now)).toBe('not_owner');
    expect(await store.upsertRecipe(id, foodId, recipeWrite, now)).toBe('not_owner');
    const stranger = crypto.randomUUID();
    expect(await store.upsertRecipe(stranger, recipeId, recipeWrite, now)).toBe('not_owner');
    expect(await store.getRecipe(stranger, recipeId)).toBeNull();
    expect((await store.listCustomFoods(id)).map((f) => f.id).sort()).toEqual(
      [foodId, extraId, recipeId].sort(),
    );
    await store.deleteCustomFood(id, extraId);
    expect((await store.getRecipe(id, recipeId))?.ingredients[2]).toMatchObject({
      foodId: null,
      label: 'Aceite AC16',
      nutrients: { kcal: 61 },
    });
    expect(
      (await store.exportUser(id)).recipeIngredients.map((i) => [i.recipeId, i.label]),
    ).toEqual([
      [recipeId, 'Yogur AC22'],
      [recipeId, egg.nameEs],
      [recipeId, 'Aceite AC16'],
    ]);

    const productBarcode = '73513537';
    await store.recordBarcodeMiss(productBarcode, 'not_found', now);
    expect(await store.getBarcodeMiss(productBarcode, new Date(now.getTime() - 1000))).toBe(
      'not_found',
    );
    expect(await store.getBarcodeMiss(productBarcode, later)).toBeNull();
    const product = await store.saveProduct(
      {
        barcode: productBarcode,
        name: 'Producto AC22',
        brand: null,
        unit: 'ml',
        per100g: { kcal: 42, proteinG: 0, carbsG: 10.6, fatG: 0, fiberG: null },
        servings: [{ labelEs: '1 ración', labelEn: '1 serving', grams: 330 }],
        allergens: ['en:milk'],
        traces: [],
        containsAlcohol: false,
      },
      now,
    );
    try {
      expect(product).toMatchObject({
        origin: 'off',
        unit: 'ml',
        ownerId: null,
        barcode: productBarcode,
      });
      // Saving the product forgets its miss; saving it again keeps its id and its serving.
      expect(await store.getBarcodeMiss(productBarcode, new Date(0))).toBeNull();
      const refreshed = await store.saveProduct(
        {
          barcode: productBarcode,
          name: 'Producto AC22',
          brand: null,
          unit: 'ml',
          per100g: { kcal: 43, proteinG: 0, carbsG: 10.6, fatG: 0, fiberG: null },
          servings: [{ labelEs: '1 ración', labelEn: '1 serving', grams: 330 }],
          allergens: [],
          traces: [],
          containsAlcohol: false,
        },
        later,
      );
      expect(refreshed.id).toBe(product.id);
      expect(refreshed.servings[0]!.id).toBe(product.servings[0]!.id);
      expect((await store.findFoodsByBarcode(id, productBarcode)).product?.per100g.kcal).toBe(43);
      const logged = {
        ...again,
        id: crypto.randomUUID(),
        foodId: product.id,
        servingId: null,
        unit: 'ml' as const,
      };
      expect(await store.upsertMealItem(id, logged)).toMatchObject({ unit: 'ml' });
      expect((await store.listLoggedProducts(id, 10)).map((f) => f.id)).toEqual([product.id]);
      // The catalog cache never holds products or own foods.
      expect((await store.listCatalog()).some((f) => f.id === product.id || f.id === foodId)).toBe(
        false,
      );
    } finally {
      await db.delete(schema.foods).where(eq(schema.foods.id, product.id));
    }

    // Spec 009: custom exercises and the workout log, with the write rules of AC23.
    const exerciseId = crypto.randomUUID();
    const iso = (ms: number) => new Date(now.getTime() + ms).toISOString();
    const press = await store.upsertCustomExercise(id, exerciseId, {
      name: 'Press AC25',
      tracking: 'weight_reps',
      primaryMuscle: 'chest',
      recordedAt: iso(0),
    });
    expect(press).toMatchObject({ id: exerciseId, origin: 'user', category: 'strength' });
    expect((await store.listCustomExercises(id)).map((e) => e.id)).toEqual([exerciseId]);
    const workoutId = crypto.randomUUID();
    const set = (setNumber: number, weightKg: number) => ({
      reps: 8,
      weightKg,
      durationS: null,
      distanceM: null,
      restS: 90,
      setNumber,
    });
    const session = {
      id: workoutId,
      localDate: TODAY,
      kind: 'gym' as const,
      activity: null,
      name: 'Pecho',
      startedAt: iso(-3_600_000),
      minutes: 55,
      sessionRpe: 7,
      inputMethod: 'live' as const,
      programSessionId: null,
      plannedWorkoutId: null,
      importPlatform: null,
      originName: null,
      exercises: [
        {
          exerciseId,
          label: 'Press AC25',
          tracking: 'weight_reps' as const,
          sets: [set(1, 60), set(2, 62.5)],
        },
      ],
      recordedAt: iso(1000),
    };
    expect(await store.upsertWorkout(id, session)).toMatchObject({
      id: workoutId,
      exercises: [{ sets: [{ weightKg: 60 }, { weightKg: 62.5 }] }],
    });
    // A `PUT` replaces the sets; an older one changes nothing.
    const edited = { ...session, recordedAt: iso(2000) };
    edited.exercises = [{ ...session.exercises[0]!, sets: [set(1, 70)] }];
    expect((await store.upsertWorkout(id, edited))?.exercises[0]?.sets).toEqual([set(1, 70)]);
    expect((await store.upsertWorkout(id, session))?.exercises[0]?.sets).toEqual([set(1, 70)]);
    expect(await store.listWorkoutIdsOfDay(id, TODAY)).toEqual([workoutId]);
    const rows = await store.listExerciseSetRows(id, exerciseId);
    expect(rows.map((r) => r.set.weightKg)).toEqual([70]);
    // A deleted custom exercise stays loggable and keeps the sets pointing at it.
    await store.deleteCustomExercise(id, exerciseId, iso(3000));
    expect(await store.listCustomExercises(id)).toEqual([]);
    expect((await store.getLoggableExercises(id, [exerciseId])).map((e) => e.id)).toEqual([
      exerciseId,
    ]);
    const exportedTraining = await store.exportUser(id);
    expect(exportedTraining.workouts.map((w) => w.id)).toEqual([workoutId]);
    expect(exportedTraining.customExercises[0]?.deletedAt).not.toBeNull();
    // A tombstone: an earlier write does not bring the workout back.
    await store.deleteWorkout(id, workoutId, iso(4000));
    expect(await store.upsertWorkout(id, { ...edited, recordedAt: iso(3500) })).toBeNull();
    expect(await store.listWorkouts(id, TODAY, TODAY)).toEqual([]);
    expect(await store.listExerciseSetRows(id)).toEqual([]);
    // A later write brings the custom exercise back; another user can never write that id.
    const revived = {
      name: 'Press AC25 bis',
      tracking: 'weight_reps' as const,
      primaryMuscle: null,
      recordedAt: iso(5000),
    };
    expect(await store.upsertCustomExercise(id, exerciseId, revived)).toMatchObject({
      nameEs: 'Press AC25 bis',
    });
    expect(await store.upsertCustomExercise(crypto.randomUUID(), exerciseId, revived)).toBe(
      'id_taken',
    );
    // Another user's write to this workout id changes nothing.
    const otherWorkout = await store.upsertWorkout(crypto.randomUUID(), {
      ...edited,
      recordedAt: iso(9000),
    });
    expect(otherWorkout).toBeNull();
    // Re-add rows so the cascade below covers every training table.
    expect(await store.upsertWorkout(id, { ...edited, recordedAt: iso(6000) })).not.toBeNull();

    // Spec 010: the typical week, stored in one write with the activity days (AC4).
    const football = {
      kind: 'sport' as const,
      label: 'fútbol',
      sessionsPerWeek: 2,
      minutesPerSession: 90,
      intensity: 'moderate' as const,
      days: [
        { weekday: 2, startMinute: 1170, isMatch: false },
        { weekday: 6, startMinute: 660, isMatch: true },
      ],
    };
    const nightShift = [{ weekday: 1, startMinute: 1320, endMinute: 360 }];
    const targetsBefore = (await store.getMe(id)).targets;
    expect(
      await store.saveWeek(
        id,
        {
          week: { workPattern: 'fixed', workBlocks: nightShift, dayStartMinute: 240 },
          plannedActivities: [football],
        },
        now,
      ),
    ).toBe(true);
    expect(
      await store.saveTrainingProfile(id, { experience: 'beginner', equipment: 'full_gym' }, now),
    ).toBe(true);
    const withWeek = (await store.getMe(id)).profile;
    expect(withWeek?.week).toEqual({
      workPattern: 'fixed',
      workBlocks: nightShift,
      dayStartMinute: 240,
    });
    expect(withWeek?.plannedActivities).toEqual([football]);
    expect(withWeek).toMatchObject({
      trainingExperience: 'beginner',
      equipmentAccess: 'full_gym',
      injuryAreas: [],
    });
    // Spec 030 AC5: the injury areas, kept when a later write leaves them out.
    await store.saveTrainingProfile(
      id,
      { experience: 'beginner', equipment: 'full_gym', injuryAreas: ['knee', 'lower_back'] },
      now,
    );
    await store.saveTrainingProfile(id, { experience: 'beginner', equipment: 'full_gym' }, now);
    expect((await store.getMe(id)).profile?.injuryAreas).toEqual(['knee', 'lower_back']);
    // Without an evaluation (same training load) the targets row is untouched.
    expect((await store.getMe(id)).targets).toEqual(targetsBefore);

    // Spec 010: the routine, its sessions kept by id and the rotation link of a workout (AC22).
    const programId = crypto.randomUUID();
    const [sessionA, sessionB] = [crypto.randomUUID(), crypto.randomUUID()];
    const target = (sets: number) => ({
      exerciseId,
      label: 'Press AC25 bis',
      tracking: 'weight_reps' as const,
      sets,
      repsMin: 8,
      repsMax: 12,
      durationS: null,
      restS: 120,
    });
    const program = {
      id: programId,
      name: 'Rutina AC24',
      origin: 'template' as const,
      templateKey: 'full-body-ab',
      aiJobId: null,
      sessions: [
        { id: sessionA, name: 'Rutina A', exercises: [target(3)] },
        { id: sessionB, name: 'Rutina B', exercises: [target(2)] },
      ],
      recordedAt: iso(7000),
    };
    expect(await store.upsertProgram(id, program)).toEqual(program);
    expect(await store.getProgram(id)).toEqual(program);
    expect(await store.upsertProgram(id, { ...program, id: crypto.randomUUID() })).toBe('id_taken');
    expect(await store.programSessionOwner(id, sessionB)).toBe('own');
    expect(await store.programSessionOwner(crypto.randomUUID(), sessionB)).toBe('other');
    const fromB = {
      ...edited,
      id: crypto.randomUUID(),
      programSessionId: sessionB,
      recordedAt: iso(7100),
    };
    expect((await store.upsertWorkout(id, fromB))?.programSessionId).toBe(sessionB);
    // Session B left out: the workout keeps its sets and loses the link.
    const onlyA = { ...program, sessions: [program.sessions[0]!], recordedAt: iso(7200) };
    expect(await store.upsertProgram(id, onlyA)).toEqual(onlyA);
    expect(await store.programSessionOwner(id, sessionB)).toBe('missing');
    const unlinked = (await store.listWorkouts(id, TODAY, TODAY)).find((w) => w.id === fromB.id);
    expect(unlinked).toMatchObject({ programSessionId: null, exercises: [{ sets: [set(1, 70)] }] });
    // An older write changes nothing; a delete is a tombstone that an older write cannot undo.
    expect(
      await store.upsertProgram(id, { ...program, name: 'Vieja', recordedAt: iso(7150) }),
    ).toEqual(onlyA);
    await store.deleteProgram(id, programId, iso(7300));
    expect(await store.getProgram(id)).toBeNull();
    expect(await store.upsertProgram(id, { ...onlyA, recordedAt: iso(7250) })).toBeNull();
    // Spec 030 AC11: a routine from an AI program keeps its job.
    const second = {
      ...onlyA,
      id: crypto.randomUUID(),
      origin: 'ai' as const,
      templateKey: null,
      aiJobId: jobId,
      sessions: [{ ...onlyA.sessions[0]!, id: crypto.randomUUID() }],
      recordedAt: iso(7400),
    };
    expect(await store.upsertProgram(id, second)).toEqual(second);

    // Spec 035: the insights of a week, the first one stored wins, and at most 3 calls.
    const insights = {
      weekStart: '2026-11-16',
      patterns: [
        {
          kind: 'training_change' as const,
          passages: [],
          limits: [],
          trainedMinutes: 200,
          beforeMinutes: 60,
        },
      ],
      missing: ['food' as const],
      rulesVersion: 'insights-v1',
    };
    expect(await store.insertWeeklyInsights(id, insights, new Date())).toMatchObject(insights);
    expect(
      await store.insertWeeklyInsights(id, { ...insights, patterns: [] }, new Date()),
    ).toMatchObject(insights);
    const calls = [];
    for (let i = 0; i < 4; i++) calls.push(await store.takeInsightCall(id, insights.weekStart));
    expect(calls).toEqual([true, true, true, false]);
    const insightTexts = { locale: 'es' as const, opening: 'Hola.', facts: [] };
    await store.setInsightTexts(id, insights.weekStart, insightTexts);
    expect(await store.listWeeklyInsights(id, 5)).toMatchObject([
      { ...insights, texts: insightTexts, aiCalls: 3 },
    ]);
    expect((await store.exportUser(id)).weeklyInsights).toMatchObject([{ texts: insightTexts }]);

    // Spec 036: the first offers stored win, a completed challenge is final, an achievement stays once.
    const challenges = {
      weekStart: '2026-11-16',
      offers: [{ kind: 'log_days' as const, usual: 2, target: 3 }],
      rulesVersion: 'challenges-v1',
    };
    const reached = { weekStart: challenges.weekStart, completedOn: '2026-11-18', points: 20 };
    await store.insertChallengeWeek(id, challenges, new Date());
    expect(
      await store.insertChallengeWeek(id, { ...challenges, offers: [] }, new Date()),
    ).toMatchObject({ offers: challenges.offers, chosenKind: null, seen: false });
    expect(await store.completeChallenge(id, { ...reached, kind: 'log_days' })).toBe(false);
    expect(await store.chooseChallenge(id, challenges.weekStart, 'log_days')).toBe(true);
    expect(await store.completeChallenge(id, { ...reached, kind: 'log_days' })).toBe(true);
    expect(await store.completeChallenge(id, { ...reached, kind: 'log_days' })).toBe(false);
    expect(await store.chooseChallenge(id, challenges.weekStart, null)).toBe(false);
    const achievement = { code: 'challenges_1' as const, earnedOn: '2026-11-18', points: 10 };
    await store.addAchievements(id, [achievement], new Date());
    await store.addAchievements(id, [{ ...achievement, points: 50 }], new Date());
    await store.markChallengesSeen(
      id,
      { challenges: [challenges.weekStart], achievements: ['challenges_1'] },
      new Date(),
    );
    expect(await store.listChallengeWeeks(id)).toMatchObject([
      { chosenKind: 'log_days', completedOn: '2026-11-18', points: 20, seen: true },
    ]);
    expect(await store.listAchievements(id)).toEqual([{ ...achievement, seen: true }]);
    expect((await store.getAchievementHistory(id)).workoutDays.length).toBeGreaterThan(0);
    expect(await store.listPlannedMealTimes(id, '2020-01-01', '2030-01-01')).toBeInstanceOf(Array);
    expect(await store.getChallengesEnabled(id)).toBe(true);
    expect(await store.setChallengesEnabled(id, false, new Date())).toBe(true);
    expect(await store.exportUser(id)).toMatchObject({
      weeklyChallenges: [{ ...challenges, chosenKind: 'log_days' }],
      achievements: [achievement],
      challengesEnabled: false,
    });

    // Spec 031: the weekly proposal, its decision with the routine in one transaction, and the undo.
    const adaptation = {
      weekStart: '2026-11-16',
      programId: second.id,
      status: 'proposed' as const,
      changes: [{ kind: 'deload' as const, id: 'deload' as const }],
      reasons: [],
      inputs: {
        sessionsDone: 3,
        sessionsExpected: null,
        meanRpe: 9,
        tiredDays: 4,
        tiredSigns: ['effort' as const, 'sleep_stress' as const],
      },
      rulesVersion: 'adaptation-v1',
    };
    const week = adaptation.weekStart;
    expect(await store.insertTrainingAdaptation(id, adaptation, new Date())).toMatchObject(
      adaptation,
    );
    const firstStored = await store.insertTrainingAdaptation(
      id,
      { ...adaptation, reasons: ['ask_doctor'] },
      new Date(),
    );
    expect(firstStored.reasons).toEqual([]);
    await store.setAdaptationJob(id, week, jobId);
    await store.setAdaptationTexts(id, week, {
      texts: { summary: null, reasons: [] },
      changes: adaptation.changes,
    });
    const lighter = {
      ...second,
      sessions: second.sessions.map((s) => ({
        ...s,
        exercises: s.exercises.map((e) => ({
          ...e,
          next: { weightKg: 60, reps: null, durationS: null, setAt: iso(7450) },
        })),
      })),
      recordedAt: iso(7450),
    };
    const accepted = {
      status: 'accepted' as const,
      appliedIds: ['deload'],
      before: { sessions: second.sessions, appliedAt: lighter.recordedAt },
      deload: { from: '2026-11-24', to: '2026-11-30' },
      program: { next: lighter, expectedRecordedAt: iso(1) },
    };
    // The routine is not the one read: nothing is written.
    expect(await store.decideTrainingAdaptation(id, week, new Date(), accepted)).toBe('stale');
    accepted.program.expectedRecordedAt = second.recordedAt;
    expect(await store.decideTrainingAdaptation(id, week, new Date(), accepted)).toBe('ok');
    expect(await store.decideTrainingAdaptation(id, week, new Date(), accepted)).toBe('decided');
    expect(await store.getProgram(id)).toEqual(lighter);
    const [stored] = await store.listTrainingAdaptations(id, 5);
    expect(stored).toMatchObject({
      status: 'accepted',
      aiJobId: jobId,
      deload: accepted.deload,
      before: { appliedAt: lighter.recordedAt },
      texts: { summary: null, reasons: [] },
    });
    const undone = { ...second, recordedAt: iso(7460) };
    expect(
      await store.reopenTrainingAdaptation(id, week, {
        next: undone,
        expectedRecordedAt: lighter.recordedAt,
      }),
    ).toBe('ok');
    expect(await store.getProgram(id)).toEqual(undone);
    expect(await store.reopenTrainingAdaptation(id, week, null)).toBe('stale');
    expect((await store.exportUser(id)).trainingAdaptations).toMatchObject([
      { weekStart: week, status: 'proposed', deload: null, decidedAt: null },
    ]);
    expect(await store.upsertProgram(id, { ...onlyA, recordedAt: iso(7500) })).toBe(
      'program_exists',
    );
    const exportedPrograms = (await store.exportUser(id)).programs;
    expect(exportedPrograms.map((p) => [p.id, p.deletedAt !== null])).toEqual([
      [programId, true],
      [second.id, false],
    ]);

    // Spec 011: the daily check-in on the real SQL, with the write rules of AC15.
    const checkin = {
      localDate: TODAY,
      sleepMinutes: 330,
      stress: 'high' as const,
      workShift: 'night' as const,
      shiftStartMinute: 1320,
      shiftEndMinute: 360,
      source: 'manual' as const,
      recordedAt: iso(8000),
    };
    expect(await store.upsertCheckin(id, checkin)).toEqual(checkin);
    expect(
      await store.upsertCheckin(id, { ...checkin, sleepMinutes: 510, recordedAt: iso(7900) }),
    ).toEqual(checkin);
    expect(await store.deleteCheckin(id, TODAY, iso(8100))).toBeNull();
    expect(await store.upsertCheckin(id, { ...checkin, recordedAt: iso(8050) })).toBeNull();
    // A delete with no row stores a tombstone; a newer delete moves it forward.
    const yesterday = addDays(TODAY, -1);
    expect(await store.deleteCheckin(id, yesterday, iso(8100))).toBeNull();
    expect(await store.deleteCheckin(id, yesterday, iso(8300))).toBeNull();
    expect(
      await store.upsertCheckin(id, { ...checkin, localDate: yesterday, recordedAt: iso(8200) }),
    ).toBeNull();
    const dayOff = {
      ...checkin,
      workShift: 'off' as const,
      shiftStartMinute: null,
      shiftEndMinute: null,
      recordedAt: iso(8400),
    };
    expect(await store.upsertCheckin(id, dayOff)).toEqual(dayOff);
    expect(await store.listCheckins(id, yesterday, TODAY)).toEqual([dayOff]);
    expect(
      (await store.exportUser(id)).checkins.map((c) => [c.localDate, c.deletedAt !== null]),
    ).toEqual([
      [yesterday, true],
      [TODAY, false],
    ]);

    // Spec 013: the plan on the real SQL, its bulk writes with the rules of AC23, and the links.
    const plannedEgg = {
      id: crypto.randomUUID(),
      localDate: TODAY,
      mealType: 'dinner' as const,
      foodId: egg.id,
      servingId: egg.servings[0]!.id,
      servings: 1,
      servingLabel: egg.servings[0]!.labelEs,
      grams: egg.servings[0]!.grams,
      unit: 'g' as const,
      label: egg.nameEs,
      nutrients: { kcal: 80.5, proteinG: 6.5, carbsG: 0.5, fatG: 5.5, fiberG: null },
      recordedAt: iso(9000),
      proposalId: null as string | null,
      containerId: null as string | null,
      origin: 'manual' as 'manual' | 'menu',
    };
    const plannedQuick = {
      ...plannedEgg,
      id: crypto.randomUUID(),
      mealType: 'lunch' as const,
      foodId: null,
      servingId: null,
      servings: null,
      servingLabel: null,
      grams: null,
      label: 'Menú AC25',
    };
    expect(await store.writePlannedMealItems(id, [plannedEgg, plannedQuick], [])).toEqual([
      plannedEgg,
      plannedQuick,
    ]);
    // Sent again older: it loses. A delete is a tombstone an older write cannot undo.
    expect(
      await store.writePlannedMealItems(
        id,
        [{ ...plannedEgg, mealType: 'breakfast', recordedAt: iso(8900) }],
        [],
      ),
    ).toEqual([plannedEgg]);
    expect(
      await store.writePlannedMealItems(id, [], [{ id: plannedQuick.id, recordedAt: iso(9100) }]),
    ).toEqual([]);
    expect(
      await store.writePlannedMealItems(id, [{ ...plannedQuick, recordedAt: iso(9050) }], []),
    ).toEqual([]);
    expect((await store.listPlan(id, TODAY, TODAY)).mealItems).toEqual([plannedEgg]);
    expect(await store.writePlannedMealItems(crypto.randomUUID(), [plannedEgg], [])).toBe(
      'id_taken',
    );

    // Spec 028: a menu stored with its items in one write; the store sets their origin (AC14, AC17).
    const menu = {
      id: crypto.randomUUID(),
      kind: 'meal' as const,
      origin: 'menu' as const,
      aiJobId: null,
      fromDate: TODAY,
      toDate: addDays(TODAY, 1),
      recordedAt: iso(9300),
    };
    const menuItem = {
      ...plannedEgg,
      id: crypto.randomUUID(),
      containerId: menu.id as string | null,
      recordedAt: iso(9300),
    };
    expect(
      await store.writePlannedMealItems(id, [menuItem], [], { upserts: [menu], deletes: [] }),
    ).toEqual([{ ...menuItem, origin: 'menu' }]);
    expect((await store.listPlan(id, TODAY, TODAY)).containers).toEqual([menu]);
    // Edited without its container: it keeps it (AC17).
    expect(
      await store.writePlannedMealItems(
        id,
        [{ ...menuItem, containerId: null, mealType: 'lunch', recordedAt: iso(9310) }],
        [],
      ),
    ).toEqual([{ ...menuItem, mealType: 'lunch', origin: 'menu', recordedAt: iso(9310) }]);
    // A container that is not the user's: nothing written.
    expect(
      await store.writePlannedMealItems(
        id,
        [plannedEgg, { ...menuItem, id: crypto.randomUUID(), containerId: crypto.randomUUID() }],
        [],
      ),
    ).toEqual({ unknownContainer: 1 });
    // "Quitar este menú" (AC16): its pending items and the container.
    expect(
      await store.writePlannedMealItems(id, [], [{ id: menuItem.id, recordedAt: iso(9320) }], {
        upserts: [],
        deletes: [{ id: menu.id, recordedAt: iso(9320) }],
      }),
    ).toEqual([]);
    expect((await store.listPlan(id, TODAY, TODAY)).containers).toEqual([]);
    expect((await store.exportUser(id)).plan.containers).toEqual([
      expect.objectContaining({
        id: menu.id,
        recordedAt: iso(9320),
        deletedAt: expect.any(String),
      }),
    ]);

    const liveSession = second.sessions[0]!;
    const plannedGym = {
      id: crypto.randomUUID(),
      localDate: TODAY,
      startMinute: 1110,
      kind: 'gym' as const,
      activity: null,
      name: liveSession.name,
      minutes: 60,
      isMatch: false,
      programSessionId: liveSession.id as string | null,
      repeatWorkoutId: null as string | null,
      recordedAt: iso(9200),
      proposalId: null as string | null,
      containerId: null as string | null,
      origin: 'manual' as const,
    };
    // A session of the deleted routine keeps its link (its row is kept); core reads it as stale.
    const staleGym = { ...plannedGym, id: crypto.randomUUID(), startMinute: null };
    staleGym.programSessionId = sessionA;
    const repeat = { ...plannedGym, id: crypto.randomUUID(), startMinute: 600, name: 'Pecho' };
    repeat.programSessionId = null;
    repeat.repeatWorkoutId = fromB.id;
    const match = {
      ...plannedGym,
      id: crypto.randomUUID(),
      startMinute: 660,
      kind: 'sport' as const,
      activity: 'football' as const,
      name: null,
      minutes: 90,
      isMatch: true,
      programSessionId: null,
    };
    expect(await store.writePlannedWorkouts(id, [plannedGym, staleGym, repeat, match], [])).toEqual(
      [plannedGym, staleGym, repeat, match],
    );
    expect((await store.listPlan(id, TODAY, TODAY)).workouts.map((w) => w.id)).toEqual([
      repeat.id,
      match.id,
      plannedGym.id,
      staleGym.id,
    ]);
    // A deleted workout to repeat reads as a free gym session.
    await store.deleteWorkout(id, fromB.id, iso(9300));
    const afterDelete = (await store.listPlan(id, TODAY, TODAY)).workouts;
    expect(afterDelete.find((w) => w.id === repeat.id)?.repeatWorkoutId).toBeNull();
    expect(afterDelete.find((w) => w.id === staleGym.id)?.programSessionId).toBe(sessionA);
    expect(await store.workoutOwner(id, fromB.id)).toBe('own');

    // The logs link back to the plan; the plan row never changes when it is logged.
    const fromPlan = {
      ...item,
      id: crypto.randomUUID(),
      inputMethod: 'plan' as const,
      plannedItemId: plannedEgg.id,
      recordedAt: iso(9400),
    };
    expect((await store.upsertMealItem(id, fromPlan))?.plannedItemId).toBe(plannedEgg.id);
    const doneWorkout = {
      ...edited,
      id: crypto.randomUUID(),
      plannedWorkoutId: plannedGym.id,
      recordedAt: iso(9400),
    };
    expect((await store.upsertWorkout(id, doneWorkout))?.plannedWorkoutId).toBe(plannedGym.id);
    expect(await store.plannedItemOwner(id, plannedEgg.id)).toBe('own');
    expect(await store.plannedItemOwner(crypto.randomUUID(), plannedEgg.id)).toBe('other');
    expect(await store.plannedItemOwner(id, crypto.randomUUID())).toBe('missing');
    expect(await store.plannedWorkoutOwner(id, plannedGym.id)).toBe('own');
    const exportedPlan = await store.exportUser(id);
    expect(exportedPlan.plan.mealItems.map((i) => [i.id, i.deletedAt !== null])).toEqual([
      [plannedEgg.id, false],
      [plannedQuick.id, true],
      // Spec 028: the item of the removed menu.
      [menuItem.id, true],
    ]);
    expect(exportedPlan.plan.workouts).toHaveLength(4);
    expect(exportedPlan.mealItems.find((i) => i.id === fromPlan.id)?.plannedItemId).toBe(
      plannedEgg.id,
    );

    // Spec 014: a review stored once, decided once with its calibration, then the reset.
    const review = {
      weekStart: '2026-11-16',
      status: 'proposed' as const,
      summary: {
        daysLogged: 7,
        foodDays: 7,
        averageKcal: 2000,
        targetKcal: 2000,
        weightAverageKg: 70,
        weightRateKgPerWeek: 0,
        weightRatePerWeek: 0,
        workouts: 0,
        workoutMinutes: 0,
        checkinDays: 0,
        poorSleepDays: 0,
        highStressDays: 0,
      },
      proposal: { kcalDelta: -100, fromKcal: 2000, toKcal: 1920 },
      reasons: ['slow_loss' as const],
      rulesVersion: 'review-v1',
    };
    expect((await store.insertWeeklyReview(id, review, new Date())).proposal).toEqual(
      review.proposal,
    );
    const storedAgain = await store.insertWeeklyReview(
      id,
      { ...review, reasons: ['on_track'] },
      new Date(),
    );
    expect(storedAgain.reasons).toEqual(['slow_loss']);
    const beforeReview = await store.getMe(id);
    const currentTargets = targetsOnly(beforeReview.targets!);
    const calibration = {
      calibrationKcal: -100,
      evaluation: {
        goal: beforeReview.profile!.goal,
        safetyFlags: beforeReview.profile!.safetyFlags,
        targets: { ...currentTargets, kcal: 1920 },
      },
    };
    expect(
      await store.decideWeeklyReview(id, '2026-11-16', 'accepted', new Date(), calibration),
    ).toBe('ok');
    expect(await store.decideWeeklyReview(id, '2026-11-16', 'rejected', new Date(), null)).toBe(
      'decided',
    );
    expect(await store.decideWeeklyReview(id, '2026-11-09', 'rejected', new Date(), null)).toBe(
      'not_found',
    );
    const afterReview = await store.getMe(id);
    expect(afterReview.profile?.energyCalibrationKcal).toBe(-100);
    expect(afterReview.targets?.kcal).toBe(1920);
    expect(await store.getCalibrationChange(id)).not.toBeNull();
    expect((await store.listWeeklyReviews(id, 5)).map((r) => r.status)).toEqual(['accepted']);
    expect(await store.setCalibration(id, { ...calibration, calibrationKcal: 0 }, new Date())).toBe(
      true,
    );
    expect((await store.getMe(id)).profile?.energyCalibrationKcal).toBe(0);
    expect((await store.listTargetsHistory(id)).length).toBeGreaterThanOrEqual(3);
    await store.deleteAllCheckins(id, new Date());
    expect(await store.listCheckins(id, '2026-01-01', '2026-12-31')).toEqual([]);
    expect((await store.exportUser(id)).weeklyReviews.map((r) => r.weekStart)).toEqual([
      '2026-11-16',
    ]);

    // Spec 015: the assistant's usage (an answer refused by core stores its reason; failed calls are
    // left out of the cap) and the sticky `ed_soft_stop` with its targets.
    const assistantCall = {
      feature: 'assistant' as const,
      model: 'claude-haiku-5-5' as const,
      inputTokens: 11_000,
      outputTokens: 400,
      costUsd: 0.0016,
      latencyMs: 4700,
    };
    await store.recordAiUsage(id, { ...assistantCall, status: 'ok' }, new Date());
    await store.recordAiUsage(
      id,
      { ...assistantCall, status: 'ungrounded:ungrounded_number' },
      new Date(),
    );
    await store.recordAiUsage(id, { ...assistantCall, status: 'error' }, new Date());
    expect(await store.countAiUsage(id, 'assistant', new Date(0))).toBe(3);
    expect(await store.countAiUsage(id, 'assistant', new Date(0), { answeredOnly: true })).toBe(2);
    const beforeStop = await store.getMe(id);
    const seen: unknown[] = [];
    expect(
      await store.updateSafety(
        id,
        (state) => {
          seen.push(state.targets?.kcal);
          return {
            profile: {
              goal: 'maintain',
              safetyFlags: [...state.profile.safetyFlags, 'ed_soft_stop'],
            },
            targets: { ...state.targets!, kcal: 2010 },
            event: { action: 'raised', source: 'assistant' },
          };
        },
        new Date(),
      ),
    ).toBe(true);
    expect(seen).toEqual([beforeStop.targets?.kcal]);
    const afterStop = await store.getMe(id);
    expect(afterStop.profile?.safetyFlags).toContain('ed_soft_stop');
    expect(afterStop.profile?.goal).toBe('maintain');
    expect(afterStop.targets?.kcal).toBe(2010);
    // Spec 017 AC1, AC10: the raise is recorded in the same transaction, and exported.
    expect(afterStop.safetyEvents.map((e) => [e.action, e.source])).toEqual([
      ['raised', 'assistant'],
    ]);
    expect((await store.exportUser(id)).safetyEvents).toHaveLength(1);
    expect(await store.updateSafety(id, () => null, new Date())).toBe(false);
    expect(await store.updateSafety(crypto.randomUUID(), () => null, new Date())).toBe(false);

    // Spec 022 part (a): the professional side, the codes and the links of both sides, with a second
    // account as the other side (the user is a client of it and its professional at once).
    const other = await fetch(`${base}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `ac24-pro-${crypto.randomUUID()}@example.test`,
        email_confirm: true,
      }),
    });
    expect(other.status).toBe(200);
    otherId = ((await other.json()) as { id: string }).id;
    const otherUser = otherId;
    await store.saveProfile(
      otherUser,
      {
        profile: {
          sex: 'male',
          birthDate: '1985-03-02',
          heightCm: 180,
          weightKg: 80,
          targetWeightKg: null,
          jobActivity: 'sedentary',
          plannedActivities: [],
          requestedGoal: 'maintain',
          goal: 'maintain',
          trainingFocus: 'hypertrophy',
          safetyFlags: [],
          injuries: null,
          units: input.units,
          locale: input.locale,
        },
        dietaryPrefs: input.dietaryPrefs,
        targets: null,
        today: TODAY,
      },
      now,
    );
    const request = {
      professions: ['training', 'nutrition'] as ('nutrition' | 'training')[],
      fullName: 'Ana López García',
      registryBody: 'CODINMA',
      registryNumber: 'AND-00123',
      country: 'ES' as const,
    };
    expect(await store.requestProfessional(id, request, now)).toBe('ok');
    expect(await store.requestProfessional(id, request, now)).toBe('exists');
    expect(await store.requestProfessional(crypto.randomUUID(), request, now)).toBe('no_profile');
    expect(await store.requestProfessional(otherUser, request, now)).toBe('ok');
    await db
      .update(schema.professionalProfiles)
      .set({ status: 'rejected', statusReason: 'Número no encontrado' })
      .where(eq(schema.professionalProfiles.userId, id));
    // A rejected request is replaced by a new one (AC2).
    expect(await store.requestProfessional(id, request, now)).toBe('ok');
    expect((await store.getProfessional(id))?.professions).toEqual(['nutrition', 'training']);
    await db
      .update(schema.professionalProfiles)
      .set({ status: 'approved' })
      .where(inArray(schema.professionalProfiles.userId, [id, otherUser]));

    // The user's code, redeemed by the other account (AC3, AC4): wrong codes are counted (D2).
    const expiresAt = new Date(now.getTime() + 86_400_000);
    expect(await store.saveLinkCode(id, 'a'.repeat(64), expiresAt, now)).toBe('ok');
    expect(await store.saveLinkCode(otherUser, 'a'.repeat(64), expiresAt, now)).toBe('collision');
    expect(await store.saveLinkCode(id, 'b'.repeat(64), expiresAt, now)).toBe('ok');
    expect(await store.getLinkCodeExpiry(id)).toEqual(expiresAt);
    expect(await store.redeemLinkCode(otherUser, 'a'.repeat(64), 'María', now)).toBe('not_found');
    expect((await store.getProfessional(otherUser))?.wrongCodes.count).toBe(1);
    const redeemed = await store.redeemLinkCode(otherUser, 'b'.repeat(64), 'María', now);
    if (typeof redeemed === 'string') throw new Error(`redeem: ${redeemed}`);
    expect(redeemed.link).toMatchObject({ clientId: id, proId: otherUser, status: 'pending' });
    expect(await store.getLinkCodeExpiry(id)).toBeNull();
    const asClient = redeemed.link.id;
    // And the other account's code, redeemed by the user: two links, one each way.
    expect(await store.saveLinkCode(otherUser, 'c'.repeat(64), expiresAt, now)).toBe('ok');
    const reverse = await store.redeemLinkCode(id, 'c'.repeat(64), 'Luis', now);
    if (typeof reverse === 'string') throw new Error(`redeem: ${reverse}`);
    const asPro = reverse.link.id;
    const take = (scopes: ('nutrition' | 'training')[]) => () => ({
      scopes,
      consentVersion: CONSENT_VERSION,
    });
    expect(await store.setLinkScopes(id, asClient, take(['nutrition']), now)).toMatchObject({
      status: 'active',
      scopes: ['nutrition'],
      consentVersion: CONSENT_VERSION,
    });
    expect(await store.setLinkScopes(otherUser, asPro, take(['training']), now)).toMatchObject({
      status: 'active',
    });
    expect(
      await store.setLinkScopes(id, asClient, take(['nutrition', 'training']), now),
    ).toMatchObject({
      scopes: ['nutrition', 'training'],
    });
    expect(await store.setLinkScopes(id, asPro, take(['nutrition']), now)).toBe('not_found');
    const [clientView] = await store.listClientLinks(id);
    expect(clientView?.professional).toMatchObject({
      fullName: 'Ana López García',
      status: 'approved',
    });
    expect(clientView?.history.map((e) => e.kind)).toEqual([
      'requested',
      'accepted',
      'scope_changed',
    ]);

    // The professional's side: the client's last log day within the scopes, the label, the view.
    await store.upsertMealItem(id, {
      id: crypto.randomUUID(),
      localDate: '2026-11-20',
      mealType: 'lunch',
      foodId: null,
      servingId: null,
      servings: null,
      servingLabel: null,
      grams: null,
      unit: 'g',
      label: 'Lentejas',
      nutrients: { kcal: 450, proteinG: 25, carbsG: 60, fatG: 9, fiberG: null },
      inputMethod: 'quick_add',
      plannedItemId: null,
      recordedAt: new Date().toISOString(),
    });
    const [proView] = await store.listProLinks(otherUser);
    expect(proView?.link.id).toBe(asClient);
    expect((proView?.lastLogDate ?? '') >= '2026-11-20').toBe(true);
    expect((await store.getActiveProLink(otherUser, id))?.id).toBe(asClient);
    expect(await store.getActiveProLink(id, id)).toBeNull();
    expect((await store.setLinkLabel(otherUser, asClient, 'María L.'))?.clientLabel).toBe(
      'María L.',
    );
    expect(await store.setLinkLabel(id, asClient, 'X')).toBeNull();
    await store.recordLinkView(asClient, now);
    expect((await store.getActiveProLink(otherUser, id))?.lastViewedAt).toBe(now.toISOString());

    // AC19: both sides in the export, no client health data on the professional's side.
    const exportedPro = (await store.exportUser(id)).professionals;
    expect(exportedPro.profile?.status).toBe('approved');
    expect(exportedPro.links.map((l) => [l.id, l.status, l.history.length])).toEqual([
      [asClient, 'active', 3],
    ]);
    expect(exportedPro.clients.map((l) => [l.id, l.clientLabel, l.scopes])).toEqual([
      [asPro, 'Luis', ['training']],
    ]);
    // Spec 022 part (b): the other account proposes targets and a plan to the user, and the user, as a
    // professional, proposes plans to the other account (AC11, AC13, AC15, AC17, AC21).
    const at = (s: number) => new Date(now.getTime() + s * 1000);
    const proposalDay = addDays(TODAY, 2);
    const planWrite = (proId: string, clientId: string, linkId: string) => ({
      linkId,
      proId,
      clientId,
      scopes: ['training'] as ProScope[],
      content: {
        kind: 'plan' as const,
        mealItems: [],
        workouts: [
          {
            id: crypto.randomUUID(),
            localDate: proposalDay,
            startMinute: 1080,
            kind: 'gym' as const,
            activity: null,
            name: 'Torso',
            minutes: 60,
            isMatch: false,
            programSessionId: null,
            repeatWorkoutId: null,
            recordedAt: now.toISOString(),
          },
        ],
      },
      note: null,
      firstDate: proposalDay,
      lastDate: proposalDay,
      expiresAt: null,
      today: TODAY,
    });
    const proposedTargets = { kcal: 2000, proteinG: 120, carbsG: 230, fatG: 65 };
    const sentTargets = await store.createProposal(
      {
        linkId: asClient,
        proId: otherUser,
        clientId: id,
        scopes: ['nutrition'],
        content: { kind: 'targets', targets: proposedTargets },
        note: 'Para empezar',
        firstDate: null,
        lastDate: null,
        expiresAt: at(14 * 86_400),
        today: TODAY,
      },
      at(1),
    );
    const pendingPlan = await store.createProposal(planWrite(otherUser, id, asClient), at(2));
    if (typeof sentTargets === 'string' || typeof pendingPlan === 'string') {
      throw new Error(`propose: ${String(sentTargets)} ${String(pendingPlan)}`);
    }
    // A scope the link does not hold is refused (AC21).
    expect(
      await store.createProposal(
        { ...planWrite(id, otherUser, asPro), scopes: ['nutrition'] },
        now,
      ),
    ).toBe('not_found');
    const targetsApplication = { kind: 'targets' as const, targets: proposedTargets };
    expect(await store.acceptProposal(id, sentTargets.id, targetsApplication, at(3))).toMatchObject(
      {
        status: 'accepted',
      },
    );
    expect(await store.acceptProposal(id, sentTargets.id, targetsApplication, at(3))).toBe(
      'proposal_decided',
    );
    expect(await store.getTargetOverride(id)).toMatchObject({
      ...proposedTargets,
      proposalId: sentTargets.id,
      proId: otherUser,
      professionalName: 'Ana López García',
      linkActive: true,
      suspendedAt: null,
      removedAt: null,
    });
    await store.suspendTargetOverride(id, at(4));
    await store.suspendTargetOverride(id, at(5));
    expect((await store.getTargetOverride(id))?.suspendedAt).toBe(at(4).toISOString());
    expect(await store.removeTargetOverride(id, at(6))).toBe(true);
    expect(await store.removeTargetOverride(id, at(7))).toBe(false);

    // As a professional: one plan accepted (its rows carry the proposal), one left pending.
    const acceptedPlan = await store.createProposal(planWrite(id, otherUser, asPro), at(8));
    const leftPending = await store.createProposal(planWrite(id, otherUser, asPro), at(9));
    if (typeof acceptedPlan === 'string' || typeof leftPending === 'string') {
      throw new Error(`propose: ${String(acceptedPlan)} ${String(leftPending)}`);
    }
    if (acceptedPlan.content.kind !== 'plan') throw new Error('expected a plan');
    const upserts = acceptedPlan.content.workouts.map((w) => ({
      ...w,
      proposalId: acceptedPlan.id,
    }));
    const planChanges = {
      mealItems: { upserts: [], deletes: [] },
      workouts: { upserts, deletes: [] },
    };
    expect(
      await store.acceptProposal(
        otherUser,
        acceptedPlan.id,
        { kind: 'plan', changes: planChanges },
        at(10),
      ),
    ).toMatchObject({ status: 'accepted' });
    expect((await store.listPlan(otherUser, proposalDay, proposalDay)).workouts).toEqual([
      expect.objectContaining({ id: upserts[0]!.id, proposalId: acceptedPlan.id }),
    ]);
    expect(
      (await store.listProProposals(id, otherUser, new Date(0))).map((p) => [p.id, p.status]),
    ).toEqual([
      [leftPending.id, 'pending'],
      [acceptedPlan.id, 'accepted'],
    ]);

    // The client ends the link it holds with the other account (AC6); it stays for the history.
    expect(await store.endLink('client', id, asClient, now)).toBe(true);
    expect(await store.endLink('client', id, asClient, now)).toBe(false);
    expect(await store.listClientLinks(id)).toEqual([]);
    expect((await store.exportUser(id)).professionals.links[0]).toMatchObject({
      status: 'ended',
      endedBy: 'client',
    });
    // Ending the link withdrew the plan still pending (AC6, AC18); both sides are exported (AC19).
    const exportedSides = (await store.exportUser(id)).professionals;
    expect(exportedSides.proposals.map((p) => [p.id, p.status, p.professional?.fullName])).toEqual([
      [sentTargets.id, 'accepted', 'Ana López García'],
      [pendingPlan.id, 'withdrawn', 'Ana López García'],
    ]);
    expect(exportedSides.sentProposals.map((p) => [p.id, p.status])).toEqual([
      [acceptedPlan.id, 'accepted'],
      [leftPending.id, 'pending'],
    ]);
    expect(exportedSides.targetOverride).toMatchObject({
      ...proposedTargets,
      linkActive: false,
      suspendedAt: at(4).toISOString(),
      removedAt: at(6).toISOString(),
    });
    const linkIds = [asClient, asPro];

    // Spec 023: the water counter on the real SQL (AC8, AC6, D7, D8, D10, AC13).
    const water = {
      id: crypto.randomUUID(),
      localDate: TODAY,
      ml: 250,
      drankAt: now.toISOString(),
      recordedAt: now.toISOString(),
    };
    expect(await store.upsertWaterEntry(id, water, now)).toEqual(water);
    const beforeWater = new Date(now.getTime() - 60_000).toISOString();
    const afterWater = new Date(now.getTime() + 60_000).toISOString();
    expect(
      await store.upsertWaterEntry(id, { ...water, ml: 500, recordedAt: beforeWater }, now),
    ).toEqual(water);
    const gone = { ...water, id: crypto.randomUUID(), ml: 500, drankAt: afterWater };
    await store.upsertWaterEntry(id, gone, now);
    expect(await store.deleteWaterEntry(id, gone.id, afterWater)).toBeNull();
    expect(await store.upsertWaterEntry(id, gone, now)).toBeNull();
    expect(await store.listWaterEntries(id, TODAY, TODAY)).toEqual([water]);
    // A tombstone older than 30 days goes with the next write (D8).
    const purged = { ...water, id: crypto.randomUUID() };
    await store.upsertWaterEntry(id, purged, now);
    await store.deleteWaterEntry(id, purged.id, afterWater);
    await db
      .update(schema.waterEntries)
      .set({ deletedAt: new Date(now.getTime() - 31 * 86_400_000) })
      .where(eq(schema.waterEntries.id, purged.id));
    await store.upsertWaterEntry(id, water, now);
    // The drinks of the food log: milk counts; beer and a recipe with beer do not (AC6, D7).
    const milk = catalog.find((f) => f.key === 'c-leche-entera')!;
    const beer = catalog.find((f) => f.key === 'e-cerveza')!;
    expect([milk.unit, beer.unit]).toEqual(['ml', 'ml']);
    const shandyId = crypto.randomUUID();
    const shandyValues = { kcal: 30, proteinG: 0.3, carbsG: 4, fatG: 0, fiberG: null };
    await store.upsertRecipe(
      id,
      shandyId,
      {
        name: 'Clara AC6',
        unit: 'ml',
        per100g: shandyValues,
        servings: [{ id: crypto.randomUUID(), labelEs: '1 vaso', labelEn: '1 glass', grams: 250 }],
        recipeServings: 1,
        recipeTotal: null,
        ingredients: [
          {
            id: crypto.randomUUID(),
            foodId: beer.id,
            servingId: null,
            servings: null,
            servingLabel: null,
            quantity: 250,
            unit: 'ml',
            label: beer.nameEs,
            nutrients: shandyValues,
          },
        ],
      },
      now,
    );
    const drinkItem = (foodId: string, label: string, ml: number) => ({
      ...item,
      id: crypto.randomUUID(),
      mealType: 'dinner' as const,
      foodId,
      servingId: null,
      servings: null,
      servingLabel: null,
      grams: ml,
      unit: 'ml' as const,
      label,
      recordedAt: now.toISOString(),
    });
    const milkItem = drinkItem(milk.id, milk.nameEs, 250);
    const beerItem = drinkItem(beer.id, beer.nameEs, 330);
    const shandyItem = drinkItem(shandyId, 'Clara AC6', 250);
    for (const drinkRow of [milkItem, beerItem, shandyItem]) {
      await store.upsertMealItem(id, drinkRow);
    }
    const counted = await store.listWaterFoodDrinks(id, TODAY, TODAY);
    expect(counted).toContainEqual({
      mealItemId: milkItem.id,
      localDate: TODAY,
      mealType: 'dinner',
      label: milk.nameEs,
      ml: 250,
    });
    expect(counted.map((d) => d.mealItemId)).not.toContain(beerItem.id);
    expect(counted.map((d) => d.mealItemId)).not.toContain(shandyItem.id);
    // The hot day: the later write wins, also an "off" (D10).
    expect(
      await store.setWaterHotDay(id, { localDate: TODAY, hotDay: true, recordedAt: afterWater }),
    ).toBe(true);
    expect(
      await store.setWaterHotDay(id, { localDate: TODAY, hotDay: false, recordedAt: beforeWater }),
    ).toBe(true);
    expect(await store.setWaterTarget(id, 2200, now)).toBe(true);
    expect(await store.getWaterTarget(id)).toBe(2200);
    const exportedWater = await store.exportUser(id);
    expect(exportedWater.waterEntries.map((e) => [e.id, e.deletedAt !== null])).toEqual([
      [water.id, false],
      [gone.id, true],
    ]);
    expect(exportedWater.waterDays).toEqual([
      { localDate: TODAY, hotDay: true, recordedAt: afterWater },
    ]);
    expect(exportedWater.waterTargetMl).toBe(2200);

    // Spec 026 AC16: the alias, the user's publication, the stars given and the reports made go with
    // the account; the other account's recipe stays, without the user's report or stars.
    const alias = `AC16.${crypto.randomUUID().slice(0, 6)}`;
    expect(await store.setAlias(id, alias, aliasKey(alias), now)).toBe(true);
    const publication = {
      description: null,
      steps: null,
      mealTypes: ['lunch' as const],
      declaredDiet: null,
      prepMinutes: null,
      status: 'published' as const,
      removedReason: null,
      removedAt: null,
      withdrawnAt: null,
      publishedAt: now,
    };
    expect(await store.savePublication(id, recipeId, publication, now)).toMatchObject({
      foodId: recipeId,
      status: 'published',
    });
    const otherRecipe = crypto.randomUUID();
    const [firstFood, secondFood] = catalog;
    expect(
      await store.upsertRecipe(
        otherUser,
        otherRecipe,
        {
          ...recipeWrite,
          name: 'Receta AC16',
          servings: [{ ...recipeWrite.servings[0]!, id: crypto.randomUUID() }],
          ingredients: [
            ingredient(firstFood!.id, firstFood!.nameEs),
            ingredient(secondFood!.id, secondFood!.nameEs),
          ],
        },
        now,
      ),
    ).toMatchObject({ id: otherRecipe });
    expect(await store.savePublication(otherUser, otherRecipe, publication, now)).not.toBeNull();
    const [ratedDish] = await db.select({ id: schema.dishes.id }).from(schema.dishes).limit(1);
    expect(ratedDish, 'run import:dishes').toBeDefined();
    await store.setRating(id, { foodId: otherRecipe }, 4, now);
    await store.setRating(id, { dishId: ratedDish!.id }, 5, now);
    expect(
      await store.addReport(
        id,
        otherRecipe,
        { reason: 'spam', note: 'AC16' },
        now,
        statusAfterReport,
      ),
    ).toBe('added');
    expect((await store.exportUser(id)).community).toMatchObject({
      alias,
      publications: [{ recipeId, status: 'published' }],
      reports: [{ foodId: otherRecipe, reason: 'spam' }],
    });

    // Spec 040: the night, the heart values and a workout's metrics.
    await db
      .insert(schema.healthDays)
      .values({ userId: id, localDate: TODAY, platform: 'apple_health', restingHr: 52 });
    await db
      .insert(schema.workoutMetrics)
      .values({ workoutId, userId: id, platform: 'apple_health', externalId: 'hk-1', avgHr: 140 });
    expect((await store.exportUser(id)).healthMetrics.days).toHaveLength(1);

    // Spec 043 AC15: a kept photo, whose file goes with the account.
    const photoFiles = createSupabasePhotoFiles({ supabaseUrl: base, serviceRoleKey: key });
    const photo = {
      id: crypto.randomUUID(),
      localDate: TODAY,
      mealType: 'lunch' as const,
      width: 1024,
      height: 768,
      createdAt: now.toISOString(),
    };
    await photoFiles.put(mealPhotoPath(id, photo.id), new Uint8Array([0xff, 0xd8, 0xff]));
    await store.addMealPhoto(id, { ...photo, bytes: 3 }, now);
    expect((await store.exportUser(id)).mealPhotos).toEqual([photo]);

    // Spec 002 AC16: the list of user tables comes from the database, so a new table with a user
    // column that is not covered below fails this test.
    const userTables = await db.execute<{ table_name: string; column_name: string }>(sql`
      select c.table_name, c.column_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
        and (c.column_name in ('user_id', 'owner_id', 'client_id', 'pro_id', 'author_id', 'reporter_id')
          or (c.table_name = 'profiles' and c.column_name = 'id'))
      order by c.table_name`);
    expect([...new Set(userTables.map((t) => t.table_name))]).toEqual(
      [...COVERED_USER_TABLES].sort(),
    );

    // "Borrar mi cuenta" as the API runs it: the Apple token revoked first (Apple itself is not
    // called here), then the auth user, then the invite (spec 018 AC9, AC11).
    const revoked: string[] = [];
    await deleteAccount(
      {
        store,
        authAdmin: createSupabaseAuthAdmin({ supabaseUrl: base, serviceRoleKey: key }),
        apple: {
          exchange: async () => null,
          revoke: async (token) => {
            revoked.push(token);
          },
        },
        monitor: silentMonitor,
        photoFiles,
        now: () => now,
      },
      { userId: id, email },
      'integration-test',
    );
    userId = null;
    expect(await store.listMealPhotoFiles(id)).toEqual([]);
    expect(revoked).toEqual(['test-refresh-token']);
    expect(await store.isInvited(email)).toBe(false);

    const [authUser] = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from auth.users where id = ${id}`,
    );
    expect(authUser?.n).toBe(0);
    for (const { table_name, column_name } of userTables) {
      const [left] = await db.execute<{ n: number }>(
        sql`select count(*)::int as n from ${sql.identifier(table_name)} where ${sql.identifier(column_name)} = ${id}`,
      );
      expect(left?.n, `rows left in ${table_name}`).toBe(0);
    }
    // Spec 022 AC20: the links' history has no user column; it goes with the links, and the other
    // account keeps its own professional side.
    const [eventsLeft] = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from pro_link_events where link_id in (${sql.join(
        linkIds.map((linkId) => sql`${linkId}`),
        sql`, `,
      )})`,
    );
    expect(eventsLeft?.n).toBe(0);
    expect((await store.getProfessional(otherUser))?.status).toBe('approved');
    // The plan the other account accepted stays in its data without the sender or the link (AC20,
    // D30); the one still pending went with the user.
    const sentLeft = await db
      .select({
        id: schema.proProposals.id,
        proId: schema.proProposals.proId,
        linkId: schema.proProposals.linkId,
      })
      .from(schema.proProposals)
      .where(eq(schema.proProposals.clientId, otherUser));
    expect(sentLeft).toEqual([{ id: acceptedPlan.id, proId: null, linkId: null }]);
    expect((await store.listPlan(otherUser, proposalDay, proposalDay)).workouts).toHaveLength(1);
    // Spec 020 AC19: recipe ingredients have no user column; they go with the recipe.
    const [ingredientsLeft] = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from recipe_ingredients where recipe_id = ${recipeId}`,
    );
    expect(ingredientsLeft?.n).toBe(0);
    // Spec 026 AC16: the other account's recipe stays, without the user's stars or report.
    expect((await store.getPublication(otherUser, otherRecipe))?.status).toBe('published');
    expect(await store.getRatingTotals({ foodId: otherRecipe })).toEqual({ sum: 0, count: 0 });
    const [reportsLeft] = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from recipe_reports where food_id = ${otherRecipe}`,
    );
    expect(reportsLeft?.n).toBe(0);

    const [kept] = await db
      .select({ userId: schema.aiUsage.userId })
      .from(schema.aiUsage)
      .where(eq(schema.aiUsage.id, (usageRow as { id: string }).id));
    expect(kept).toEqual({ userId: null });
    await db.delete(schema.aiUsage).where(eq(schema.aiUsage.id, (usageRow as { id: string }).id));
    // Spec 028 AC18: the job's usage row keeps its cost without the user or the job.
    const [keptJobUsage] = await db
      .select({ userId: schema.aiUsage.userId, jobId: schema.aiUsage.jobId })
      .from(schema.aiUsage)
      .where(eq(schema.aiUsage.id, (jobUsage as { id: string }).id));
    expect(keptJobUsage).toEqual({ userId: null, jobId: null });
    await db.delete(schema.aiUsage).where(eq(schema.aiUsage.id, (jobUsage as { id: string }).id));
  }, 180_000); // About 90 s on the dev pooler since spec 028.
});
