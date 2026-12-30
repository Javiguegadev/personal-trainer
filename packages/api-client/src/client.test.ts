import {
  CATALOG_FOOD_FIELDS,
  CONSENT_VERSION,
  type CustomExerciseUpsertRequest,
  type HealthImportRequest,
  type MealItemUpsertRequest,
  type PlanMealChangesRequest,
  type PlanWorkoutChangesRequest,
  type ProgramUpsertRequest,
  type CheckinUpsertRequest,
  type WeekRequest,
  type WeeklyReview,
  type WorkoutUpsertRequest,
} from '@pt/contracts';
import { NO_BESTS } from '@pt/core';
import { describe, expect, it, vi } from 'vitest';
import {
  API_TIMEOUTS,
  ApiError,
  ApiTimeoutError,
  betaRefusal,
  createApiClient,
  isApiError,
  type BetaRefusal,
} from './client';
import { mockDishList } from './mock/dishes';
import { meBody, profileInput } from './test/fixtures';

const BASE = 'http://api.test';
const EXERCISE_ID = 'e1000000-0000-4000-8000-000000000001';
const WORKOUT_ID = '70000000-0000-4000-8000-000000000001';
const customExerciseBody: CustomExerciseUpsertRequest = {
  name: 'Remo en máquina Hammer',
  tracking: 'weight_reps',
  primaryMuscle: 'back',
  recordedAt: '2026-11-18T10:00:00.000Z',
};
const activityBody: WorkoutUpsertRequest = {
  kind: 'sport',
  activity: 'football',
  name: null,
  minutes: 60,
  inputMethod: 'activity',
  localDate: '2026-11-17',
  startedAt: '2026-11-17T19:00:00.000Z',
  sessionRpe: 7,
  recordedAt: '2026-11-18T10:00:00.000Z',
  today: '2026-11-18',
  locale: 'es',
};
const FOOD_ID = 'f1000000-0000-4000-8000-000000000001';
const DISH = mockDishList('es').dishes[0]!;
const ITEM_ID = '50000000-0000-4000-8000-000000000001';
const quickAdd: MealItemUpsertRequest = {
  kind: 'quick_add',
  label: 'Bollo',
  kcal: 220,
  proteinG: null,
  carbsG: null,
  fatG: null,
  inputMethod: 'quick_add',
  localDate: '2026-11-16',
  mealType: 'breakfast',
  recordedAt: '2026-11-16T08:00:00.000Z',
  today: '2026-11-16',
  locale: 'es',
};
const checkinAnswers = {
  sleepMinutes: 390,
  stress: 'normal',
  workShift: 'night',
  shiftStartMinute: 1320,
  shiftEndMinute: 360,
  recordedAt: '2026-11-11T07:00:00.000Z',
} as const;
const checkinBody: CheckinUpsertRequest = { ...checkinAnswers, today: '2026-11-11' };
const weekBody: WeekRequest = {
  workPattern: 'fixed',
  workBlocks: [{ weekday: 1, startMinute: 480, endMinute: 960 }],
  dayStartMinute: 0,
  plannedActivities: [],
  today: '2026-11-11',
};
const PROGRAM_ID = '90000000-0000-4000-8000-000000000001';
const programBody: ProgramUpsertRequest = {
  name: 'Rutina',
  origin: 'user',
  templateKey: null,
  aiJobId: null,
  sessions: [{ id: '91000000-0000-4000-8000-00000000000a', name: 'Rutina A', exercises: [] }],
  recordedAt: '2026-11-11T10:00:00.000Z',
  locale: 'es',
};
const planMealBody: PlanMealChangesRequest = {
  locale: 'es',
  upserts: [
    {
      kind: 'quick_add',
      id: '13000000-0000-4000-8000-000000000001',
      localDate: '2026-11-13',
      mealType: 'dinner',
      label: 'Cena fuera',
      kcal: 800,
      proteinG: null,
      carbsG: null,
      fatG: null,
      recordedAt: '2026-11-11T10:00:00.000Z',
    },
  ],
  deletes: [{ id: '13000000-0000-4000-8000-000000000002', recordedAt: '2026-11-11T10:00:00.000Z' }],
};
const planWorkoutBody: PlanWorkoutChangesRequest = {
  locale: 'es',
  upserts: [
    {
      kind: 'gym',
      id: '13000000-0000-4000-8000-000000000003',
      localDate: '2026-11-13',
      startMinute: 1110,
      name: 'Rutina A',
      minutes: 60,
      programSessionId: '91000000-0000-4000-8000-00000000000a',
      repeatWorkoutId: null,
      recordedAt: '2026-11-11T10:00:00.000Z',
    },
  ],
  deletes: [],
};
const reviewBody: WeeklyReview = {
  weekStart: '2026-11-16',
  status: 'proposed',
  summary: {
    daysLogged: 7,
    foodDays: 6,
    averageKcal: 2180,
    targetKcal: 2200,
    weightAverageKg: 80.2,
    weightRateKgPerWeek: -0.05,
    weightRatePerWeek: -0.0006,
    workouts: 3,
    workoutMinutes: 170,
    checkinDays: 5,
    poorSleepDays: 0,
    highStressDays: 1,
  },
  proposal: { kcalDelta: -100, fromKcal: 2200, toKcal: 2120 },
  reasons: ['slow_loss'],
  rulesVersion: 'review-v1',
  createdAt: '2026-11-23T08:00:00.000Z',
  decidedAt: null,
};
/** A sync of one night (spec 027). */
const healthImport: HealthImportRequest = {
  platform: 'health_connect',
  sleep: [{ localDate: '2026-11-11', minutes: 402, endedAt: '2026-11-11T06:30:00.000Z' }],
  weights: [],
  workouts: [],
  deletedWorkoutIds: [],
  recordedAt: '2026-11-11T10:00:00.000Z',
  today: '2026-11-11',
};
const healthBody = {
  status: 'ok',
  service: 'api',
  version: '0.0.0',
  time: '2026-01-01T00:00:00.000Z',
};

function setup(
  respond: () => Response,
  opts: {
    token?: string;
    onUnauthorized?: () => void;
    onAccessRefused?: (code: BetaRefusal) => void;
  } = {},
) {
  const fetchImpl = vi.fn(async (_url: URL, _init?: RequestInit) => respond());
  const api = createApiClient({
    baseUrl: BASE,
    getAccessToken: async () => opts.token ?? null,
    ...(opts.onUnauthorized ? { onUnauthorized: opts.onUnauthorized } : {}),
    ...(opts.onAccessRefused ? { onAccessRefused: opts.onAccessRefused } : {}),
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  const call = (i = 0) => {
    const [url, init] = fetchImpl.mock.calls[i] ?? [];
    return { url: String(url), init: init ?? {}, headers: new Headers(init?.headers) };
  };
  return { api, fetchImpl, call };
}

const WATER_ID = 'a0000000-0000-4000-8000-000000000023';
const waterBody = {
  localDate: '2026-11-11',
  ml: 250,
  drankAt: '2026-11-11T09:00:00.000Z',
  recordedAt: '2026-11-11T09:00:00.000Z',
  today: '2026-11-11',
};

describe('createApiClient', () => {
  it('parses a valid health response and sends the bearer token', async () => {
    const { api, call } = setup(() => Response.json(healthBody), { token: 'tok' });
    await expect(api.health()).resolves.toEqual(healthBody);
    expect(call().headers.get('authorization')).toBe('Bearer tok');
  });

  it('sends no authorization header without a session', async () => {
    const { api, call } = setup(() => Response.json(healthBody));
    await api.health();
    expect(call().headers.has('authorization')).toBe(false);
  });

  it('rejects responses that do not match the contract', async () => {
    const { api } = setup(() => Response.json({ status: 'down' }));
    await expect(api.health()).rejects.toThrow();
  });

  it('maps each method to its route, verb and JSON body', async () => {
    const cases = [
      { run: (a: Api) => a.me(), method: 'GET', path: '/me', res: () => Response.json(meBody) },
      {
        run: (a: Api) => a.grantConsent({ kind: 'health_data', version: CONSENT_VERSION }),
        method: 'POST',
        path: '/me/consent',
        body: { kind: 'health_data', version: CONSENT_VERSION },
        res: () => new Response(null, { status: 204 }),
      },
      {
        run: (a: Api) => a.updateProfile(profileInput),
        method: 'PUT',
        path: '/me/profile',
        body: profileInput,
        res: () => Response.json(meBody),
      },
      {
        run: (a: Api) => a.targetsPreview(profileInput),
        method: 'POST',
        path: '/onboarding/targets-preview',
        body: profileInput,
        res: () =>
          Response.json({
            targets: null,
            breakdown: null,
            safety: {
              status: 'ok',
              requestedGoal: 'maintain',
              appliedGoal: 'maintain',
              flags: ['pregnancy'],
              maxSurplusRatio: null,
              targetsAllowed: false,
            },
          }),
      },
      {
        run: (a: Api) => a.exportData(),
        method: 'GET',
        path: '/me/export',
        res: () =>
          Response.json({
            exportedAt: '2026-11-11T10:00:00.000Z',
            userId: meBody.userId,
            email: 'a@b.c',
            profile: null,
            dietaryPrefs: null,
            targets: [],
            weights: [],
            mealItems: [],
            favouriteFoods: [],
            customFoods: [],
            recipeIngredients: [],
            workouts: [],
            customExercises: [],
            programs: [],
            checkins: [],
            plan: { mealItems: [], workouts: [], containers: [] },
            weeklyReviews: [],
            trainingAdaptations: [],
            weeklyInsights: [],
            weeklyChallenges: [],
            achievements: [],
            challengesEnabled: true,
            safetyEvents: [],
            waterEntries: [],
            waterDays: [],
            healthMetrics: { days: [], workouts: [] },
            waterTargetMl: null,
            strengthComparison: null,
            community: {
              alias: null,
              aliasChangedAt: null,
              publications: [],
              ratings: [],
              reports: [],
            },
            professionals: {
              profile: null,
              linkCodeExpiresAt: null,
              links: [],
              clients: [],
              proposals: [],
              sentProposals: [],
              targetOverride: null,
            },
            consents: [],
            pushDevices: [],
            aiJobs: [],
            memories: [],
            memoryEnabled: true,
            mealPhotos: [],
            keepMealPhotos: false,
            aiUsage: [],
          }),
      },
      {
        run: (a: Api) => a.listWeights({ from: '2026-11-01', to: '2026-11-11' }),
        method: 'GET',
        path: '/me/weights?from=2026-11-01&to=2026-11-11',
        res: () => Response.json({ entries: [] }),
      },
      {
        run: (a: Api) =>
          a.saveWeight('2026-11-11', {
            weightKg: 70,
            recordedAt: '2026-11-11T10:00:00.000Z',
            today: '2026-11-11',
          }),
        method: 'PUT',
        path: '/me/weights/2026-11-11',
        body: { weightKg: 70, recordedAt: '2026-11-11T10:00:00.000Z', today: '2026-11-11' },
        res: () =>
          Response.json({
            entry: {
              localDate: '2026-11-11',
              weightKg: 70,
              source: 'manual',
              recordedAt: '2026-11-11T10:00:00.000Z',
            },
            targetsChange: null,
          }),
      },
      {
        run: (a: Api) => a.deleteWeight('2026-11-11', { today: '2026-11-11' }),
        method: 'DELETE',
        path: '/me/weights/2026-11-11?today=2026-11-11',
        res: () => Response.json({ entry: null, targetsChange: null }),
      },
      {
        run: (a: Api) => a.importHealth(healthImport),
        method: 'POST',
        path: '/me/health/import',
        body: healthImport,
        res: () =>
          Response.json({
            sleep: { written: ['2026-11-11'], skipped: [] },
            weights: { written: [], skipped: [], held: [] },
            workouts: { written: [], skipped: [], deleted: [] },
            metrics: { days: [], workouts: [] },
            weightsIgnored: false,
            targetsChange: null,
          }),
      },
      {
        run: (a: Api) => a.getHealthMetrics({ from: '2026-11-01', to: '2026-11-11' }),
        method: 'GET',
        path: '/me/health/metrics?from=2026-11-01&to=2026-11-11',
        res: () => Response.json({ days: [], workouts: [] }),
      },
      {
        run: (a: Api) => a.deleteImportedHealth({ today: '2026-11-11' }),
        method: 'DELETE',
        path: '/me/health/imported?today=2026-11-11',
        res: () => Response.json({ sleepDays: 1, weights: 0, workouts: 0, targetsChange: null }),
      },
      {
        run: (a: Api) => a.listCheckins({ from: '2026-08-17', to: '2026-11-11' }),
        method: 'GET',
        path: '/me/checkins?from=2026-08-17&to=2026-11-11',
        res: () => Response.json({ checkins: [] }),
      },
      {
        run: (a: Api) => a.saveCheckin('2026-11-11', checkinBody),
        method: 'PUT',
        path: '/me/checkins/2026-11-11',
        body: checkinBody,
        res: () =>
          Response.json({
            checkin: { localDate: '2026-11-11', ...checkinAnswers, source: 'manual' },
          }),
      },
      {
        run: (a: Api) =>
          a.deleteCheckin('2026-11-11', {
            recordedAt: '2026-11-11T10:00:00.000+01:00',
            today: '2026-11-11',
          }),
        method: 'DELETE',
        path: '/me/checkins/2026-11-11?recordedAt=2026-11-11T10%3A00%3A00.000%2B01%3A00&today=2026-11-11',
        res: () => Response.json({ checkin: null }),
      },
      {
        run: (a: Api) => a.deleteAllCheckins(),
        method: 'DELETE',
        path: '/me/checkins',
        res: () => new Response(null, { status: 204 }),
      },
      // Spec 023: the water counter.
      {
        run: (a: Api) => a.getWaterDay({ date: '2026-11-11', today: '2026-11-11' }),
        method: 'GET',
        path: '/me/water?date=2026-11-11&today=2026-11-11',
        res: () =>
          Response.json({
            localDate: '2026-11-11',
            target: {
              source: 'computed',
              ml: 1600,
              parts: [{ kind: 'base', ml: 1600 }],
              noTargetReason: null,
              formulaVersion: 'water-v1',
            },
            targetInput: {
              sex: 'female',
              weightKg: 60,
              training: [],
              physicalWorkDay: false,
              ownTargetMl: null,
              noTargetReason: null,
            },
            hotDay: false,
            entries: [],
            foodDrinks: [],
            foodLogMl: 0,
            totalMl: 0,
            week: [],
          }),
      },
      {
        run: (a: Api) => a.saveWaterEntry(WATER_ID, waterBody),
        method: 'PUT',
        path: `/me/water/${WATER_ID}`,
        body: waterBody,
        res: () =>
          Response.json({
            entry: {
              id: WATER_ID,
              localDate: '2026-11-11',
              ml: 250,
              drankAt: waterBody.drankAt,
              recordedAt: waterBody.recordedAt,
            },
          }),
      },
      {
        run: (a: Api) =>
          a.deleteWaterEntry(WATER_ID, {
            recordedAt: '2026-11-11T10:00:00.000+01:00',
            today: '2026-11-11',
          }),
        method: 'DELETE',
        path: `/me/water/${WATER_ID}?recordedAt=2026-11-11T10%3A00%3A00.000%2B01%3A00&today=2026-11-11`,
        res: () => Response.json({ entry: null }),
      },
      {
        run: (a: Api) =>
          a.setWaterHotDay('2026-11-11', {
            hotDay: true,
            recordedAt: '2026-11-11T10:00:00.000Z',
            today: '2026-11-11',
          }),
        method: 'PUT',
        path: '/me/water/days/2026-11-11',
        body: { hotDay: true, recordedAt: '2026-11-11T10:00:00.000Z', today: '2026-11-11' },
        res: () => Response.json({ hotDay: true }),
      },
      {
        run: (a: Api) => a.setWaterTarget({ ml: 2000 }),
        method: 'PUT',
        path: '/me/water/target',
        body: { ml: 2000 },
        res: () => Response.json({ ml: 2000 }),
      },
      // Spec 024: the strength standing and the comparison setting.
      {
        run: (a: Api) => a.getStrengthStanding({ locale: 'en', today: '2026-11-11' }),
        method: 'GET',
        path: '/me/strength/standing?locale=en&today=2026-11-11',
        res: () =>
          Response.json({
            status: 'off',
            comparison: { enabled: false, group: null },
            group: null,
            overall: null,
            lifts: [],
            computedAt: '2026-11-11T10:00:00.000Z',
          }),
      },
      {
        run: (a: Api) => a.setStrengthComparison({ enabled: true, group: 'female' }),
        method: 'PUT',
        path: '/me/strength/comparison',
        body: { enabled: true, group: 'female' },
        res: () => Response.json({ enabled: true, group: 'female' }),
      },
      // Spec 014: weekly review, decision and calibration reset.
      {
        run: (a: Api) => a.getReview({ today: '2026-11-25' }),
        method: 'GET',
        path: '/me/review?today=2026-11-25',
        res: () =>
          Response.json({
            review: reviewBody,
            history: [],
            firstReviewOn: null,
            streak: { weeks: 3, currentWeekDays: 2, hidden: false },
          }),
      },
      {
        run: (a: Api) => a.decideReview('2026-11-16', { decision: 'accept', today: '2026-11-25' }),
        method: 'POST',
        path: '/me/review/2026-11-16/decision',
        body: { decision: 'accept', today: '2026-11-25' },
        res: () =>
          Response.json({
            review: { ...reviewBody, status: 'accepted', decidedAt: '2026-11-25T08:00:00.000Z' },
            targets: null,
          }),
      },
      {
        run: (a: Api) => a.listMemories({ today: '2026-12-22', timeZone: 'Europe/Madrid' }),
        method: 'GET',
        path: '/me/memories?today=2026-12-22&timeZone=Europe%2FMadrid',
        res: () => Response.json({ enabled: true, proposals: [], patterns: [], active: [] }),
      },
      {
        run: (a: Api) =>
          a.proposeMemories({ text: 'No me gusta la prensa', source: 'assistant', locale: 'es' }),
        method: 'POST',
        path: '/me/memories/propose',
        body: { text: 'No me gusta la prensa', source: 'assistant', locale: 'es' },
        res: () => Response.json({ proposals: [], pointers: [{ target: 'dislikes' }] }),
      },
      {
        run: (a: Api) =>
          a.decideMemory('a2300000-0000-4000-8000-000000000001', { decision: 'dismiss' }),
        method: 'POST',
        path: '/me/memories/a2300000-0000-4000-8000-000000000001/decision',
        body: { decision: 'dismiss' },
        res: () => Response.json({ memory: null }),
      },
      {
        run: (a: Api) =>
          a.updateMemory('a2300000-0000-4000-8000-000000000001', { text: 'Prefieres sentadilla' }),
        method: 'PATCH',
        path: '/me/memories/a2300000-0000-4000-8000-000000000001',
        body: { text: 'Prefieres sentadilla' },
        res: () => Response.json({ memory: null }),
      },
      {
        run: (a: Api) => a.setMemorySettings({ enabled: false }),
        method: 'PUT',
        path: '/me/memories/settings',
        body: { enabled: false },
        res: () => Response.json({ enabled: false }),
      },
      {
        run: (a: Api) => a.resetCalibration({ today: '2026-11-25' }),
        method: 'DELETE',
        path: '/me/energy-calibration?today=2026-11-25',
        res: () => Response.json({ targets: null }),
      },
      {
        run: (a: Api) => a.saveWeek(weekBody),
        method: 'PUT',
        path: '/me/week',
        body: weekBody,
        res: () => Response.json(meBody),
      },
      {
        run: (a: Api) => a.saveTrainingProfile({ experience: 'beginner', equipment: 'full_gym' }),
        method: 'PUT',
        path: '/me/training-profile',
        body: { experience: 'beginner', equipment: 'full_gym' },
        res: () => Response.json(meBody),
      },
      {
        run: (a: Api) => a.program(),
        method: 'GET',
        path: '/me/program',
        res: () => Response.json({ program: null }),
      },
      {
        run: (a: Api) => a.saveProgram(PROGRAM_ID, programBody),
        method: 'PUT',
        path: `/me/program/${PROGRAM_ID}`,
        body: programBody,
        res: () => Response.json({ program: null }),
      },
      {
        run: (a: Api) => a.deleteProgram(PROGRAM_ID, { recordedAt: '2026-11-11T10:00:00.000Z' }),
        method: 'DELETE',
        path: `/me/program/${PROGRAM_ID}?recordedAt=2026-11-11T10%3A00%3A00.000Z`,
        res: () => Response.json({ program: null }),
      },
      {
        run: (a: Api) => a.searchFoods('pan con tomate', 'es'),
        method: 'GET',
        path: '/foods/search?q=pan%20con%20tomate&locale=es',
        res: () => Response.json({ foods: [] }),
      },
      {
        run: (a: Api) => a.listDishes('en'),
        method: 'GET',
        path: '/dishes?locale=en',
        res: () => Response.json({ version: 'v1', dishes: [DISH] }),
      },
      {
        run: (a: Api) => a.getDish(DISH.id, 'es'),
        method: 'GET',
        path: `/dishes/${DISH.id}?locale=es`,
        res: () => Response.json({ dish: DISH }),
      },
      {
        run: (a: Api) => a.getFood(FOOD_ID, 'en'),
        method: 'GET',
        path: `/foods/${FOOD_ID}?locale=en`,
        res: () =>
          Response.json({
            id: FOOD_ID,
            key: 'd-huevo',
            name: 'Egg',
            per100g: { kcal: 140, proteinG: 12.6, carbsG: 0.3, fatG: 9.8, fiberG: 0 },
            servings: [],
            source: 'ciqual-2025',
            ...CATALOG_FOOD_FIELDS,
          }),
      },
      {
        run: (a: Api) => a.foodSources('es'),
        method: 'GET',
        path: '/foods/sources?locale=es',
        res: () => Response.json({ sources: [] }),
      },
      {
        run: (a: Api) => a.listFoodLog({ from: '2026-11-09', to: '2026-11-16' }),
        method: 'GET',
        path: '/me/food-log?from=2026-11-09&to=2026-11-16',
        res: () => Response.json({ items: [] }),
      },
      {
        run: (a: Api) => a.saveMealItem(ITEM_ID, quickAdd),
        method: 'PUT',
        path: `/me/food-log/items/${ITEM_ID}`,
        body: quickAdd,
        res: () => Response.json({ item: null }),
      },
      {
        run: (a: Api) => a.deleteMealItem(ITEM_ID, { recordedAt: '2026-11-16T08:00:00.000+01:00' }),
        method: 'DELETE',
        path: `/me/food-log/items/${ITEM_ID}?recordedAt=2026-11-16T08%3A00%3A00.000%2B01%3A00`,
        res: () => Response.json({ item: null }),
      },
      {
        run: (a: Api) => a.recentFoods('es'),
        method: 'GET',
        path: '/me/foods/recent?locale=es',
        res: () => Response.json({ recents: [] }),
      },
      {
        run: (a: Api) => a.favouriteFoods('es'),
        method: 'GET',
        path: '/me/foods/favourites?locale=es',
        res: () => Response.json({ foods: [] }),
      },
      {
        run: (a: Api) => a.setFavouriteFood(FOOD_ID, true),
        method: 'PUT',
        path: `/me/foods/favourites/${FOOD_ID}`,
        res: () => new Response(null, { status: 204 }),
      },
      {
        run: (a: Api) => a.setFavouriteFood(FOOD_ID, false),
        method: 'DELETE',
        path: `/me/foods/favourites/${FOOD_ID}`,
        res: () => new Response(null, { status: 204 }),
      },
      {
        run: (a: Api) => a.deleteAccount(),
        method: 'DELETE',
        path: '/me',
        res: () => new Response(null, { status: 204 }),
      },
      // Spec 009: exercise catalog, custom exercises, workouts and stats.
      {
        run: (a: Api) => a.exerciseCatalog(),
        method: 'GET',
        path: '/exercises',
        res: () => Response.json({ version: 'v1', exercises: [] }),
      },
      {
        run: (a: Api) => a.saveCustomExercise(EXERCISE_ID, customExerciseBody),
        method: 'PUT',
        path: `/me/exercises/${EXERCISE_ID}`,
        body: customExerciseBody,
        res: () => Response.json({ exercise: null }),
      },
      {
        run: (a: Api) =>
          a.deleteCustomExercise(EXERCISE_ID, { recordedAt: '2026-11-18T10:00:00.000+01:00' }),
        method: 'DELETE',
        path: `/me/exercises/${EXERCISE_ID}?recordedAt=2026-11-18T10%3A00%3A00.000%2B01%3A00`,
        res: () => Response.json({ exercise: null }),
      },
      {
        run: (a: Api) => a.listWorkouts({ from: '2026-09-20', to: '2026-11-18' }),
        method: 'GET',
        path: '/me/workouts?from=2026-09-20&to=2026-11-18',
        res: () => Response.json({ workouts: [] }),
      },
      {
        run: (a: Api) => a.saveWorkout(WORKOUT_ID, activityBody),
        method: 'PUT',
        path: `/me/workouts/${WORKOUT_ID}`,
        body: activityBody,
        res: () => Response.json({ workout: null }),
      },
      {
        run: (a: Api) => a.deleteWorkout(WORKOUT_ID, { recordedAt: '2026-11-18T10:00:00.000Z' }),
        method: 'DELETE',
        path: `/me/workouts/${WORKOUT_ID}?recordedAt=2026-11-18T10%3A00%3A00.000Z`,
        res: () => Response.json({ workout: null }),
      },
      {
        run: (a: Api) => a.exerciseStats(),
        method: 'GET',
        path: '/me/exercises/stats',
        res: () => Response.json({ stats: [] }),
      },
      {
        run: (a: Api) => a.exerciseHistory(EXERCISE_ID, 20),
        method: 'GET',
        path: `/me/exercises/${EXERCISE_ID}/history?limit=20`,
        res: () => Response.json({ exerciseId: EXERCISE_ID, sessions: [], bests: NO_BESTS }),
      },
      {
        run: (a: Api) => a.exerciseHistory(EXERCISE_ID),
        method: 'GET',
        path: `/me/exercises/${EXERCISE_ID}/history`,
        res: () => Response.json({ exerciseId: EXERCISE_ID, sessions: [], bests: NO_BESTS }),
      },
      {
        run: (a: Api) => a.getPlan({ from: '2026-10-15', to: '2026-12-06' }),
        method: 'GET',
        path: '/me/plan?from=2026-10-15&to=2026-12-06',
        res: () => Response.json({ mealItems: [], workouts: [] }),
      },
      {
        run: (a: Api) => a.savePlanMealChanges(planMealBody),
        method: 'POST',
        path: '/me/plan/meal-items',
        body: planMealBody,
        res: () => Response.json({ mealItems: [] }),
      },
      {
        run: (a: Api) => a.savePlanWorkoutChanges(planWorkoutBody),
        method: 'POST',
        path: '/me/plan/workouts',
        body: planWorkoutBody,
        res: () => Response.json({ workouts: [] }),
      },
    ];

    for (const c of cases) {
      const { api, call } = setup(c.res);
      await expect(c.run(api)).resolves.not.toThrow();
      const { url, init, headers } = call();
      expect(url, c.path).toBe(`${BASE}${c.path}`);
      expect(init.method ?? 'GET', c.path).toBe(c.method);
      if ('body' in c) {
        expect(JSON.parse(String(init.body)), c.path).toEqual(c.body);
        expect(headers.get('content-type')).toBe('application/json');
      } else {
        expect(init.body, c.path).toBeUndefined();
      }
    }
  });
});

type Api = ReturnType<typeof createApiClient>;

describe('ApiError', () => {
  it('carries the code and field errors of the API error body (AC22)', async () => {
    const { api } = setup(() =>
      Response.json(
        { code: 'validation_error', message: 'Invalid request', fields: { heightCm: 'too_big' } },
        { status: 400 },
      ),
    );
    const error = await api.updateProfile(profileInput).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'validation_error',
      fields: { heightCm: 'too_big' },
    });
  });

  it.each([
    [403, 'consent_required'],
    [422, 'age_blocked'],
    [429, 'rate_limited'],
    [503, 'ai_unavailable'],
  ] as const)('exposes %i %s so the UI can react (AC7, AC12, AC17)', async (status, code) => {
    const { api } = setup(() => Response.json({ code, message: 'x' }, { status }));
    const error = await api.me().catch((e: unknown) => e);
    expect(isApiError(error, code)).toBe(true);
    expect(isApiError(error, 'not_found')).toBe(false);
  });

  it('falls back to a status-based code when the body is not an API error', async () => {
    const { api } = setup(() => new Response('<html>Bad gateway</html>', { status: 502 }));
    await expect(api.me()).rejects.toMatchObject({
      status: 502,
      code: 'internal_error',
      fields: {},
    });

    const { api: api429 } = setup(() => new Response('slow down', { status: 429 }));
    await expect(api429.me()).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('calls onUnauthorized on 401 only (AC4, AC5)', async () => {
    const onUnauthorized = vi.fn();
    const { api } = setup(
      () => Response.json({ code: 'unauthorized', message: 'x' }, { status: 401 }),
      { onUnauthorized },
    );
    await expect(api.me()).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(onUnauthorized).toHaveBeenCalledOnce();

    const other = vi.fn();
    const { api: api403 } = setup(
      () => Response.json({ code: 'consent_required', message: 'x' }, { status: 403 }),
      { onUnauthorized: other },
    );
    await expect(api403.me()).rejects.toBeInstanceOf(ApiError);
    expect(other).not.toHaveBeenCalled();
  });
});

describe('the closed beta (spec 018)', () => {
  it.each(['not_invited', 'invite_removed'] as const)(
    'calls onAccessRefused on 403 %s from any route, and still throws it (AC7, AC8)',
    async (code) => {
      const onAccessRefused = vi.fn();
      const { api } = setup(() => Response.json({ code, message: 'x' }, { status: 403 }), {
        onAccessRefused,
      });
      const error = await api
        .listWeights({ from: '2026-11-01', to: '2026-11-30' })
        .catch((e: unknown) => e);
      expect(isApiError(error, code)).toBe(true);
      expect(betaRefusal(error)).toBe(code);
      expect(onAccessRefused).toHaveBeenCalledExactlyOnceWith(code);
    },
  );

  it('does not call it for another 403 or a 401', async () => {
    const onAccessRefused = vi.fn();
    for (const [status, code] of [
      [403, 'consent_required'],
      [401, 'unauthorized'],
    ] as const) {
      const { api } = setup(() => Response.json({ code, message: 'x' }, { status }), {
        onAccessRefused,
      });
      const error = await api.me().catch((e: unknown) => e);
      expect(betaRefusal(error)).toBeNull();
    }
    expect(betaRefusal(new Error('x'))).toBeNull();
    expect(onAccessRefused).not.toHaveBeenCalled();
  });

  it('sends the Apple authorization code (AC11)', async () => {
    const { api, call } = setup(() => new Response(null, { status: 204 }), { token: 'tok' });
    await expect(api.appleAuthorization({ authorizationCode: 'c0de' })).resolves.toBeUndefined();
    expect(call().url).toBe(`${BASE}/me/apple/authorization`);
    expect(call().init.method).toBe('POST');
    expect(JSON.parse(String(call().init.body))).toEqual({ authorizationCode: 'c0de' });
  });

  it('throws 502 apple_unavailable when Apple refused the code', async () => {
    const { api } = setup(() =>
      Response.json({ code: 'apple_unavailable', message: 'x' }, { status: 502 }),
    );
    const error = await api.appleAuthorization({ authorizationCode: 'c0de' }).catch((e) => e);
    expect(isApiError(error, 'apple_unavailable')).toBe(true);
  });
});

describe('request time-out', () => {
  /** A server that never answers, but stops when the request is aborted (as fetch does). */
  const hanging = vi.fn(
    (_url: URL | RequestInfo, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      }),
  );

  it('gives up after the time-out with a network-like error, so the app shows retry (no endless spinner)', async () => {
    vi.useFakeTimers();
    try {
      const api = createApiClient({ baseUrl: BASE, fetchImpl: hanging, timeoutMs: 1000 });
      const pending = api.me();
      const check = expect(pending).rejects.toBeInstanceOf(ApiTimeoutError);
      await vi.advanceTimersByTimeAsync(1000);
      await check;
      await expect(pending).rejects.toBeInstanceOf(TypeError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives the AI drafts the longer time-out', async () => {
    vi.useFakeTimers();
    try {
      const api = createApiClient({ baseUrl: BASE, fetchImpl: hanging });
      let settled = false;
      const pending = api
        .draftWorkoutFromText({
          text: 'press banca 4x8',
          today: '2026-11-25',
          localDate: '2026-11-25',
          locale: 'es',
        })
        .catch((e: unknown) => {
          settled = true;
          return e;
        });
      await vi.advanceTimersByTimeAsync(API_TIMEOUTS.defaultMs);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(API_TIMEOUTS.aiMs - API_TIMEOUTS.defaultMs);
      expect(await pending).toBeInstanceOf(ApiTimeoutError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers in time are not affected', async () => {
    const api = createApiClient({
      baseUrl: BASE,
      fetchImpl: async () => new Response(JSON.stringify(meBody), { status: 200 }),
      timeoutMs: 1000,
    });
    await expect(api.me()).resolves.toMatchObject({
      onboardingCompleted: meBody.onboardingCompleted,
    });
  });
});
