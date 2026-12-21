/**
 * The user of the voice command eval (spec 021): one fixed account with a routine, a typical week,
 * food and training logged in the last days and a plan for the next ones, so commands that change
 * what exists have one right answer. The cases (`cases.jsonl`) name these items by the keys of
 * `ITEMS`; the README lists them in words for whoever writes cases.
 *
 * Today is Wednesday 2026-11-11 (the fakes' `TODAY`), at the time each case gives.
 */
import type {
  Exercise,
  MealItem,
  MealType,
  PlannedActivity,
  PlannedMealItem,
  PlannedWorkout,
  Program,
  Workout,
} from '@pt/contracts';
import { CONSENT_VERSION } from '@pt/contracts';
import { addDays, itemNutrition } from '@pt/core';
import type { CatalogFood } from '../../src/deps';
import { TODAY, USER_ID, profileInput, type createTestApp } from '../../src/test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export const EVAL_USER = USER_ID;
export const EVAL_TODAY = TODAY;
const AT = `${TODAY}T07:00:00.000Z`;

/** Fixed ids, so a case can say which item a change is about. */
export const ITEMS = {
  // Food logged (`m` refs).
  coffeeBreakfast: '7c000000-0000-4000-8000-000000000001',
  toastBreakfast: '7c000000-0000-4000-8000-000000000002',
  espressoMidMorning: '7c000000-0000-4000-8000-000000000003',
  bananaMidMorning: '7c000000-0000-4000-8000-000000000004',
  salmonDinnerYesterday: '7c000000-0000-4000-8000-000000000005',
  potatoDinnerYesterday: '7c000000-0000-4000-8000-000000000006',
  yogurtDinnerYesterday: '7c000000-0000-4000-8000-000000000007',
  lentilsLunchYesterday: '7c000000-0000-4000-8000-000000000008',
  coffeeBreakfastMonday: '7c000000-0000-4000-8000-000000000009',
  // Workouts and activities logged (`w` refs).
  torsoMonday: '7d000000-0000-4000-8000-000000000001',
  runYesterday: '7d000000-0000-4000-8000-000000000002',
  footballSunday: '7d000000-0000-4000-8000-000000000003',
  // Planned food (`p` refs).
  chickenDinnerTomorrow: '7e000000-0000-4000-8000-000000000001',
  riceDinnerTomorrow: '7e000000-0000-4000-8000-000000000002',
  paellaLunchFriday: '7e000000-0000-4000-8000-000000000003',
  // Planned sessions and activities (`q` refs).
  legsFriday: '7f000000-0000-4000-8000-000000000001',
  matchSunday: '7f000000-0000-4000-8000-000000000002',
  footballTomorrow: '7f000000-0000-4000-8000-000000000003',
} as const;
export type ItemKey = keyof typeof ITEMS;

/** What each item is, so `--check` catches a case that edits a planned meal as a logged one. */
export type ItemGroup = 'logged_food' | 'workout' | 'activity' | 'planned_food' | 'planned_session';
export const ITEM_GROUP: Record<ItemKey, ItemGroup> = {
  coffeeBreakfast: 'logged_food',
  toastBreakfast: 'logged_food',
  espressoMidMorning: 'logged_food',
  bananaMidMorning: 'logged_food',
  salmonDinnerYesterday: 'logged_food',
  potatoDinnerYesterday: 'logged_food',
  yogurtDinnerYesterday: 'logged_food',
  lentilsLunchYesterday: 'logged_food',
  coffeeBreakfastMonday: 'logged_food',
  torsoMonday: 'workout',
  runYesterday: 'activity',
  footballSunday: 'activity',
  chickenDinnerTomorrow: 'planned_food',
  riceDinnerTomorrow: 'planned_food',
  paellaLunchFriday: 'planned_food',
  legsFriday: 'planned_session',
  matchSunday: 'planned_session',
  footballTomorrow: 'planned_session',
};

/** The routine: session ids, so a case can say which one a workout or a plan is. */
export const SESSIONS = {
  torso: '7a000000-0000-4000-8000-000000000001',
  legs: '7a000000-0000-4000-8000-000000000002',
} as const;
const PROGRAM_ID = '7a000000-0000-4000-8000-0000000000f1';

const day = (offset: number) => addDays(TODAY, offset);

function food(catalog: ReadonlyMap<string, CatalogFood>, key: string): CatalogFood {
  const found = catalog.get(key);
  if (!found) throw new Error(`The fixture needs the catalog food ${key}`);
  return found;
}

function exercise(exercises: ReadonlyMap<string, Exercise>, key: string): Exercise {
  const found = exercises.get(key);
  if (!found) throw new Error(`The fixture needs the catalog exercise ${key}`);
  return found;
}

/** A food item of `servings` times the food's serving number `serving` (1-based). */
function mealItem(
  catalog: ReadonlyMap<string, CatalogFood>,
  id: string,
  localDate: string,
  mealType: MealType,
  key: string,
  serving: number,
  servings = 1,
): PlannedMealItem {
  const f = food(catalog, key);
  const s = f.servings[serving - 1];
  if (!s) throw new Error(`${key} has no serving ${serving}`);
  const grams = s.grams * servings;
  return {
    id,
    localDate,
    mealType,
    foodId: f.id,
    servingId: s.id,
    servings,
    servingLabel: s.labelEs,
    grams,
    unit: f.unit,
    label: f.nameEs,
    nutrients: itemNutrition(f.per100g, grams),
    recordedAt: AT,
  };
}

const logged = (item: PlannedMealItem): MealItem => ({
  ...item,
  inputMethod: 'search',
  plannedItemId: null,
});

const set = (
  setNumber: number,
  reps: number | null,
  weightKg: number | null,
  durationS = null,
) => ({
  setNumber,
  reps,
  weightKg,
  durationS,
  distanceM: null,
  restS: 90,
});

/** Gym Monday, Wednesday and Friday at 18:30; football Thursday at 20:00 and the match Sunday at 11:00. */
export const WEEK_ACTIVITIES: PlannedActivity[] = [
  {
    kind: 'strength',
    label: 'Gimnasio',
    sessionsPerWeek: 3,
    minutesPerSession: 60,
    intensity: 'moderate',
    days: [1, 3, 5].map((weekday) => ({ weekday, startMinute: 1110, isMatch: false })),
  },
  {
    kind: 'sport',
    label: 'Fútbol',
    sessionsPerWeek: 2,
    minutesPerSession: 90,
    intensity: 'hard',
    days: [
      { weekday: 4, startMinute: 1200, isMatch: false },
      { weekday: 7, startMinute: 660, isMatch: true },
    ],
  },
];

/**
 * Seeds the eval user on a test app whose store holds the real catalogs: the profile and the week go
 * through the API (with its rules), the rest straight into the store.
 */
export async function seedVoiceUser(t: TestApp): Promise<void> {
  const consent = await t.call('POST', '/me/consent', {
    kind: 'health_data',
    version: CONSENT_VERSION,
  });
  if (consent.status !== 204 && consent.status !== 200) throw new Error('consent failed');
  const profile = await t.call('PUT', '/me/profile', profileInput());
  if (profile.status !== 200) throw new Error(`profile failed: ${await profile.text()}`);
  const week = await t.call('PUT', '/me/week', {
    workPattern: 'fixed',
    workBlocks: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 480, endMinute: 960 })),
    dayStartMinute: 0,
    plannedActivities: WEEK_ACTIVITIES,
    today: TODAY,
  });
  if (week.status !== 200) throw new Error(`week failed: ${await week.text()}`);

  const catalog = new Map(t.store.catalog.map((f) => [f.key, f]));
  const exercises = new Map(t.store.exerciseCatalog.map((e) => [e.key ?? e.id, e]));
  const target = (
    key: string,
    sets: number,
    repsMin: number | null,
    repsMax: number | null,
    durationS: number | null = null,
  ) => {
    const e = exercise(exercises, key);
    return {
      exerciseId: e.id,
      label: e.nameEs,
      tracking: e.tracking,
      sets,
      repsMin,
      repsMax,
      durationS,
      restS: 90,
    };
  };
  const program: Program = {
    id: PROGRAM_ID,
    name: 'Mi rutina',
    origin: 'user',
    templateKey: null,
    aiJobId: null,
    sessions: [
      {
        id: SESSIONS.torso,
        name: 'Torso',
        exercises: [
          target('press-banca', 4, 8, 10),
          target('remo-barra', 4, 8, 10),
          target('press-militar', 3, 10, 10),
          target('dominadas', 3, 6, 8),
        ],
      },
      {
        id: SESSIONS.legs,
        name: 'Pierna',
        exercises: [
          target('sentadilla', 4, 6, 8),
          target('peso-muerto-rumano', 3, 8, 10),
          target('prensa', 3, 10, 12),
          target('plancha', 3, null, null, 45),
        ],
      },
    ],
    recordedAt: AT,
  };
  if ((await t.store.upsertProgram(EVAL_USER, program)) === null) throw new Error('program failed');

  const m = (id: string, offset: number, meal: MealType, key: string, serving: number, n = 1) =>
    logged(mealItem(catalog, id, day(offset), meal, key, serving, n));
  for (const item of [
    m(ITEMS.coffeeBreakfast, 0, 'breakfast', 'e-cafe-con-leche', 1),
    m(ITEMS.toastBreakfast, 0, 'breakfast', 'c-pan-blanco-tostado', 2),
    m(ITEMS.espressoMidMorning, 0, 'mid_morning', 'e-cafe-solo', 1),
    m(ITEMS.bananaMidMorning, 0, 'mid_morning', 'b-platano', 1),
    m(ITEMS.salmonDinnerYesterday, -1, 'dinner', 'd-salmon-plancha', 2),
    m(ITEMS.potatoDinnerYesterday, -1, 'dinner', 'b-patata-cocida', 2),
    m(ITEMS.yogurtDinnerYesterday, -1, 'dinner', 'c-yogur-natural', 1),
    m(ITEMS.lentilsLunchYesterday, -1, 'lunch', 'a-lentejas-estofadas', 1),
    m(ITEMS.coffeeBreakfastMonday, -2, 'breakfast', 'e-cafe-con-leche', 1),
  ]) {
    await t.store.upsertMealItem(EVAL_USER, item);
  }

  const bench = exercise(exercises, 'press-banca');
  const row = exercise(exercises, 'remo-barra');
  const workouts: Workout[] = [
    {
      id: ITEMS.torsoMonday,
      localDate: day(-2),
      kind: 'gym',
      activity: null,
      name: 'Torso',
      startedAt: `${day(-2)}T17:30:00.000Z`,
      minutes: 55,
      sessionRpe: 7,
      inputMethod: 'program',
      programSessionId: SESSIONS.torso,
      plannedWorkoutId: null,
      importPlatform: null,
      originName: null,
      exercises: [
        {
          exerciseId: bench.id,
          label: bench.nameEs,
          tracking: bench.tracking,
          sets: [1, 2, 3, 4].map((n) => set(n, 8, 60)),
        },
        {
          exerciseId: row.id,
          label: row.nameEs,
          tracking: row.tracking,
          sets: [1, 2, 3, 4].map((n) => set(n, 10, 50)),
        },
      ],
      recordedAt: AT,
    },
    {
      id: ITEMS.runYesterday,
      localDate: day(-1),
      kind: 'cardio',
      activity: 'running',
      name: null,
      startedAt: `${day(-1)}T07:00:00.000Z`,
      minutes: 40,
      sessionRpe: 6,
      inputMethod: 'activity',
      programSessionId: null,
      plannedWorkoutId: null,
      importPlatform: null,
      originName: null,
      exercises: [],
      recordedAt: AT,
    },
    {
      id: ITEMS.footballSunday,
      localDate: day(-3),
      kind: 'sport',
      activity: 'football',
      name: 'Fútbol',
      startedAt: `${day(-3)}T10:00:00.000Z`,
      minutes: 90,
      sessionRpe: 8,
      inputMethod: 'activity',
      programSessionId: null,
      plannedWorkoutId: null,
      importPlatform: null,
      originName: null,
      exercises: [],
      recordedAt: AT,
    },
  ];
  for (const workout of workouts) await t.store.upsertWorkout(EVAL_USER, workout);

  const planned = [
    mealItem(catalog, ITEMS.chickenDinnerTomorrow, day(1), 'dinner', 'd-pechuga-pollo-plancha', 2),
    mealItem(catalog, ITEMS.riceDinnerTomorrow, day(1), 'dinner', 'c-arroz-blanco-cocido', 1),
    mealItem(catalog, ITEMS.paellaLunchFriday, day(2), 'lunch', 'a-paella', 1),
  ];
  if ((await t.store.writePlannedMealItems(EVAL_USER, planned, [])) === 'id_taken') {
    throw new Error('plan failed');
  }
  const session = (over: Partial<PlannedWorkout> & Pick<PlannedWorkout, 'id' | 'localDate'>) => ({
    startMinute: null,
    kind: 'gym' as const,
    activity: null,
    name: null,
    minutes: null,
    isMatch: false,
    programSessionId: null,
    repeatWorkoutId: null,
    recordedAt: AT,
    ...over,
  });
  const sessions: PlannedWorkout[] = [
    session({
      id: ITEMS.legsFriday,
      localDate: day(2),
      startMinute: 1110,
      name: 'Pierna',
      minutes: 60,
      programSessionId: SESSIONS.legs,
    }),
    session({
      id: ITEMS.matchSunday,
      localDate: day(4),
      startMinute: 660,
      kind: 'sport',
      activity: 'football',
      name: 'Fútbol',
      minutes: 90,
      isMatch: true,
    }),
    session({
      id: ITEMS.footballTomorrow,
      localDate: day(1),
      startMinute: 1200,
      kind: 'sport',
      activity: 'football',
      name: 'Fútbol',
      minutes: 90,
    }),
  ];
  if ((await t.store.writePlannedWorkouts(EVAL_USER, sessions, [])) === 'id_taken') {
    throw new Error('plan failed');
  }
}
