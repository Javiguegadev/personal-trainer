import {
  CATALOG_FOOD_FIELDS,
  type Exercise,
  type Food,
  type VoiceOperation,
  type VoiceReadingOperation,
  type VoiceWeek,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { itemToRequest } from '../food/item-request';
import {
  FOOTBALL,
  GYM_MWF,
  OFFICE,
  PROGRAM,
  RICE,
  SERVING,
  SESSION_A,
  TODAY,
  idSequence,
  loggedItem,
  plannedItem,
  plannedSession,
  uuid,
  workout,
} from '../plan/test-fixtures';
import { programToDraft, programToRequest } from '../training/program';
import { weekToRequest } from '../week/typical';
import { validateVoiceOperations } from './operations';
import {
  restampVoiceWrites,
  savedWorkouts,
  voiceWrites,
  type VoiceStamp,
  type VoiceWrite,
} from './writes';

const CONFIRMED = '2026-11-25T21:31:00.000Z';
const UNDONE = '2026-11-25T21:31:08.000Z';

function stamp(over: Partial<VoiceStamp> = {}): VoiceStamp {
  return {
    recordedAt: CONFIRMED,
    today: TODAY,
    locale: 'es',
    newId: idSequence(5000),
    startedAt: (localDate, startTime) => `${localDate}T${startTime ?? '18:00'}:00.000Z`,
    ...over,
  };
}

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

const BENCH: Exercise = {
  id: uuid(501),
  key: null,
  origin: 'catalog',
  nameEs: 'Press de banca',
  nameEn: 'Bench press',
  synonymsEs: [],
  synonymsEn: [],
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: [],
  secondaryMuscles: [],
  equipment: [],
  loadAreas: [],
  popularity: 0,
  source: null,
};

const riceItem = {
  food: RICE,
  portion: { kind: 'serving' as const, servingId: SERVING, servings: 1 },
  mention: 'arroz',
  quantityAssumed: true,
  doubtful: false,
  nutrients: { kcal: 260, proteinG: 5.4, carbsG: 56, fatG: 0.6, fiberG: 0.8 },
};
const milkItem = {
  food: MILK,
  portion: { kind: 'grams' as const, grams: 200 },
  mention: 'leche',
  quantityAssumed: false,
  doubtful: false,
  nutrients: { kcal: 128, proteinG: 6.4, carbsG: 9.4, fatG: 7.2, fiberG: 0 },
};

const kinds = (writes: readonly VoiceWrite[]) => writes.map((w) => w.type);

describe('voiceWrites: what "Confirmar" sends (spec 021 AC18)', () => {
  it('logs each food as a new item through the food log write', () => {
    const dinner: VoiceOperation = {
      kind: 'log_meal_items',
      mention: 'la cena',
      localDate: TODAY,
      mealType: 'dinner',
      items: [riceItem, milkItem],
    };
    const { writes, undo } = voiceWrites([dinner], stamp());
    expect(kinds(writes)).toEqual(['save_meal_item', 'save_meal_item']);
    const [rice, milk] = writes as Extract<VoiceWrite, { type: 'save_meal_item' }>[];
    expect(rice!.id).toBe(uuid(5000));
    expect(rice!.request).toEqual({
      kind: 'food',
      foodId: RICE.id,
      portion: riceItem.portion,
      inputMethod: 'text',
      localDate: TODAY,
      mealType: 'dinner',
      recordedAt: CONFIRMED,
      today: TODAY,
      locale: 'es',
      plannedItemId: null,
    });
    expect(rice!.preview.nutrients).toEqual(riceItem.nutrients);
    expect(milk!.preview).toMatchObject({ id: uuid(5001), grams: 200, unit: 'ml' });
    // The undo deletes them, the last one first.
    expect(undo).toEqual([
      { type: 'delete_meal_item', id: uuid(5001), recordedAt: CONFIRMED },
      { type: 'delete_meal_item', id: uuid(5000), recordedAt: CONFIRMED },
    ]);
  });

  it('plans meals and sessions in one plan write, and its undo deletes them', () => {
    const ops: VoiceOperation[] = [
      {
        kind: 'plan_meal_items',
        mention: 'mañana ceno arroz',
        localDate: '2026-11-26',
        mealType: 'dinner',
        items: [riceItem],
      },
      {
        kind: 'plan_workout',
        mention: 'el lunes rutina A',
        localDate: '2026-11-30',
        startMinute: 1110,
        name: SESSION_A.name,
        minutes: 60,
        programSessionId: SESSION_A.id,
        repeatWorkoutId: null,
      },
      {
        kind: 'plan_activity',
        mention: 'el sábado pádel',
        localDate: '2026-11-28',
        startMinute: 660,
        activityKind: 'sport',
        activity: 'padel',
        name: null,
        minutes: 90,
        isMatch: true,
      },
    ];
    const { writes, undo } = voiceWrites(ops, stamp());
    expect(kinds(writes)).toEqual(['plan']);
    const plan = (writes[0] as Extract<VoiceWrite, { type: 'plan' }>).changes;
    expect(plan.mealItems.upserts).toEqual([
      expect.objectContaining({
        id: uuid(5000),
        localDate: '2026-11-26',
        mealType: 'dinner',
        foodId: RICE.id,
        servingId: SERVING,
        nutrients: riceItem.nutrients,
        recordedAt: CONFIRMED,
      }),
    ]);
    expect(plan.workouts.upserts).toEqual([
      {
        id: uuid(5001),
        localDate: '2026-11-30',
        startMinute: 1110,
        kind: 'gym',
        activity: null,
        name: SESSION_A.name,
        minutes: 60,
        isMatch: false,
        programSessionId: SESSION_A.id,
        repeatWorkoutId: null,
        recordedAt: CONFIRMED,
      },
      expect.objectContaining({ id: uuid(5002), kind: 'sport', activity: 'padel', isMatch: true }),
    ]);
    expect(undo).toEqual([
      {
        type: 'plan',
        changes: {
          mealItems: { upserts: [], deletes: [{ id: uuid(5000), recordedAt: CONFIRMED }] },
          workouts: {
            upserts: [],
            deletes: [
              { id: uuid(5002), recordedAt: CONFIRMED },
              { id: uuid(5001), recordedAt: CONFIRMED },
            ],
          },
        },
      },
    ]);
  });

  it('logs a workout with its sets, the start time from the device, and the routine session', () => {
    const op: VoiceOperation = {
      kind: 'log_workout',
      mention: 'banca',
      localDate: '2026-11-24',
      startTime: '07:30',
      name: SESSION_A.name,
      programSessionId: SESSION_A.id,
      minutes: 12,
      minutesAssumed: true,
      sessionRpe: null,
      doubtful: false,
      exercises: [
        {
          exercise: BENCH,
          mention: 'banca',
          sets: [
            {
              values: { reps: 10, weightKg: 60, durationS: null, distanceM: null },
              clamped: false,
            },
          ],
        },
      ],
    };
    const { writes, undo } = voiceWrites([op], stamp({ locale: 'en' }));
    const save = writes[0] as Extract<VoiceWrite, { type: 'save_workout' }>;
    expect(save.request).toEqual({
      kind: 'gym',
      name: SESSION_A.name,
      minutes: 12,
      exercises: [
        {
          exerciseId: BENCH.id,
          sets: [{ reps: 10, weightKg: 60, durationS: null, distanceM: null, restS: null }],
        },
      ],
      inputMethod: 'text',
      programSessionId: SESSION_A.id,
      plannedWorkoutId: null,
      localDate: '2026-11-24',
      startedAt: '2026-11-24T07:30:00.000Z',
      sessionRpe: null,
      recordedAt: CONFIRMED,
      today: TODAY,
      locale: 'en',
    });
    expect(save.preview.exercises[0]).toMatchObject({ label: 'Bench press', exerciseId: BENCH.id });
    expect(undo).toEqual([{ type: 'delete_workout', id: save.id, recordedAt: CONFIRMED }]);
    // Its new records come from the workout it saves (spec 024 AC4); the undo saves none.
    expect(savedWorkouts(writes)).toEqual([save.preview]);
    expect(savedWorkouts(undo)).toEqual([]);
  });

  it('logs an activity through the same write', () => {
    const op: VoiceOperation = {
      kind: 'log_activity',
      mention: 'he corrido',
      localDate: TODAY,
      startTime: null,
      activityKind: 'cardio',
      activity: 'running',
      name: null,
      minutes: 40,
      minutesAssumed: false,
      sessionRpe: 6,
    };
    const save = voiceWrites([op], stamp()).writes[0] as Extract<
      VoiceWrite,
      { type: 'save_workout' }
    >;
    expect(save.request).toMatchObject({
      kind: 'cardio',
      activity: 'running',
      name: null,
      minutes: 40,
      inputMethod: 'text',
      startedAt: `${TODAY}T18:00:00.000Z`,
      sessionRpe: 6,
    });
    expect(save.preview).toMatchObject({ kind: 'cardio', minutes: 40 });
  });

  it('saves a recipe with fresh ids, and its undo deletes the recipe food', () => {
    const op: VoiceOperation = {
      kind: 'create_recipe',
      mention: 'receta de batido',
      name: 'Batido',
      unit: 'ml',
      servings: 2,
      servingsAssumed: false,
      totalQuantity: null,
      ingredients: [milkItem],
      perServing: { kcal: 64, proteinG: 3.2, carbsG: 4.7, fatG: 3.6, fiberG: 0 },
      problems: [],
      confirmations: [],
    };
    const { writes, undo } = voiceWrites([op], stamp());
    const save = writes[0] as Extract<VoiceWrite, { type: 'save_recipe' }>;
    expect(save.request).toEqual({
      name: 'Batido',
      unit: 'ml',
      servings: 2,
      totalQuantity: null,
      ingredients: [{ kind: 'food', id: uuid(5003), foodId: MILK.id, portion: milkItem.portion }],
      servingIds: { one: uuid(5001), whole: uuid(5002) },
      locale: 'es',
    });
    expect(save.id).toBe(uuid(5000));
    expect(save.preview.food).toMatchObject({ id: uuid(5000), name: 'Batido', origin: 'recipe' });
    expect(save.preview.ingredients).toHaveLength(1);
    expect(undo).toEqual([{ type: 'delete_food', food: save.preview.food }]);
  });
});

describe('changes and their undo (AC9, AC18)', () => {
  const before = loggedItem();
  const placement = {
    recordedAt: CONFIRMED,
    today: TODAY,
    locale: 'es' as const,
    plannedItemId: before.plannedItemId,
  };

  it('changes a portion with the food, and the undo writes the item back as it was', () => {
    const op: VoiceOperation = {
      kind: 'edit_meal_item',
      mention: 'el arroz',
      before,
      food: RICE,
      doubtful: false,
      after: {
        localDate: TODAY,
        mealType: 'dinner',
        portion: { kind: 'grams', grams: 150 },
        nutrients: { kcal: 195, proteinG: 4.05, carbsG: 42, fatG: 0.45, fiberG: 0.6 },
      },
    };
    const { writes, undo } = voiceWrites([op], stamp());
    const save = writes[0] as Extract<VoiceWrite, { type: 'save_meal_item' }>;
    expect(save.id).toBe(before.id);
    expect(save.request).toMatchObject({
      kind: 'food',
      foodId: RICE.id,
      portion: { kind: 'grams', grams: 150 },
      inputMethod: before.inputMethod,
    });
    expect(save.preview).toMatchObject({ id: before.id, grams: 150 });
    expect(undo).toEqual([
      {
        type: 'save_meal_item',
        id: before.id,
        request: itemToRequest(before, { localDate: TODAY, mealType: 'dinner', ...placement }),
        preview: { ...before, recordedAt: CONFIRMED },
      },
    ]);
  });

  it('moves an item without a new portion, keeping its snapshot', () => {
    const op: VoiceOperation = {
      kind: 'edit_meal_item',
      mention: 'el arroz',
      before,
      food: RICE,
      doubtful: false,
      after: { localDate: TODAY, mealType: 'lunch', portion: null, nutrients: before.nutrients },
    };
    const save = voiceWrites([op], stamp()).writes[0] as Extract<
      VoiceWrite,
      { type: 'save_meal_item' }
    >;
    expect(save.request).toEqual(
      itemToRequest(before, { localDate: TODAY, mealType: 'lunch', ...placement }),
    );
    expect(save.preview).toEqual({ ...before, mealType: 'lunch', recordedAt: CONFIRMED });
  });

  it('deletes an item, and the undo restores it', () => {
    const { writes, undo } = voiceWrites(
      [{ kind: 'delete_meal_item', mention: 'el arroz', before }],
      stamp(),
    );
    expect(writes).toEqual([{ type: 'delete_meal_item', id: before.id, recordedAt: CONFIRMED }]);
    expect(undo[0]).toMatchObject({ type: 'save_meal_item', id: before.id });
  });

  it('changes and deletes planned rows; the undo writes them back', () => {
    const meal = plannedItem();
    const session = plannedSession();
    const ops: VoiceOperation[] = [
      {
        kind: 'edit_planned_meal',
        mention: 'la cena',
        before: meal,
        food: RICE,
        doubtful: false,
        after: {
          localDate: '2026-11-28',
          mealType: 'dinner',
          portion: null,
          nutrients: meal.nutrients,
        },
      },
      {
        kind: 'edit_planned_workout',
        mention: 'el gimnasio',
        before: session,
        after: { localDate: TODAY, startMinute: 1140, minutes: 60 },
      },
      {
        kind: 'delete_planned_workout',
        mention: 'el partido',
        before: plannedSession({ id: uuid(351) }),
      },
    ];
    const { writes, undo } = voiceWrites(ops, stamp());
    const changes = (writes[0] as Extract<VoiceWrite, { type: 'plan' }>).changes;
    expect(changes.mealItems.upserts).toEqual([
      { ...meal, localDate: '2026-11-28', recordedAt: CONFIRMED },
    ]);
    expect(changes.workouts.upserts).toEqual([
      { ...session, startMinute: 1140, recordedAt: CONFIRMED },
    ]);
    expect(changes.workouts.deletes).toEqual([{ id: uuid(351), recordedAt: CONFIRMED }]);
    const back = (undo[0] as Extract<VoiceWrite, { type: 'plan' }>).changes;
    expect(back.mealItems.upserts).toEqual([{ ...meal, recordedAt: CONFIRMED }]);
    expect(back.workouts.upserts.map((w) => w.id)).toEqual([uuid(351), session.id]);
  });

  it('changes a logged workout as a whole write, sets kept, and puts it back on undo', () => {
    const gym = workout({
      exercises: [
        {
          exerciseId: BENCH.id,
          label: 'Press de banca',
          tracking: 'weight_reps',
          sets: [
            { setNumber: 1, reps: 8, weightKg: 70, durationS: null, distanceM: null, restS: 90 },
          ],
        },
      ],
    });
    const op: VoiceOperation = {
      kind: 'edit_workout',
      mention: 'el entreno',
      before: gym,
      after: { localDate: '2026-11-24', minutes: 55, sessionRpe: 8 },
    };
    const { writes, undo } = voiceWrites([op], stamp());
    const save = writes[0] as Extract<VoiceWrite, { type: 'save_workout' }>;
    expect(save.id).toBe(gym.id);
    expect(save.request).toMatchObject({
      kind: 'gym',
      localDate: '2026-11-24',
      // Moved one day with the workout.
      startedAt: '2026-11-24T17:30:00.000Z',
      sessionRpe: 8,
      inputMethod: 'program',
      exercises: [
        {
          exerciseId: BENCH.id,
          sets: [{ reps: 8, weightKg: 70, durationS: null, distanceM: null, restS: 90 }],
        },
      ],
    });
    expect(save.preview).toMatchObject({
      localDate: '2026-11-24',
      sessionRpe: 8,
      recordedAt: CONFIRMED,
    });
    const back = undo[0] as Extract<VoiceWrite, { type: 'save_workout' }>;
    expect(back.request).toMatchObject({
      localDate: gym.localDate,
      startedAt: gym.startedAt,
      sessionRpe: null,
    });
    expect(back.preview).toEqual({ ...gym, recordedAt: CONFIRMED });
  });

  it('deletes an activity, and the undo logs it again', () => {
    const run = workout({
      id: uuid(401),
      kind: 'cardio',
      activity: 'running',
      name: null,
      inputMethod: 'activity',
      programSessionId: null,
    });
    const { writes, undo } = voiceWrites(
      [{ kind: 'delete_activity', mention: 'la carrera', before: run }],
      stamp(),
    );
    expect(writes).toEqual([{ type: 'delete_workout', id: run.id, recordedAt: CONFIRMED }]);
    expect((undo[0] as Extract<VoiceWrite, { type: 'save_workout' }>).request).toMatchObject({
      kind: 'cardio',
      activity: 'running',
      inputMethod: 'activity',
      minutes: run.minutes,
    });
  });
});

describe('routine and week changes (AC10, D6)', () => {
  const program = programToDraft(PROGRAM);
  const week: VoiceWeek = {
    workPattern: 'fixed',
    workBlocks: OFFICE,
    dayStartMinute: 0,
    plannedActivities: [GYM_MWF, FOOTBALL],
  };
  const op = (reading: VoiceReadingOperation) => {
    const response = validateVoiceOperations({
      reading: {
        kind: 'operations',
        screen: null,
        unclearReason: null,
        painMentioned: false,
        signals: [],
        operations: [reading],
      },
      text: 'x',
      today: TODAY,
      localTime: '21:30',
      locale: 'es',
      refs: {
        foods: new Map(),
        exercises: new Map(),
        mealItems: new Map(),
        workouts: new Map(),
        plannedMeals: new Map(),
        plannedWorkouts: new Map(),
        itemFoods: new Map(),
      },
      program,
      week,
      heaviestKg: new Map(),
      newId: idSequence(),
    });
    if (response.status !== 'draft') throw new Error('expected a draft');
    return response.operations[0]!;
  };

  it('saves the routine after the change, and the one before on undo', () => {
    const change = op({
      op: 'edit_routine',
      mention: 'la rutina',
      actions: [
        {
          action: 'rename_session',
          sessionRef: 'r1',
          exerciseRef: null,
          name: 'Torso',
          sets: null,
          repsMin: null,
          repsMax: null,
          durationS: null,
        },
      ],
    });
    const { writes, undo } = voiceWrites([change], stamp());
    const save = writes[0] as Extract<VoiceWrite, { type: 'save_program' }>;
    expect(save.id).toBe(PROGRAM.id);
    expect(save.request.sessions[0]!.name).toBe('Torso');
    expect(save.preview.recordedAt).toBe(CONFIRMED);
    expect(undo).toEqual([
      {
        type: 'save_program',
        id: PROGRAM.id,
        request: programToRequest(program, { recordedAt: CONFIRMED, locale: 'es' }),
        preview: { ...program, recordedAt: CONFIRMED },
      },
    ]);
  });

  it('saves the week after the change, and the one before on undo', () => {
    const change = op({
      op: 'edit_week',
      mention: 'mi semana',
      actions: [
        {
          action: 'remove_activity_day',
          activityRef: 'a1',
          weekday: 3,
          toWeekday: null,
          startTime: null,
          endTime: null,
          activityKind: null,
          label: null,
          minutes: null,
          intensity: null,
          isMatch: null,
        },
      ],
    });
    const { writes, undo } = voiceWrites([change], stamp());
    expect(writes[0]).toMatchObject({ type: 'save_week' });
    const request = (writes[0] as Extract<VoiceWrite, { type: 'save_week' }>).request;
    expect(request.plannedActivities[0]!.sessionsPerWeek).toBe(2);
    expect(undo).toEqual([
      { type: 'save_week', request: weekToRequest({ ...week, today: TODAY }) },
    ]);
  });

  it('saves the week first, so a week that cannot be saved leaves nothing written (D28)', () => {
    const change = op({
      op: 'edit_week',
      mention: 'mi semana',
      actions: [
        {
          action: 'remove_activity_day',
          activityRef: 'a1',
          weekday: 3,
          toWeekday: null,
          startTime: null,
          endTime: null,
          activityKind: null,
          label: null,
          minutes: null,
          intensity: null,
          isMatch: null,
        },
      ],
    });
    const dinner: VoiceOperation = {
      kind: 'log_meal_items',
      mention: 'la cena',
      localDate: TODAY,
      mealType: 'dinner',
      items: [riceItem],
    };
    const lunch: VoiceOperation = { ...dinner, mealType: 'lunch' };
    const { writes, undo } = voiceWrites([dinner, change, lunch], stamp());
    expect(kinds(writes)).toEqual(['save_week', 'save_meal_item', 'save_meal_item']);
    expect(kinds(undo)).toEqual(['save_week', 'delete_meal_item', 'delete_meal_item']);
  });
});

describe('restampVoiceWrites (AC18: the undo wins over the change it undoes)', () => {
  it('gives every write of the undo the time of the tap', () => {
    const ops: VoiceOperation[] = [
      { kind: 'delete_meal_item', mention: 'el arroz', before: loggedItem() },
      { kind: 'delete_planned_meal', mention: 'la cena', before: plannedItem() },
      {
        kind: 'delete_workout',
        mention: 'el entreno',
        before: workout({
          exercises: [
            {
              exerciseId: BENCH.id,
              label: 'Press de banca',
              tracking: 'weight_reps',
              sets: [
                {
                  setNumber: 1,
                  reps: 8,
                  weightKg: 70,
                  durationS: null,
                  distanceM: null,
                  restS: 90,
                },
              ],
            },
          ],
        }),
      },
    ];
    const { undo } = voiceWrites(ops, stamp());
    const json = JSON.stringify(restampVoiceWrites(undo, UNDONE));
    expect(json).not.toContain(CONFIRMED);
    expect(json).toContain(UNDONE);
  });
});
