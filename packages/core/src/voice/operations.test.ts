import {
  CATALOG_FOOD_FIELDS,
  type Exercise,
  type ExerciseTracking,
  type Food,
  type VoiceOperation,
  type VoiceReadingFood,
  type VoiceReadingOperation,
  type VoiceReadingRoutineAction,
  type VoiceReadingWeekAction,
  type VoiceWeek,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { itemNutrition } from '../food/nutrition';
import { recipeNutrition } from '../food/recipe';
import { programToDraft } from '../training/program';
import {
  FOOTBALL,
  GYM_MWF,
  OFFICE,
  PROGRAM,
  RICE,
  SERVING,
  SESSION_A,
  SESSION_B,
  TODAY,
  idSequence,
  loggedItem,
  plannedActivity,
  plannedItem,
  plannedSession,
  uuid,
  workout,
} from '../plan/test-fixtures';
import {
  validateVoiceOperations,
  voiceRecipeNutrition,
  type VoiceOperationsInput,
  type VoiceRefs,
} from './operations';

// TODAY is Wednesday 25 November 2026; the plan horizon ends on Sunday 20 December.

const MILK: Food = {
  id: uuid(610),
  key: 'd-leche',
  name: 'Leche entera',
  per100g: { kcal: 64, proteinG: 3.2, carbsG: 4.7, fatG: 3.6, fiberG: 0 },
  servings: [{ id: uuid(711), label: '1 vaso', grams: 250 }],
  source: 'bedca',
  ...CATALOG_FOOD_FIELDS,
  unit: 'ml',
  density: 1.03,
};
const BANANA: Food = {
  id: uuid(620),
  key: 'd-platano',
  name: 'Plátano',
  per100g: { kcal: 94, proteinG: 1.2, carbsG: 20, fatG: 0.3, fiberG: 2.6 },
  servings: [{ id: uuid(721), label: '1 unidad', grams: 120 }],
  source: 'bedca',
  ...CATALOG_FOOD_FIELDS,
};
const OIL: Food = {
  id: uuid(630),
  key: 'f-aceite-oliva',
  name: 'Aceite de oliva',
  per100g: { kcal: 899, proteinG: 0, carbsG: 0, fatG: 99.9, fiberG: 0 },
  servings: [],
  source: 'bedca',
  ...CATALOG_FOOD_FIELDS,
};
const STEW: Food = {
  id: uuid(640),
  key: 'recipe-cocido',
  name: 'Cocido',
  per100g: { kcal: 120, proteinG: 8, carbsG: 10, fatG: 5, fiberG: 2 },
  servings: [],
  source: 'user',
  ...CATALOG_FOOD_FIELDS,
  origin: 'recipe',
  recipe: { servings: 4, totalQuantity: null, ingredients: 6 },
};

function exercise(n: number, nameEs: string, tracking: ExerciseTracking): Exercise {
  return {
    id: uuid(n),
    key: null,
    origin: 'catalog',
    nameEs,
    nameEn: `${nameEs} (en)`,
    synonymsEs: [],
    synonymsEn: [],
    tracking,
    category: 'strength',
    primaryMuscles: [],
    secondaryMuscles: [],
    equipment: [],
    loadAreas: [],
    popularity: 0,
    source: null,
  };
}
const BENCH = exercise(501, 'Press de banca', 'weight_reps');
const PLANK = exercise(502, 'Plancha', 'duration');
const MILITARY = exercise(503, 'Press militar', 'weight_reps');

const DINNER_ITEM = loggedItem();
const LUNCH_ITEM = loggedItem({ id: uuid(101), mealType: 'lunch' });
const OLD_ITEM = loggedItem({ id: uuid(102), localDate: '2026-11-17' });
const QUICK_ADD = loggedItem({ id: uuid(103), foodId: null, label: 'Tapas' });
const PLANNED_DINNER = plannedItem();
const PLANNED_GYM = plannedSession();
const PLANNED_MATCH = plannedActivity({ localDate: '2026-11-29' });
const GYM_WORKOUT = workout({
  exercises: [
    {
      exerciseId: BENCH.id,
      label: BENCH.nameEs,
      tracking: BENCH.tracking,
      sets: [{ setNumber: 1, reps: 8, weightKg: 60, durationS: null, distanceM: null, restS: 90 }],
    },
  ],
});
const RUN = workout({
  id: uuid(401),
  kind: 'cardio',
  activity: 'running',
  name: null,
  minutes: 40,
  inputMethod: 'manual',
  programSessionId: null,
});

function refs(over: Partial<VoiceRefs> = {}): VoiceRefs {
  return {
    foods: new Map([
      ['f1', RICE],
      ['f2', MILK],
      ['f3', BANANA],
      ['f4', OIL],
      ['f5', STEW],
    ]),
    exercises: new Map([
      ['e1', BENCH],
      ['e2', PLANK],
      ['e3', MILITARY],
    ]),
    mealItems: new Map([
      ['m1', DINNER_ITEM],
      ['m2', LUNCH_ITEM],
      ['m3', OLD_ITEM],
      ['m4', QUICK_ADD],
    ]),
    workouts: new Map([
      ['w1', GYM_WORKOUT],
      ['w2', RUN],
    ]),
    plannedMeals: new Map([['p1', PLANNED_DINNER]]),
    plannedWorkouts: new Map([
      ['q1', PLANNED_GYM],
      ['q2', PLANNED_MATCH],
    ]),
    itemFoods: new Map([[RICE.id, RICE]]),
    ...over,
  };
}

const PROGRAM_DRAFT = programToDraft(PROGRAM);
const WEEK: VoiceWeek = {
  workPattern: 'fixed',
  workBlocks: OFFICE,
  dayStartMinute: 0,
  plannedActivities: [GYM_MWF, FOOTBALL],
};

function run(operations: VoiceReadingOperation[], over: Partial<VoiceOperationsInput> = {}) {
  return validateVoiceOperations({
    reading: {
      kind: 'operations',
      screen: null,
      unclearReason: null,
      painMentioned: false,
      signals: [],
      operations,
    },
    text: 'el texto',
    today: TODAY,
    localTime: '21:30',
    locale: 'es',
    refs: refs(),
    program: PROGRAM_DRAFT,
    week: WEEK,
    heaviestKg: new Map(),
    newId: idSequence(),
    ...over,
  });
}

/** The draft of a command, failing the test for any other status. */
function draft(operations: VoiceReadingOperation[], over: Partial<VoiceOperationsInput> = {}) {
  const response = run(operations, over);
  if (response.status !== 'draft') throw new Error(`expected a draft, got ${response.status}`);
  return response;
}

function only<K extends VoiceOperation['kind']>(
  operations: VoiceReadingOperation[],
  kind: K,
  over: Partial<VoiceOperationsInput> = {},
): Extract<VoiceOperation, { kind: K }> {
  const { operations: ops } = draft(operations, over);
  expect(ops).toHaveLength(1);
  expect(ops[0]!.kind).toBe(kind);
  return ops[0] as Extract<VoiceOperation, { kind: K }>;
}

const said = (over: Partial<VoiceReadingFood> & Pick<VoiceReadingFood, 'foodRef'>) => ({
  mention: over.foodRef ?? 'algo',
  servingRef: null,
  servings: null,
  grams: null,
  quantityAssumed: false,
  ...over,
});

const meal = (
  foods: VoiceReadingFood[],
  over: Partial<Omit<Extract<VoiceReadingOperation, { op: 'log_meal' }>, 'op'>> & {
    op?: 'log_meal' | 'plan_meal';
  } = {},
): VoiceReadingOperation => ({
  op: 'log_meal',
  mention: 'la cena',
  dayOffset: null,
  mealType: null,
  foods,
  ...over,
});

describe('validateVoiceOperations: what the reading is (AC11–AC13)', () => {
  const reading = (over: object) =>
    validateVoiceOperations({
      reading: {
        kind: 'operations',
        screen: null,
        unclearReason: null,
        painMentioned: false,
        signals: [],
        operations: [],
        ...over,
      },
      text: '¿cuánta proteína me queda?',
      today: TODAY,
      localTime: '21:30',
      locale: 'es',
      refs: refs(),
      program: PROGRAM_DRAFT,
      week: WEEK,
      heaviestKg: new Map(),
      newId: idSequence(),
    });

  it('opens a screen of the list, never anything else', () => {
    expect(reading({ kind: 'navigate', screen: 'privacy' })).toEqual({
      status: 'navigate',
      screen: 'privacy',
    });
    expect(reading({ kind: 'navigate', screen: null })).toEqual({
      status: 'unclear',
      reason: 'too_vague',
    });
  });

  it('hands a question to the assistant with the words said', () => {
    expect(reading({ kind: 'question' })).toEqual({
      status: 'question',
      text: '¿cuánta proteína me queda?',
    });
  });

  it('says why a command gives nothing to do', () => {
    expect(reading({ kind: 'unclear', unclearReason: 'ambiguous' })).toEqual({
      status: 'unclear',
      reason: 'ambiguous',
    });
    expect(reading({ kind: 'unclear' })).toEqual({ status: 'unclear', reason: 'too_vague' });
    expect(reading({ kind: 'operations' })).toEqual({ status: 'unclear', reason: 'too_vague' });
  });
});

describe('meals eaten and planned (AC5, AC6, AC14)', () => {
  it('drafts the foods with their portions and snapshots, on today and the meal of the time', () => {
    const op = only(
      [
        meal([
          said({ foodRef: 'f1', mention: 'arroz', quantityAssumed: true }),
          said({ foodRef: 'f2', mention: 'un vaso de leche', servingRef: 'f2s1', servings: 1 }),
        ]),
      ],
      'log_meal_items',
    );
    expect(op.localDate).toBe(TODAY);
    expect(op.mealType).toBe('dinner');
    expect(op.items.map((i) => [i.food.id, i.portion, i.quantityAssumed])).toEqual([
      [RICE.id, { kind: 'serving', servingId: SERVING, servings: 1 }, true],
      [MILK.id, { kind: 'serving', servingId: uuid(711), servings: 1 }, false],
    ]);
    expect(op.items[0]!.nutrients.kcal).toBe(260);
    expect(op.items[1]!.nutrients.kcal).toBe(160);
  });

  it('keeps the day and the meal said, and grams in the food unit', () => {
    const op = only(
      [
        meal([said({ foodRef: 'f2', grams: 200.04 })], {
          dayOffset: -1,
          mealType: 'afternoon_snack',
        }),
      ],
      'log_meal_items',
    );
    expect(op.localDate).toBe('2026-11-24');
    expect(op.mealType).toBe('afternoon_snack');
    expect(op.items[0]!.portion).toEqual({ kind: 'grams', grams: 200 });
  });

  it('counts the first serving when a number is said without one', () => {
    const op = only([meal([said({ foodRef: 'f3', servings: 2 })])], 'log_meal_items');
    expect(op.items[0]!.portion).toEqual({ kind: 'serving', servingId: uuid(721), servings: 2 });
  });

  it('drops a food it does not know and a portion out of range, never clamping it', () => {
    const { operations, dropped } = draft([
      meal([
        said({ foodRef: 'f1', mention: 'arroz' }),
        said({ foodRef: 'f99', mention: 'kombucha' }),
        said({ foodRef: 'f2', mention: '3 litros de leche', grams: 3000 }),
        said({ foodRef: 'f3', mention: '30 plátanos', servingRef: 'f3s1', servings: 30 }),
        said({ foodRef: 'f1', mention: '11 platos de arroz', servingRef: 'f1s1', servings: 11 }),
        said({ foodRef: 'f1', mention: 'cero arroz', grams: 0 }),
      ]),
    ]);
    expect(operations).toHaveLength(1);
    expect(operations[0]!.kind === 'log_meal_items' && operations[0]!.items).toHaveLength(1);
    expect(dropped).toEqual([
      { mention: 'kombucha', reason: 'food_not_found' },
      { mention: '3 litros de leche', reason: 'out_of_range' },
      { mention: '30 plátanos', reason: 'out_of_range' },
      { mention: '11 platos de arroz', reason: 'out_of_range' },
      { mention: 'cero arroz', reason: 'out_of_range' },
    ]);
  });

  it('logs within the 27 days back, never ahead', () => {
    expect(draft([meal([said({ foodRef: 'f1' })], { dayOffset: -28 })])).toEqual({
      status: 'draft',
      operations: [],
      candidates: [],
      dropped: [{ mention: 'la cena', reason: 'day_out_of_range' }],
      painMentioned: false,
    });
    expect(draft([meal([said({ foodRef: 'f1' })], { dayOffset: 1 })]).dropped).toEqual([
      { mention: 'la cena', reason: 'day_out_of_range' },
    ]);
  });

  it('plans a meal from today to the end of the horizon', () => {
    const plan = (dayOffset: number) =>
      meal([said({ foodRef: 'f1' })], { op: 'plan_meal', dayOffset, mealType: 'lunch' });
    expect(only([plan(1)], 'plan_meal_items').localDate).toBe('2026-11-26');
    expect(draft([plan(26)]).dropped).toEqual([{ mention: 'la cena', reason: 'day_out_of_range' }]);
  });

  it('cuts a long mention to 80 characters', () => {
    const long = 'arroz '.repeat(30);
    const op = only([meal([said({ foodRef: 'f1', mention: long })])], 'log_meal_items');
    expect(op.items[0]!.mention.length).toBeLessThanOrEqual(80);
  });
});

const sets = (
  count: number,
  reps: number | null,
  weight: number | null,
  durationS: number | null = null,
) => ({
  count,
  reps,
  weight,
  weightUnit: 'kg' as const,
  durationS,
  distanceM: null,
});

const gym = (
  exercises: Extract<VoiceReadingOperation, { op: 'log_workout' }>['exercises'],
  over: Partial<Extract<VoiceReadingOperation, { op: 'log_workout' }>> = {},
): VoiceReadingOperation => ({
  op: 'log_workout',
  mention: 'el entreno',
  dayOffset: null,
  startTime: null,
  sessionRef: null,
  exercises,
  minutes: null,
  sessionRpe: null,
  ...over,
});

describe('workouts and activities done (AC7)', () => {
  it('drafts the sets as spec 012 does and estimates the minutes not said', () => {
    const op = only(
      [
        gym([
          { mention: 'press banca 3x10 con 60', exerciseRef: 'e1', setGroups: [sets(3, 10, 60)] },
        ]),
      ],
      'log_workout',
    );
    expect(op.localDate).toBe(TODAY);
    expect(op.exercises[0]!.exercise.id).toBe(BENCH.id);
    expect(op.exercises[0]!.sets).toHaveLength(3);
    expect(op.exercises[0]!.sets[0]!.values).toMatchObject({ reps: 10, weightKg: 60 });
    // 5 minutes of warm-up, then 3 sets of 45 s work and 90 s rest.
    expect(op.minutes).toBe(12);
    expect(op.minutesAssumed).toBe(true);
    expect(op.name).toBeNull();
  });

  it('keeps the minutes, the effort, the day and the routine session said', () => {
    const op = only(
      [
        gym([{ mention: 'banca', exerciseRef: 'e1', setGroups: [sets(4, 8, 70)] }], {
          dayOffset: -2,
          startTime: '18:30',
          sessionRef: 'r2',
          minutes: 50,
          sessionRpe: 8,
        }),
      ],
      'log_workout',
    );
    expect(op).toMatchObject({
      localDate: '2026-11-23',
      startTime: '18:30',
      minutes: 50,
      minutesAssumed: false,
      sessionRpe: 8,
      programSessionId: SESSION_B.id,
      name: 'Rutina B',
    });
  });

  it('drops an exercise without sets, unknown, out of range or missing what it tracks', () => {
    const { operations, dropped } = draft([
      gym([
        { mention: 'banca', exerciseRef: 'e1', setGroups: [sets(3, 10, 60)] },
        { mention: 'militar', exerciseRef: 'e3', setGroups: [] },
        { mention: 'curl araña', exerciseRef: null, setGroups: [sets(3, 12, 10)] },
        { mention: 'banca con 900', exerciseRef: 'e1', setGroups: [sets(1, 5, 900)] },
        { mention: 'plancha 3 de 10', exerciseRef: 'e2', setGroups: [sets(3, 10, null)] },
      ]),
    ]);
    expect(operations).toHaveLength(1);
    expect(dropped).toEqual([
      { mention: 'militar', reason: 'missing_values' },
      { mention: 'curl araña', reason: 'exercise_not_found' },
      { mention: 'banca con 900', reason: 'out_of_range' },
      { mention: 'plancha 3 de 10', reason: 'missing_values' },
    ]);
  });

  it('drops minutes and an effort out of range instead of clamping them', () => {
    const { operations, dropped } = draft([
      gym([{ mention: 'banca', exerciseRef: 'e1', setGroups: [sets(3, 10, 60)] }], {
        minutes: 900,
        sessionRpe: 14,
      }),
    ]);
    expect(operations[0]).toMatchObject({ minutes: 12, minutesAssumed: true, sessionRpe: null });
    expect(dropped).toEqual([
      { mention: 'el entreno', reason: 'out_of_range' },
      { mention: 'el entreno', reason: 'out_of_range' },
    ]);
  });

  it('drops a workout whose exercises are all left out, and a day beyond the log', () => {
    expect(draft([gym([])]).dropped).toEqual([{ mention: 'el entreno', reason: 'missing_values' }]);
    const old = gym([{ mention: 'banca', exerciseRef: 'e1', setGroups: [sets(3, 10, 60)] }], {
      dayOffset: -30,
    });
    expect(draft([old]).dropped).toEqual([{ mention: 'el entreno', reason: 'day_out_of_range' }]);
  });

  const activity = (
    over: Partial<Extract<VoiceReadingOperation, { op: 'log_activity' }>> = {},
  ): VoiceReadingOperation => ({
    op: 'log_activity',
    mention: 'he corrido 40 minutos',
    dayOffset: null,
    startTime: null,
    activity: 'running',
    activityRef: null,
    minutes: 40,
    sessionRpe: null,
    ...over,
  });

  it('logs an activity with its kind, or the week activity with its name and usual minutes', () => {
    expect(only([activity()], 'log_activity')).toMatchObject({
      activityKind: 'cardio',
      activity: 'running',
      name: null,
      minutes: 40,
    });
    expect(
      only([activity({ activity: 'football', activityRef: 'a2', minutes: null })], 'log_activity'),
    ).toMatchObject({ activityKind: 'sport', activity: 'football', name: 'Fútbol', minutes: 90 });
    // D34: a type of another kind than the week activity is not kept.
    expect(
      only([activity({ activity: 'running', activityRef: 'a2', minutes: null })], 'log_activity'),
    ).toMatchObject({ activityKind: 'sport', activity: null, name: 'Fútbol' });
  });

  it('drops an activity without minutes, or with minutes out of range', () => {
    expect(draft([activity({ minutes: null })]).dropped).toEqual([
      { mention: 'he corrido 40 minutos', reason: 'missing_values' },
    ]);
    expect(draft([activity({ minutes: 2 })]).dropped).toEqual([
      { mention: 'he corrido 40 minutos', reason: 'out_of_range' },
    ]);
  });
});

describe('sessions and activities planned (AC6)', () => {
  const planGym = (
    over: Partial<Extract<VoiceReadingOperation, { op: 'plan_workout' }>> = {},
  ): VoiceReadingOperation => ({
    op: 'plan_workout',
    mention: 'el lunes rutina A',
    dayOffset: 5,
    startTime: '18:30',
    sessionRef: null,
    repeatRef: null,
    name: null,
    minutes: null,
    ...over,
  });

  it('plans a routine session with the usual gym minutes', () => {
    expect(only([planGym({ sessionRef: 'r1' })], 'plan_workout')).toEqual({
      kind: 'plan_workout',
      mention: 'el lunes rutina A',
      localDate: '2026-11-30',
      startMinute: 1110,
      name: SESSION_A.name,
      minutes: 60,
      programSessionId: SESSION_A.id,
      repeatWorkoutId: null,
    });
  });

  it('plans a workout to repeat or a free session with a name', () => {
    expect(only([planGym({ repeatRef: 'w1' })], 'plan_workout')).toMatchObject({
      repeatWorkoutId: GYM_WORKOUT.id,
      name: GYM_WORKOUT.name,
      programSessionId: null,
    });
    expect(
      only([planGym({ name: ' Pierna ', minutes: 45, startTime: null })], 'plan_workout'),
    ).toMatchObject({ name: 'Pierna', minutes: 45, startMinute: null });
  });

  it('drops a session or a workout it does not know, and a day beyond the horizon', () => {
    expect(draft([planGym({ sessionRef: 'r9' })]).dropped).toEqual([
      { mention: 'el lunes rutina A', reason: 'session_not_found' },
    ]);
    expect(draft([planGym({ repeatRef: 'w9' })]).dropped).toEqual([
      { mention: 'el lunes rutina A', reason: 'item_not_found' },
    ]);
    expect(draft([planGym({ dayOffset: 30 })]).dropped).toEqual([
      { mention: 'el lunes rutina A', reason: 'day_out_of_range' },
    ]);
  });

  const planActivity = (
    over: Partial<Extract<VoiceReadingOperation, { op: 'plan_activity' }>> = {},
  ): VoiceReadingOperation => ({
    op: 'plan_activity',
    mention: 'el sábado partido de pádel a las 11',
    dayOffset: 3,
    startTime: '11:00',
    activity: 'padel',
    activityRef: null,
    minutes: 90,
    isMatch: true,
    ...over,
  });

  it('plans an activity, a match only for a sport', () => {
    expect(only([planActivity()], 'plan_activity')).toEqual({
      kind: 'plan_activity',
      mention: 'el sábado partido de pádel a las 11',
      localDate: '2026-11-28',
      startMinute: 660,
      activityKind: 'sport',
      activity: 'padel',
      name: null,
      minutes: 90,
      isMatch: true,
    });
    expect(only([planActivity({ activity: 'running' })], 'plan_activity').isMatch).toBe(false);
  });

  it('takes the week activity: its name and minutes, and the gym as a session', () => {
    expect(
      only([planActivity({ activity: null, activityRef: 'a2', minutes: null })], 'plan_activity'),
    ).toMatchObject({ activityKind: 'sport', activity: null, name: 'Fútbol', minutes: 90 });
    expect(
      only(
        [planActivity({ activity: 'football', activityRef: 'a2', minutes: null })],
        'plan_activity',
      ),
    ).toMatchObject({ activityKind: 'sport', activity: 'football', name: 'Fútbol' });
    expect(
      only(
        [planActivity({ activity: null, activityRef: 'a1', minutes: null, isMatch: false })],
        'plan_workout',
      ),
    ).toMatchObject({ name: null, minutes: 60, programSessionId: null });
  });

  it('drops an activity without a kind or minutes', () => {
    expect(draft([planActivity({ activity: null })]).dropped).toEqual([
      { mention: 'el sábado partido de pádel a las 11', reason: 'activity_not_found' },
    ]);
    expect(draft([planActivity({ minutes: null })]).dropped).toEqual([
      { mention: 'el sábado partido de pádel a las 11', reason: 'missing_values' },
    ]);
  });
});

describe('recipes (AC8)', () => {
  const SHAKE = [
    said({ foodRef: 'f2', mention: '250 ml de leche', grams: 250 }),
    said({ foodRef: 'f3', mention: 'un plátano', servingRef: 'f3s1', servings: 1 }),
  ];
  const recipe = (
    over: Partial<Extract<VoiceReadingOperation, { op: 'create_recipe' }>> = {},
  ): VoiceReadingOperation => ({
    op: 'create_recipe',
    mention: 'receta de batido',
    name: 'Batido',
    isDrink: null,
    servings: null,
    totalQuantity: null,
    ingredients: SHAKE,
    ...over,
  });

  it('drafts the recipe with its values as spec 020 computes them', () => {
    const op = only([recipe()], 'create_recipe');
    expect(op).toMatchObject({ name: 'Batido', unit: 'g', servings: 1, totalQuantity: null });
    expect(op.ingredients.map((i) => i.food.id)).toEqual([MILK.id, BANANA.id]);
    const expected = recipeNutrition({
      unit: 'g',
      servings: 1,
      totalQuantity: null,
      parts: [
        { quantity: 250, unit: 'ml', density: 1.03, nutrients: op.ingredients[0]!.nutrients },
        { quantity: 120, unit: 'g', density: null, nutrients: op.ingredients[1]!.nutrients },
      ],
    });
    expect(op.perServing).toEqual(expected.perServing);
    expect(op.problems).toEqual([]);
    expect(op.confirmations).toEqual([]);
  });

  it('computes the summary recipe again as its draft did, with the sum of its ingredients (AC8)', () => {
    const op = only([recipe({ totalQuantity: 300 })], 'create_recipe');
    const values = voiceRecipeNutrition(op);
    expect(values.perServing).toEqual(op.perServing);
    expect(values.ingredientSum).toBe(377.5);
    expect(values.total).toBe(300);
  });

  it('is a drink when said, or when every ingredient is in ml', () => {
    expect(only([recipe({ isDrink: true })], 'create_recipe').unit).toBe('ml');
    const milkOnly = [said({ foodRef: 'f2', grams: 300 })];
    expect(only([recipe({ ingredients: milkOnly })], 'create_recipe').unit).toBe('ml');
    expect(only([recipe({ ingredients: milkOnly, isDrink: false })], 'create_recipe').unit).toBe(
      'g',
    );
  });

  it('asks to confirm the oil and a final weight far from the sum', () => {
    const fried = recipe({
      name: 'Patatas fritas',
      totalQuantity: 2000,
      ingredients: [
        said({ foodRef: 'f1', grams: 400 }),
        said({ foodRef: 'f4', mention: 'medio litro de aceite', grams: 200 }),
      ],
    });
    expect(only([fried], 'create_recipe').confirmations).toEqual(['total_quantity', 'oil']);
  });

  it('drops a recipe as an ingredient, servings out of range and a recipe left empty', () => {
    const { operations, dropped } = draft([
      recipe({ ingredients: [...SHAKE, said({ foodRef: 'f5', mention: 'cocido' })] }),
      recipe({ servings: 30, mention: 'para 30' }),
      recipe({ mention: 'receta vacía', ingredients: [said({ foodRef: 'f99', mention: 'nada' })] }),
    ]);
    expect(operations).toHaveLength(1);
    expect(dropped).toEqual([
      { mention: 'cocido', reason: 'rules' },
      { mention: 'para 30', reason: 'out_of_range' },
      { mention: 'nada', reason: 'food_not_found' },
      { mention: 'receta vacía', reason: 'missing_values' },
    ]);
  });
});

describe('changes to logged and planned items (AC9)', () => {
  const edit = (
    itemRefs: string[],
    over: Partial<Extract<VoiceReadingOperation, { op: 'edit_meal_item' }>> = {},
  ): VoiceReadingOperation => ({
    op: 'edit_meal_item',
    mention: 'el arroz',
    itemRefs,
    dayOffset: null,
    mealType: null,
    servingRef: null,
    servings: null,
    grams: null,
    ...over,
  });

  it('changes a portion with a new snapshot, keeping the day and the meal', () => {
    const op = only([edit(['m1'], { grams: 150 })], 'edit_meal_item');
    expect(op.before).toEqual(DINNER_ITEM);
    expect(op.food?.id).toBe(RICE.id);
    expect(op.after).toEqual({
      localDate: TODAY,
      mealType: 'dinner',
      portion: { kind: 'grams', grams: 150 },
      nutrients: itemNutrition(RICE.per100g, 150),
    });
  });

  it('changes the servings of the item serving, or a serving of its food', () => {
    const withServing = loggedItem({ servingId: SERVING, servings: 1, servingLabel: '1 plato' });
    const r = refs({ mealItems: new Map([['m1', withServing]]) });
    expect(
      only([edit(['m1'], { servings: 2 })], 'edit_meal_item', { refs: r }).after.portion,
    ).toEqual({ kind: 'serving', servingId: SERVING, servings: 2 });
    expect(
      only([edit(['m1'], { servingRef: 'm1s1', servings: 0.5 })], 'edit_meal_item').after.portion,
    ).toEqual({ kind: 'serving', servingId: SERVING, servings: 0.5 });
  });

  it('moves an item to another meal or day, with its portion and snapshot kept', () => {
    const op = only([edit(['m1'], { mealType: 'lunch', dayOffset: -1 })], 'edit_meal_item');
    expect(op.after).toEqual({
      localDate: '2026-11-24',
      mealType: 'lunch',
      portion: null,
      nutrients: DINNER_ITEM.nutrients,
    });
  });

  it('deletes an item', () => {
    const del: VoiceReadingOperation = {
      op: 'delete_meal_item',
      mention: 'el arroz',
      itemRefs: ['m1'],
    };
    expect(only([del], 'delete_meal_item')).toEqual({
      kind: 'delete_meal_item',
      mention: 'el arroz',
      before: DINNER_ITEM,
    });
  });

  it('lists the candidates when the words fit several items, never guessing', () => {
    const { operations, candidates } = draft([
      { op: 'delete_meal_item', mention: 'el arroz', itemRefs: ['m1', 'm2', 'm1'] },
    ]);
    expect(operations).toEqual([]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.mention).toBe('el arroz');
    expect(candidates[0]!.options.map((o) => o.kind === 'delete_meal_item' && o.before.id)).toEqual(
      [DINNER_ITEM.id, LUNCH_ITEM.id],
    );
  });

  it('says when nothing fits: an unknown item, one older than 7 days, nothing to change', () => {
    expect(draft([edit(['m9'], { grams: 100 })]).dropped).toEqual([
      { mention: 'el arroz', reason: 'item_not_found' },
    ]);
    expect(draft([edit(['m3'], { grams: 100 })]).dropped).toEqual([
      { mention: 'el arroz', reason: 'item_not_found' },
    ]);
    expect(draft([edit(['m1'])]).dropped).toEqual([
      { mention: 'el arroz', reason: 'nothing_to_change' },
    ]);
    expect(draft([edit(['m1'], { dayOffset: -8 })]).dropped).toEqual([
      { mention: 'el arroz', reason: 'day_out_of_range' },
    ]);
    expect(draft([edit(['m1'], { grams: 2500 })]).dropped).toEqual([
      { mention: 'el arroz', reason: 'out_of_range' },
    ]);
  });

  it('changes no portion of a quick add', () => {
    expect(draft([edit(['m4'], { grams: 100 })]).dropped).toEqual([
      { mention: 'el arroz', reason: 'rules' },
    ]);
  });

  it('changes and deletes planned meals and sessions, each on its side', () => {
    const plannedEdit = {
      op: 'edit_planned',
      mention: 'lo del viernes',
      itemRefs: ['p1'],
      dayOffset: 3,
      mealType: null,
      startTime: null,
      minutes: null,
      servingRef: null,
      servings: null,
      grams: null,
    } satisfies VoiceReadingOperation;
    expect(only([plannedEdit], 'edit_planned_meal').after).toMatchObject({
      localDate: '2026-11-28',
      mealType: 'dinner',
      portion: null,
    });
    expect(
      only(
        [{ ...plannedEdit, itemRefs: ['q1'], dayOffset: null, startTime: '19:00' }],
        'edit_planned_workout',
      ).after,
    ).toEqual({ localDate: TODAY, startMinute: 1140, minutes: 60 });
    expect(
      only(
        [{ op: 'delete_planned', mention: 'el partido', itemRefs: ['q2'] }],
        'delete_planned_workout',
      ).before,
    ).toEqual(PLANNED_MATCH);
    expect(
      only([{ op: 'delete_planned', mention: 'la cena', itemRefs: ['p1'] }], 'delete_planned_meal')
        .before,
    ).toEqual(PLANNED_DINNER);
  });

  it('moves a planned item only within the horizon', () => {
    const move: VoiceReadingOperation = {
      op: 'edit_planned',
      mention: 'la cena del viernes',
      itemRefs: ['p1'],
      dayOffset: -1,
      mealType: null,
      startTime: null,
      minutes: null,
      servingRef: null,
      servings: null,
      grams: null,
    };
    expect(draft([move]).dropped).toEqual([
      { mention: 'la cena del viernes', reason: 'day_out_of_range' },
    ]);
  });

  it('changes and deletes logged workouts and activities', () => {
    const change = (itemRefs: string[], over: object = {}): VoiceReadingOperation => ({
      op: 'edit_workout',
      mention: 'la carrera',
      itemRefs,
      dayOffset: null,
      minutes: null,
      sessionRpe: null,
      ...over,
    });
    expect(only([change(['w2'], { minutes: 50 })], 'edit_activity').after).toEqual({
      localDate: RUN.localDate,
      minutes: 50,
      sessionRpe: null,
    });
    expect(only([change(['w1'], { sessionRpe: 7 })], 'edit_workout').after).toEqual({
      localDate: GYM_WORKOUT.localDate,
      minutes: 55,
      sessionRpe: 7,
    });
    expect(draft([change(['w2'], { minutes: 0 })]).dropped).toEqual([
      { mention: 'la carrera', reason: 'out_of_range' },
    ]);
    expect(
      only([{ op: 'delete_workout', mention: 'la carrera', itemRefs: ['w2'] }], 'delete_activity')
        .before,
    ).toEqual(RUN);
  });
});

const routine = (...actions: Partial<VoiceReadingRoutineAction>[]): VoiceReadingOperation => ({
  op: 'edit_routine',
  mention: 'la rutina',
  actions: actions.map((a) => ({
    action: 'add_exercise',
    sessionRef: null,
    exerciseRef: null,
    name: null,
    sets: null,
    repsMin: null,
    repsMax: null,
    durationS: null,
    ...a,
  })),
});

describe('routine changes (AC10)', () => {
  it('adds an exercise with the target said, as the editor does', () => {
    const op = only(
      [routine({ sessionRef: 'r1', exerciseRef: 'e3', sets: 3, repsMin: 10, repsMax: 10 })],
      'edit_routine',
    );
    expect(op.before).toEqual(PROGRAM_DRAFT);
    const added = op.after.sessions[0]!.exercises.at(-1);
    expect(added).toMatchObject({
      exerciseId: MILITARY.id,
      label: 'Press militar',
      sets: 3,
      repsMin: 10,
      repsMax: 10,
    });
    expect(op.changes).toEqual([
      {
        action: 'add_exercise',
        sessionName: 'Rutina A',
        exerciseLabel: 'Press militar',
        sets: 3,
        repsMin: 10,
        repsMax: 10,
        durationS: null,
        newName: null,
      },
    ]);
  });

  it('finds the exercises said even after an earlier change moved them', () => {
    const op = only(
      [
        routine(
          { action: 'remove_exercise', sessionRef: 'r1', exerciseRef: 'r1x1' },
          { action: 'update_exercise', sessionRef: 'r1', exerciseRef: 'r1x3', sets: 5 },
        ),
      ],
      'edit_routine',
    );
    const session = op.after.sessions[0]!;
    expect(session.exercises).toHaveLength(4);
    expect(session.exercises[1]).toMatchObject({ label: 'Ejercicio 3', sets: 5 });
    expect(op.changes.map((c) => [c.action, c.exerciseLabel, c.sets])).toEqual([
      ['remove_exercise', 'Ejercicio 1', null],
      ['update_exercise', 'Ejercicio 3', 5],
    ]);
  });

  it('adds, renames and removes sessions', () => {
    const op = only(
      [
        routine(
          { action: 'add_session', name: 'Pierna' },
          { action: 'rename_session', sessionRef: 'r2', name: 'Torso' },
          { action: 'remove_session', sessionRef: 'r3' },
        ),
      ],
      'edit_routine',
      { newId: idSequence(9100) },
    );
    expect(op.after.sessions.map((s) => [s.id, s.name])).toEqual([
      [SESSION_A.id, 'Rutina A'],
      [SESSION_B.id, 'Torso'],
      [uuid(9100), 'Pierna'],
    ]);
    expect(op.changes.map((c) => [c.action, c.sessionName, c.newName])).toEqual([
      ['add_session', 'Pierna', null],
      ['rename_session', 'Rutina B', 'Torso'],
      ['remove_session', 'Rutina C', null],
    ]);
  });

  it('drops what breaks the routine rules, keeping the other changes', () => {
    const { operations, dropped } = draft([
      routine(
        { sessionRef: 'r1', exerciseRef: 'e3' },
        { sessionRef: 'r1', exerciseRef: 'e99' },
        { action: 'update_exercise', sessionRef: 'r1', exerciseRef: 'r1x2', sets: 12 },
        {
          action: 'update_exercise',
          sessionRef: 'r1',
          exerciseRef: 'r1x2',
          repsMin: 12,
          repsMax: 8,
        },
        { action: 'update_exercise', sessionRef: 'r1', exerciseRef: 'r1x2', durationS: 30 },
        { action: 'remove_exercise', sessionRef: 'r9', exerciseRef: 'r9x1' },
        { action: 'add_session', name: null },
      ),
    ]);
    expect(operations).toHaveLength(1);
    expect(dropped.map((d) => d.reason)).toEqual([
      'exercise_not_found',
      'out_of_range',
      'out_of_range',
      'rules',
      'session_not_found',
      'missing_values',
    ]);
  });

  it('keeps at least one session and at most fifteen exercises', () => {
    const one = { ...PROGRAM_DRAFT, sessions: [SESSION_A] };
    expect(
      draft([routine({ action: 'remove_session', sessionRef: 'r1' })], { program: one }).dropped,
    ).toEqual([{ mention: 'la rutina', reason: 'rules' }]);
    const full = {
      ...PROGRAM_DRAFT,
      sessions: [
        { ...SESSION_A, exercises: Array.from({ length: 15 }, () => SESSION_A.exercises[0]!) },
      ],
    };
    expect(
      draft([routine({ sessionRef: 'r1', exerciseRef: 'e3' })], { program: full }).dropped,
    ).toEqual([{ mention: 'la rutina', reason: 'rules' }]);
  });

  it('has nothing to change without a routine', () => {
    expect(
      draft([routine({ sessionRef: 'r1', exerciseRef: 'e3' })], { program: null }).dropped,
    ).toEqual([{ mention: 'la rutina', reason: 'nothing_to_change' }]);
  });
});

const week = (...actions: Partial<VoiceReadingWeekAction>[]): VoiceReadingOperation => ({
  op: 'edit_week',
  mention: 'mi semana',
  actions: actions.map((a) => ({
    action: 'add_activity_day',
    activityRef: null,
    weekday: null,
    toWeekday: null,
    startTime: null,
    endTime: null,
    activityKind: null,
    label: null,
    minutes: null,
    intensity: null,
    isMatch: null,
    ...a,
  })),
});

describe('week changes (AC10)', () => {
  it('removes a training day: the load changes, so the targets will', () => {
    const op = only(
      [week({ action: 'remove_activity_day', activityRef: 'a1', weekday: 3 })],
      'edit_week',
    );
    expect(op.before).toEqual(WEEK);
    const gymAfter = op.after.plannedActivities[0]!;
    expect(gymAfter.days.map((d) => d.weekday)).toEqual([1, 5]);
    expect(gymAfter.sessionsPerWeek).toBe(2);
    expect(op.targetsChange).toBe(true);
    expect(op.targets).toBeNull();
    expect(op.changes).toEqual([
      {
        action: 'remove_activity_day',
        activityLabel: null,
        activityKind: 'strength',
        weekday: 3,
        toWeekday: null,
        startMinute: null,
        endMinute: null,
        workPattern: null,
        sessionsPerWeek: null,
        minutesAssumed: false,
      },
    ]);
  });

  it('moves a day with its time: same load, same targets', () => {
    const op = only(
      [week({ action: 'move_activity_day', activityRef: 'a1', weekday: 3, toWeekday: 4 })],
      'edit_week',
    );
    expect(op.after.plannedActivities[0]!.days).toEqual([
      { weekday: 1, startMinute: 1110, isMatch: false },
      { weekday: 4, startMinute: 1110, isMatch: false },
      { weekday: 5, startMinute: 1110, isMatch: false },
    ]);
    expect(op.targetsChange).toBe(false);
  });

  it('changes the work hours of a day, keeping the start', () => {
    const op = only(
      [week({ action: 'set_work_hours', weekday: 5, endTime: '18:00' })],
      'edit_week',
    );
    expect(op.after.workBlocks.find((b) => b.weekday === 5)).toEqual({
      weekday: 5,
      startMinute: 540,
      endMinute: 1080,
    });
  });

  it('adds an activity with its day and time', () => {
    const op = only(
      [
        week({
          action: 'add_activity',
          activityKind: 'sport',
          label: 'Pádel',
          minutes: 90,
          weekday: 2,
          startTime: '20:00',
        }),
      ],
      'edit_week',
    );
    expect(op.after.plannedActivities[2]).toEqual({
      kind: 'sport',
      label: 'Pádel',
      sessionsPerWeek: 1,
      minutesPerSession: 90,
      intensity: 'moderate',
      days: [{ weekday: 2, startMinute: 1200, isMatch: false }],
    });
    expect(op.targetsChange).toBe(true);
    expect(op.changes[0]!.minutesAssumed).toBe(false);
  });

  it('gives a new activity said without its duration the usual 60 minutes, marked as assumed', () => {
    const op = only(
      [week({ action: 'add_activity', activityKind: 'sport', label: 'Pádel', weekday: 2 })],
      'edit_week',
    );
    expect(op.after.plannedActivities[2]!.minutesPerSession).toBe(60);
    expect(op.changes[0]!.minutesAssumed).toBe(true);
  });

  it('drops what breaks the week rules', () => {
    expect(
      draft([week({ action: 'set_match_day', activityRef: 'a1', weekday: 1, isMatch: true })])
        .dropped,
    ).toEqual([{ mention: 'mi semana', reason: 'rules' }]);
    expect(
      draft([week({ action: 'add_activity_day', activityRef: 'a1', weekday: 9 })]).dropped,
    ).toEqual([{ mention: 'mi semana', reason: 'out_of_range' }]);
    expect(draft([week({ action: 'remove_activity', activityRef: 'a7' })]).dropped).toEqual([
      { mention: 'mi semana', reason: 'activity_not_found' },
    ]);
    const shifts = { ...WEEK, workPattern: 'shifts' as const, workBlocks: [] };
    expect(
      draft(
        [week({ action: 'set_work_hours', weekday: 5, startTime: '08:00', endTime: '15:00' })],
        {
          week: shifts,
        },
      ).dropped,
    ).toEqual([{ mention: 'mi semana', reason: 'rules' }]);
    const add = { action: 'add_activity' as const, activityKind: 'cardio' as const, minutes: 30 };
    const six = { ...WEEK, plannedActivities: Array.from({ length: 6 }, () => GYM_MWF) };
    expect(draft([week(add)], { week: six }).dropped).toEqual([
      { mention: 'mi semana', reason: 'rules' },
    ]);
  });

  it('has nothing to change without a week', () => {
    expect(
      draft([week({ action: 'remove_activity', activityRef: 'a1' })], { week: null }).dropped,
    ).toEqual([{ mention: 'mi semana', reason: 'nothing_to_change' }]);
  });
});

describe('what the screen must check before a yes (AC17, domain review)', () => {
  it('marks a 100 g placeholder and an implausible portion, not an ordinary serving', () => {
    const op = only(
      [
        meal([
          said({ foodRef: 'f1', mention: 'arroz' }),
          said({ foodRef: 'f4', mention: 'aceite' }),
          said({ foodRef: 'f4', mention: 'doscientos gramos de aceite', grams: 200 }),
        ]),
      ],
      'log_meal_items',
    );
    expect(op.items.map((i) => i.doubtful)).toEqual([false, true, true]);
  });

  it('marks a new portion that is implausible', () => {
    const change: VoiceReadingOperation = {
      op: 'edit_meal_item',
      mention: 'el arroz',
      itemRefs: ['m1'],
      dayOffset: null,
      mealType: null,
      servingRef: null,
      servings: null,
      grams: 1500,
    };
    expect(only([change], 'edit_meal_item').doubtful).toBe(true);
  });

  it('marks a weight far above the best, maybe misheard', () => {
    const heavy = gym([
      { mention: 'banca con 100', exerciseRef: 'e1', setGroups: [sets(3, 5, 100)] },
    ]);
    expect(only([heavy], 'log_workout', { heaviestKg: new Map([[BENCH.id, 60]]) }).doubtful).toBe(
      true,
    );
    expect(only([heavy], 'log_workout', { heaviestKg: new Map([[BENCH.id, 90]]) }).doubtful).toBe(
      false,
    );
  });

  it('marks what was assumed: an activity’s usual minutes, a recipe’s servings', () => {
    const run: VoiceReadingOperation = {
      op: 'log_activity',
      mention: 'el fútbol',
      dayOffset: null,
      startTime: null,
      activity: 'football',
      activityRef: 'a2',
      minutes: null,
      sessionRpe: null,
    };
    expect(only([run], 'log_activity').minutesAssumed).toBe(true);
    const shake: VoiceReadingOperation = {
      op: 'create_recipe',
      mention: 'batido',
      name: 'Batido',
      isDrink: null,
      servings: null,
      totalQuantity: null,
      ingredients: [said({ foodRef: 'f2', grams: 250 })],
    };
    expect(only([shake], 'create_recipe').servingsAssumed).toBe(true);
  });

  it('says pain was mentioned, from the model or from the injury terms', () => {
    const dinner = meal([said({ foodRef: 'f1' })]);
    expect(draft([dinner]).painMentioned).toBe(false);
    expect(draft([dinner], { text: 'he cenado arroz, me duele la rodilla' }).painMentioned).toBe(
      true,
    );
    const reading = {
      kind: 'operations' as const,
      screen: null,
      unclearReason: null,
      painMentioned: true,
      signals: [],
      operations: [dinner],
    };
    expect(draft([], { reading }).painMentioned).toBe(true);
  });

  it('gives the fixed reply for a safety signal the model noticed, never a draft (AC23)', () => {
    const reading = {
      kind: 'operations' as const,
      screen: null,
      unclearReason: null,
      painMentioned: false,
      signals: ['eating_disorder' as const],
      operations: [meal([said({ foodRef: 'f1' })])],
    };
    expect(run([], { reading })).toEqual({
      status: 'safety',
      kind: 'support',
      flagsChanged: false,
    });
    expect(run([], { reading: { ...reading, signals: ['eating_disorder', 'self_harm'] } })).toEqual(
      { status: 'safety', kind: 'crisis', flagsChanged: false },
    );
  });
});

describe('workouts: the rules of specs 009 and 012 (domain review)', () => {
  it('logs a workout within the 6 days back, as spec 012', () => {
    const bench = (dayOffset: number) =>
      gym([{ mention: 'banca', exerciseRef: 'e1', setGroups: [sets(3, 10, 60)] }], { dayOffset });
    expect(only([bench(-6)], 'log_workout').localDate).toBe('2026-11-19');
    expect(draft([bench(-7)]).dropped).toEqual([
      { mention: 'el entreno', reason: 'day_out_of_range' },
    ]);
  });

  it('drops a set count of none or above 20 instead of cutting it', () => {
    const { dropped } = draft([
      gym([
        { mention: 'banca', exerciseRef: 'e1', setGroups: [sets(3, 10, 60)] },
        { mention: '25 series de banca', exerciseRef: 'e1', setGroups: [sets(25, 10, 60)] },
        { mention: 'cero series', exerciseRef: 'e1', setGroups: [sets(0, 10, 60)] },
      ]),
    ]);
    expect(dropped).toEqual([
      { mention: '25 series de banca', reason: 'out_of_range' },
      { mention: 'cero series', reason: 'out_of_range' },
    ]);
  });

  it('counts a timed set by its time in the estimate', () => {
    const plank = gym([
      { mention: 'plancha 30 minutos', exerciseRef: 'e2', setGroups: [sets(1, null, null, 1800)] },
    ]);
    // 5 minutes of warm-up, then 30 minutes of work and 90 s of rest.
    expect(only([plank], 'log_workout').minutes).toBe(37);
  });

  it('leaves to its screen a workout holding an exercise deleted since', () => {
    const orphan = workout({
      exercises: [
        {
          exerciseId: null,
          label: 'Mi ejercicio',
          tracking: 'reps',
          sets: [
            {
              setNumber: 1,
              reps: 10,
              weightKg: null,
              durationS: null,
              distanceM: null,
              restS: null,
            },
          ],
        },
      ],
    });
    const r = refs({ workouts: new Map([['w1', orphan]]) });
    const edit: VoiceReadingOperation = {
      op: 'edit_workout',
      mention: 'el entreno',
      itemRefs: ['w1'],
      dayOffset: null,
      minutes: 70,
      sessionRpe: null,
    };
    expect(draft([edit], { refs: r }).dropped).toEqual([
      { mention: 'el entreno', reason: 'rules' },
    ]);
    expect(
      draft([{ op: 'delete_workout', mention: 'el entreno', itemRefs: ['w1'] }], { refs: r })
        .dropped,
    ).toEqual([{ mention: 'el entreno', reason: 'rules' }]);
  });
});

describe('a command holds at most 10 operations (AC14)', () => {
  it('drops the ones beyond, choices included', () => {
    const many = Array.from({ length: 11 }, (_, i) =>
      meal([said({ foodRef: 'f1' })], { mention: `comida ${i + 1}` }),
    );
    const choice: VoiceReadingOperation = {
      op: 'delete_meal_item',
      mention: 'el arroz',
      itemRefs: ['m1', 'm2'],
    };
    const { operations, candidates, dropped } = draft([choice, ...many]);
    expect(candidates).toHaveLength(1);
    expect(operations).toHaveLength(9);
    expect(dropped).toEqual([
      { mention: 'comida 10', reason: 'too_many' },
      { mention: 'comida 11', reason: 'too_many' },
    ]);
  });
});
