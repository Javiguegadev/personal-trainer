import type {
  Exercise,
  ExerciseTracking,
  Portion,
  SetValues,
  VoiceFoodItem,
  VoiceOperation,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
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
import { newLiveExercise, sessionReducer } from '../training/session';
import {
  editVoiceFoodItem,
  editVoiceMealChange,
  editVoiceMealItem,
  editVoiceWorkoutChange,
  voiceChangeDays,
  voiceActivityFromSheet,
  voiceMealChangePortion,
  voicePlanFromSheet,
  voicePlannedSession,
  voiceRecipeFromForm,
  voiceWorkoutFromSession,
  voiceWorkoutMinutes,
  voiceWorkoutSession,
  type VoiceRow,
} from './edits';

type GymOp = Extract<VoiceOperation, { kind: 'log_workout' }>;

const plate = (servings: number): Portion => ({ kind: 'serving', servingId: SERVING, servings });

const riceItem: VoiceFoodItem = {
  food: RICE,
  portion: plate(1),
  mention: 'arroz',
  quantityAssumed: true,
  doubtful: false,
  nutrients: { kcal: 260, proteinG: 5.4, carbsG: 56, fatG: 0.6, fiberG: 0.8 },
};
const breadItem: VoiceFoodItem = {
  ...riceItem,
  food: { ...RICE, id: '00000000-0000-4000-8000-000000000601', name: 'Pan' },
  mention: 'pan',
};

const dinner: VoiceOperation = {
  kind: 'log_meal_items',
  mention: 'he cenado arroz y pan',
  localDate: TODAY,
  mealType: 'dinner',
  items: [riceItem, breadItem],
};

const rowsOf = (...ops: VoiceOperation[]): VoiceRow[] => ops.map((op, i) => ({ key: `r${i}`, op }));

const ok = <T>(result: { ok: true; value: T } | { ok: false }): T => {
  if (!result.ok) throw new Error('expected ok');
  return result.value;
};

describe('editVoiceFoodItem: a food of a command with the portion chosen (spec 021 AC15, D9)', () => {
  it('computes the snapshot again, and the quantity is no longer assumed', () => {
    const edited = ok(editVoiceFoodItem(riceItem, plate(1.5)));
    expect(edited.portion).toEqual(plate(1.5));
    expect(edited.nutrients.kcal).toBe(390);
    expect(edited.nutrients.proteinG).toBeCloseTo(8.1);
    expect(edited.quantityAssumed).toBe(false);
    expect(edited.doubtful).toBe(false);
    expect(edited.mention).toBe('arroz');
  });

  it('keeps «Revisa» on an implausible portion (D14)', () => {
    const edited = ok(editVoiceFoodItem(riceItem, { kind: 'grams', grams: 1500 }));
    expect(edited.doubtful).toBe(true);
  });

  it('refuses a portion above 2000 g, never clamped (AC14)', () => {
    expect(editVoiceFoodItem(riceItem, plate(10.5))).toEqual({ ok: false, reason: 'out_of_range' });
  });
});

describe('editVoiceMealItem: "Editar" on a food of a meal (AC15)', () => {
  it('changes the portion in place, with the same row and the other foods', () => {
    const rows = rowsOf(dinner);
    const next = ok(
      editVoiceMealItem(
        rows,
        { key: 'r0', index: 0, portion: plate(2), mealType: 'dinner' },
        'new',
      ),
    );
    expect(next).toHaveLength(1);
    expect(next[0]!.key).toBe('r0');
    const op = next[0]!.op as Extract<VoiceOperation, { kind: 'log_meal_items' }>;
    expect(op.items.map((i) => i.mention)).toEqual(['arroz', 'pan']);
    expect(op.items[0]!.nutrients.kcal).toBe(520);
    expect(op.items[1]).toBe(breadItem);
  });

  it('moves a food to another meal of the same day, as a new line right after its own', () => {
    const later: VoiceOperation = { ...dinner, mealType: 'afternoon_snack', items: [breadItem] };
    const rows = rowsOf(dinner, later);
    const next = ok(
      editVoiceMealItem(rows, { key: 'r0', index: 1, portion: plate(1), mealType: 'lunch' }, 'new'),
    );
    expect(next.map((r) => r.key)).toEqual(['r0', 'new', 'r1']);
    const kept = next[0]!.op as Extract<VoiceOperation, { kind: 'log_meal_items' }>;
    expect(kept.items.map((i) => i.mention)).toEqual(['arroz']);
    expect(next[1]!.op).toMatchObject({
      kind: 'log_meal_items',
      mention: 'pan',
      localDate: TODAY,
      mealType: 'lunch',
    });
  });

  it('joins a line of that meal on the same day, and a meal left without foods goes', () => {
    const lunch: VoiceOperation = { ...dinner, mealType: 'lunch', items: [breadItem] };
    const onlyRice: VoiceOperation = { ...dinner, items: [riceItem] };
    const next = ok(
      editVoiceMealItem(
        rowsOf(onlyRice, lunch),
        { key: 'r0', index: 0, portion: plate(1), mealType: 'lunch' },
        'new',
      ),
    );
    expect(next.map((r) => r.key)).toEqual(['r1']);
    const joined = next[0]!.op as Extract<VoiceOperation, { kind: 'log_meal_items' }>;
    expect(joined.items.map((i) => i.mention)).toEqual(['pan', 'arroz']);
  });

  it('never joins a planned meal to a logged one, nor another day', () => {
    const planned: VoiceOperation = { ...dinner, kind: 'plan_meal_items', mealType: 'lunch' };
    const yesterday: VoiceOperation = { ...dinner, localDate: '2026-11-24', mealType: 'lunch' };
    const next = ok(
      editVoiceMealItem(
        rowsOf(dinner, planned, yesterday),
        { key: 'r0', index: 0, portion: plate(1), mealType: 'lunch' },
        'new',
      ),
    );
    expect(next.map((r) => r.key)).toEqual(['r0', 'new', 'r1', 'r2']);
  });

  it('changes nothing for a line that is not a meal, or a food that is not there', () => {
    const rows = rowsOf(dinner);
    const edit = { key: 'r0', index: 5, portion: plate(1), mealType: 'dinner' as const };
    expect(editVoiceMealItem(rows, edit, 'new')).toEqual({
      ok: false,
      reason: 'nothing_to_change',
    });
    expect(editVoiceMealItem(rows, { ...edit, key: 'nope', index: 0 }, 'new').ok).toBe(false);
  });

  it('refuses a portion above 2000 g', () => {
    const edit = { key: 'r0', index: 0, portion: plate(10.5), mealType: 'dinner' as const };
    expect(editVoiceMealItem(rowsOf(dinner), edit, 'new')).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
  });
});

describe('editVoiceMealChange: "Editar" on a change of a logged or planned item (AC9, AC15)', () => {
  const item = loggedItem({ servingId: SERVING, servings: 1, grams: 200, mealType: 'dinner' });
  const change: Extract<VoiceOperation, { kind: 'edit_meal_item' }> = {
    kind: 'edit_meal_item',
    mention: 'el arroz de la cena a la comida',
    before: item,
    food: RICE,
    doubtful: false,
    after: { localDate: TODAY, mealType: 'lunch', portion: null, nutrients: item.nutrients },
  };

  it("starts from the new portion, or the item's own", () => {
    expect(voiceMealChangePortion(change)).toEqual(plate(1));
    expect(
      voiceMealChangePortion({ ...change, after: { ...change.after, portion: plate(2) } }),
    ).toEqual(plate(2));
  });

  it('a new portion gets its snapshot from the food', () => {
    const next = ok(editVoiceMealChange(change, { portion: plate(1.5), mealType: 'lunch' }));
    expect(next.after).toMatchObject({ mealType: 'lunch', portion: plate(1.5), localDate: TODAY });
    expect(next.after.nutrients.kcal).toBe(390);
    expect(next.doubtful).toBe(false);
    expect(
      ok(
        editVoiceMealChange(change, { portion: { kind: 'grams', grams: 1500 }, mealType: 'lunch' }),
      ).doubtful,
    ).toBe(true);
  });

  it("the item's own portion keeps its snapshot, and only the meal changes", () => {
    const moved = { ...change, after: { ...change.after, portion: plate(2) } };
    const next = ok(editVoiceMealChange(moved, { portion: plate(1), mealType: 'afternoon_snack' }));
    expect(next.after).toEqual({
      localDate: TODAY,
      mealType: 'afternoon_snack',
      portion: null,
      nutrients: item.nutrients,
    });
  });

  it('an item put back as it was changes nothing', () => {
    expect(editVoiceMealChange(change, { portion: plate(1), mealType: 'dinner' })).toEqual({
      ok: false,
      reason: 'nothing_to_change',
    });
  });

  it('a planned item in grams, and a quick add that only moves', () => {
    const planned: Extract<VoiceOperation, { kind: 'edit_planned_meal' }> = {
      kind: 'edit_planned_meal',
      mention: 'la cena del jueves',
      before: plannedItem(),
      food: RICE,
      doubtful: false,
      after: {
        localDate: '2026-11-27',
        mealType: 'dinner',
        portion: { kind: 'grams', grams: 300 },
        nutrients: { kcal: 390, proteinG: 8.1, carbsG: 84, fatG: 0.9, fiberG: 1.2 },
      },
    };
    expect(voiceMealChangePortion(planned)).toEqual({ kind: 'grams', grams: 300 });
    const back = editVoiceMealChange(planned, {
      portion: { kind: 'grams', grams: 200 },
      mealType: 'dinner',
    });
    expect(back).toEqual({ ok: false, reason: 'nothing_to_change' });

    const quick = loggedItem({
      foodId: null,
      servingId: null,
      servings: null,
      grams: null,
      inputMethod: 'quick_add',
    });
    const quickChange = { ...change, before: quick, food: null };
    expect(
      ok(editVoiceMealChange(quickChange, { portion: null, mealType: 'breakfast' })).after,
    ).toMatchObject({
      mealType: 'breakfast',
      portion: null,
    });
    expect(editVoiceMealChange(quickChange, { portion: plate(1), mealType: 'breakfast' })).toEqual({
      ok: false,
      reason: 'rules',
    });
  });

  it('refuses a portion above 2000 g', () => {
    expect(editVoiceMealChange(change, { portion: plate(10.5), mealType: 'lunch' })).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
  });
});

describe('editVoiceWorkoutChange: the day, minutes and effort of a logged session (AC9, D24)', () => {
  const padel = workout({
    kind: 'sport',
    activity: 'padel',
    minutes: 60,
    sessionRpe: null,
    localDate: '2026-11-24',
  });
  const change: Extract<VoiceOperation, { kind: 'edit_activity' }> = {
    kind: 'edit_activity',
    mention: 'el pádel fue de 90 minutos',
    before: padel,
    after: { localDate: '2026-11-24', minutes: 90, sessionRpe: null },
  };

  it('offers today and the 7 days before, newest first', () => {
    expect(voiceChangeDays(TODAY)).toEqual([
      '2026-11-25',
      '2026-11-24',
      '2026-11-23',
      '2026-11-22',
      '2026-11-21',
      '2026-11-20',
      '2026-11-19',
      '2026-11-18',
    ]);
  });

  it('takes the new day, minutes and effort', () => {
    const next = ok(
      editVoiceWorkoutChange(change, { localDate: TODAY, minutes: 75, sessionRpe: 7 }, TODAY),
    );
    expect(next).toEqual({ ...change, after: { localDate: TODAY, minutes: 75, sessionRpe: 7 } });
  });

  it('a session put back as it was changes nothing', () => {
    expect(
      editVoiceWorkoutChange(
        change,
        { localDate: '2026-11-24', minutes: 60, sessionRpe: null },
        TODAY,
      ),
    ).toEqual({ ok: false, reason: 'nothing_to_change' });
  });

  it('refuses minutes or an effort out of range and a day out of reach, never clamped', () => {
    const at = (after: Partial<typeof change.after>) =>
      editVoiceWorkoutChange(change, { ...change.after, ...after }, TODAY);
    expect(at({ minutes: 0 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ minutes: 1000 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ minutes: 45.5 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ sessionRpe: 11 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ localDate: '2026-11-17' })).toEqual({ ok: false, reason: 'day_out_of_range' });
    expect(at({ localDate: '2026-11-26' })).toEqual({ ok: false, reason: 'day_out_of_range' });
  });
});

describe('voiceRecipeFromForm: the recipe form opened from the summary (AC8, AC15, D9)', () => {
  const recipe: Extract<VoiceOperation, { kind: 'create_recipe' }> = {
    kind: 'create_recipe',
    mention: 'receta de arroz para 2',
    name: 'Arroz',
    unit: 'g',
    servings: 2,
    servingsAssumed: true,
    totalQuantity: null,
    ingredients: [riceItem],
    perServing: { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3, fiberG: 0.4 },
    problems: [],
    confirmations: [],
  };
  const form = (over: Partial<Parameters<typeof voiceRecipeFromForm>[1]> = {}) => ({
    name: 'Arroz',
    unit: 'g' as const,
    servings: 2,
    totalQuantity: null,
    ingredients: [{ food: RICE, portion: plate(1), from: 0 }],
    ...over,
  });

  it('keeps an ingredient as it was and computes one serving again', () => {
    const next = ok(voiceRecipeFromForm(recipe, form({ servings: 4, name: '  Arroz blanco ' })));
    expect(next.ingredients[0]).toBe(riceItem);
    expect(next.perServing.kcal).toBe(65);
    expect(next).toMatchObject({
      kind: 'create_recipe',
      mention: 'receta de arroz para 2',
      name: 'Arroz blanco',
      servings: 4,
      servingsAssumed: false,
      problems: [],
      confirmations: [],
    });
  });

  it('a changed portion keeps the words said; a food added names itself', () => {
    const next = ok(
      voiceRecipeFromForm(
        recipe,
        form({
          ingredients: [
            { food: RICE, portion: plate(2), from: 0 },
            { food: breadItem.food, portion: { kind: 'grams', grams: 1500 }, from: null },
          ],
        }),
      ),
    );
    expect(next.ingredients[0]).toMatchObject({
      mention: 'arroz',
      quantityAssumed: false,
      nutrients: expect.objectContaining({ kcal: 520 }),
    });
    expect(next.ingredients[1]).toMatchObject({
      mention: 'Pan',
      quantityAssumed: false,
      doubtful: true,
    });
  });

  it('asks again what the new values ask (spec 020 AC12)', () => {
    const next = ok(voiceRecipeFromForm(recipe, form({ totalQuantity: 50 })));
    expect(next.totalQuantity).toBe(50);
    expect(next.confirmations).toEqual(['total_quantity']);
    expect(ok(voiceRecipeFromForm(recipe, form({ unit: 'ml' }))).unit).toBe('ml');
  });

  it('refuses what the recipe form refuses, never clamped', () => {
    const asRecipe = { ...RICE, recipe: { servings: 2, ingredients: 2, totalQuantity: null } };
    expect(
      voiceRecipeFromForm(
        recipe,
        form({ ingredients: [{ food: asRecipe, portion: plate(1), from: null }] }),
      ),
    ).toEqual({ ok: false, reason: 'rules' });
    expect(voiceRecipeFromForm(recipe, form({ ingredients: [] }))).toEqual({
      ok: false,
      reason: 'missing_values',
    });
    expect(voiceRecipeFromForm(recipe, form({ name: '  ' }))).toEqual({
      ok: false,
      reason: 'missing_values',
    });
    for (const over of [{ servings: 0 }, { servings: 21 }, { totalQuantity: 0 }]) {
      expect(voiceRecipeFromForm(recipe, form(over))).toEqual({
        ok: false,
        reason: 'out_of_range',
      });
    }
    expect(
      voiceRecipeFromForm(
        recipe,
        form({ ingredients: [{ food: RICE, portion: plate(10.5), from: 0 }] }),
      ),
    ).toEqual({ ok: false, reason: 'out_of_range' });
  });
});

describe('voicePlannedSession and voicePlanFromSheet: the plan sheet opened from the summary (AC6, D9)', () => {
  const RECORDED_AT = '2026-11-25T10:00:00.000Z';
  const ID = '00000000-0000-4000-8000-000000009999';
  const legs: Extract<VoiceOperation, { kind: 'plan_workout' }> = {
    kind: 'plan_workout',
    mention: 'el jueves rutina A',
    localDate: '2026-11-26',
    startMinute: null,
    name: SESSION_A.name,
    minutes: null,
    programSessionId: SESSION_A.id,
    repeatWorkoutId: null,
  };
  const padel: Extract<VoiceOperation, { kind: 'plan_activity' }> = {
    kind: 'plan_activity',
    mention: 'el sábado pádel a las 11',
    localDate: '2026-11-28',
    startMinute: 660,
    activityKind: 'sport',
    activity: 'padel',
    name: null,
    minutes: 90,
    isMatch: true,
  };

  it('opens the sheet with the session the command plans', () => {
    expect(voicePlannedSession(legs, ID, RECORDED_AT)).toEqual({
      id: ID,
      localDate: '2026-11-26',
      startMinute: null,
      kind: 'gym',
      activity: null,
      name: SESSION_A.name,
      minutes: null,
      isMatch: false,
      programSessionId: SESSION_A.id,
      repeatWorkoutId: null,
      recordedAt: RECORDED_AT,
    });
    expect(voicePlannedSession(padel, ID, RECORDED_AT)).toMatchObject({
      kind: 'sport',
      activity: 'padel',
      minutes: 90,
      isMatch: true,
      startMinute: 660,
    });
  });

  it('gives back what the sheet planned, a session or an activity, with the words said', () => {
    const moved = {
      ...voicePlannedSession(legs, ID, RECORDED_AT),
      localDate: '2026-11-27',
      startMinute: 1080,
      minutes: 50,
    };
    expect(ok(voicePlanFromSheet(legs, moved, TODAY))).toEqual({
      ...legs,
      localDate: '2026-11-27',
      startMinute: 1080,
      minutes: 50,
    });
    const nowPadel = voicePlannedSession(padel, ID, RECORDED_AT);
    expect(ok(voicePlanFromSheet(legs, nowPadel, TODAY))).toEqual({
      ...padel,
      mention: legs.mention,
    });
    expect(ok(voicePlanFromSheet(padel, moved, TODAY))).toMatchObject({
      kind: 'plan_workout',
      mention: padel.mention,
      programSessionId: SESSION_A.id,
    });
  });

  it('a planned session changed by voice keeps what it is: only its day, time and minutes', () => {
    const before = plannedSession({ localDate: '2026-11-27' });
    const change: Extract<VoiceOperation, { kind: 'edit_planned_workout' }> = {
      kind: 'edit_planned_workout',
      mention: 'pasa la pierna al jueves',
      before,
      after: { localDate: '2026-11-26', startMinute: before.startMinute, minutes: before.minutes },
    };
    const start = voicePlannedSession(change, ID, RECORDED_AT);
    expect(start).toEqual({ ...before, localDate: '2026-11-26' });
    expect(
      ok(
        voicePlanFromSheet(
          change,
          { ...start, localDate: '2026-11-28', startMinute: 600, minutes: 45 },
          TODAY,
        ),
      ),
    ).toEqual({ ...change, after: { localDate: '2026-11-28', startMinute: 600, minutes: 45 } });
    expect(voicePlanFromSheet(change, before, TODAY)).toEqual({
      ok: false,
      reason: 'nothing_to_change',
    });
  });

  it('refuses a day outside the plan, and minutes out of range', () => {
    const row = voicePlannedSession(padel, ID, RECORDED_AT);
    expect(voicePlanFromSheet(padel, { ...row, localDate: '2026-11-24' }, TODAY)).toEqual({
      ok: false,
      reason: 'day_out_of_range',
    });
    expect(voicePlanFromSheet(padel, { ...row, localDate: '2027-02-01' }, TODAY)).toEqual({
      ok: false,
      reason: 'day_out_of_range',
    });
    expect(voicePlanFromSheet(padel, { ...row, minutes: 2 }, TODAY)).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
    expect(voicePlanFromSheet(padel, { ...row, minutes: null }, TODAY)).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
  });
});

describe('voiceActivityFromSheet: the activity sheet opened from the summary (AC7, D9)', () => {
  const run: Extract<VoiceOperation, { kind: 'log_activity' }> = {
    kind: 'log_activity',
    mention: 'he corrido',
    localDate: TODAY,
    startTime: '07:30',
    activityKind: 'cardio',
    activity: 'running',
    name: null,
    minutes: 45,
    minutesAssumed: true,
    sessionRpe: null,
  };

  it('takes the type, day, minutes and effort; the minutes are no longer assumed', () => {
    const next = ok(
      voiceActivityFromSheet(
        run,
        {
          activityKind: 'sport',
          activity: 'padel',
          name: null,
          localDate: '2026-11-24',
          minutes: 60,
          sessionRpe: 6,
        },
        TODAY,
      ),
    );
    expect(next).toEqual({
      ...run,
      activityKind: 'sport',
      activity: 'padel',
      localDate: '2026-11-24',
      minutes: 60,
      minutesAssumed: false,
      sessionRpe: 6,
    });
  });

  it('refuses a day beyond the 6 days back, and minutes or effort out of range', () => {
    const values = {
      activityKind: 'cardio' as const,
      activity: 'running' as const,
      name: null,
      localDate: TODAY,
      minutes: 45,
      sessionRpe: null,
    };
    expect(voiceActivityFromSheet(run, { ...values, localDate: '2026-11-18' }, TODAY)).toEqual({
      ok: false,
      reason: 'day_out_of_range',
    });
    expect(voiceActivityFromSheet(run, { ...values, minutes: 4 }, TODAY)).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
    expect(voiceActivityFromSheet(run, { ...values, sessionRpe: 0 }, TODAY)).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
  });
});

describe('voiceWorkoutSession and voiceWorkoutFromSession: the session editor opened from the summary (AC7, AC15, D9)', () => {
  const exerciseOf = (n: number, nameEs: string, tracking: ExerciseTracking): Exercise => ({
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
  });
  const BENCH = exerciseOf(501, 'Press de banca', 'weight_reps');
  const PLANK = exerciseOf(502, 'Plancha', 'duration');
  const ROW = exerciseOf(503, 'Remo con barra', 'weight_reps');
  const set = (values: Partial<SetValues>) => ({
    values: { reps: null, weightKg: null, durationS: null, distanceM: null, ...values },
    clamped: false,
  });
  const gym: GymOp = {
    kind: 'log_workout',
    mention: 'he hecho banca y plancha',
    localDate: '2026-11-24',
    startTime: null,
    name: 'Rutina A',
    programSessionId: SESSION_A.id,
    minutes: 50,
    minutesAssumed: false,
    sessionRpe: 7,
    exercises: [
      {
        exercise: BENCH,
        mention: 'banca',
        sets: [set({ reps: 10, weightKg: 60 }), set({ reps: 8, weightKg: 60 })],
      },
      { exercise: PLANK, mention: 'plancha', sets: [set({ durationS: 60 })] },
    ],
    doubtful: false,
  };
  const STARTED = '2026-11-24T17:00:00.000Z';
  const open = (op: GymOp = gym) =>
    voiceWorkoutSession(op, {
      id: uuid(900),
      startedAt: STARTED,
      stats: new Map(),
      newId: idSequence(),
      locale: 'es',
    });
  const finish = { minutes: 50, sessionRpe: 7, name: 'Rutina A', startTime: null };
  const input = {
    today: TODAY,
    exercises: new Map([[ROW.id, ROW]]),
    heaviestKg: new Map<string, number>(),
  };

  it('opens a past session of the sentence shortcut with every set said completed', () => {
    const session = open();
    expect(session).toMatchObject({
      id: uuid(900),
      mode: 'manual',
      inputMethod: 'text',
      localDate: '2026-11-24',
      startedAt: STARTED,
      name: 'Rutina A',
      programSessionId: SESSION_A.id,
      minutes: 50,
      sessionRpe: 7,
      rest: null,
    });
    expect(session.exercises.map((e) => [e.exerciseId, e.label, e.tracking])).toEqual([
      [BENCH.id, 'Press de banca', 'weight_reps'],
      [PLANK.id, 'Plancha', 'duration'],
    ]);
    expect(session.exercises[0]!.sets).toMatchObject([
      { values: { reps: 10, weightKg: 60 }, completedAt: STARTED, restS: null },
      { values: { reps: 8, weightKg: 60 }, completedAt: STARTED, restS: null },
    ]);
    expect(session.exercises[1]!.sets[0]!.values).toEqual({
      reps: null,
      weightKg: null,
      durationS: 60,
      distanceM: null,
    });
  });

  it('gives the line back as it was when nothing changed, the minutes chosen', () => {
    expect(ok(voiceWorkoutFromSession(gym, open(), finish, input))).toEqual(gym);
  });

  it('takes the sets changed, leaves out those not ✓ and the cards without one, as "Terminar"', () => {
    let session = open();
    const [bench, plank] = session.exercises;
    session = sessionReducer(session, {
      type: 'updateSet',
      uid: bench!.uid,
      setId: bench!.sets[0]!.id,
      values: { weightKg: 62.5 },
    });
    session = sessionReducer(session, {
      type: 'uncompleteSet',
      uid: bench!.uid,
      setId: bench!.sets[1]!.id,
    });
    session = sessionReducer(session, { type: 'removeExercise', uid: plank!.uid });
    const added = {
      ...newLiveExercise({
        exercise: { id: ROW.id, label: 'Remo con barra', tracking: 'weight_reps' },
        stats: null,
        newId: idSequence(9500),
      }),
    };
    session = sessionReducer(session, { type: 'addExercises', exercises: [added] });
    session = sessionReducer(session, {
      type: 'updateSet',
      uid: added.uid,
      setId: added.sets[0]!.id,
      values: { reps: 12, weightKg: 40 },
    });
    session = sessionReducer(session, {
      type: 'completeSet',
      uid: added.uid,
      setId: added.sets[0]!.id,
      at: STARTED,
    });
    const next = ok(voiceWorkoutFromSession(gym, session, finish, input));
    expect(next.exercises).toEqual([
      { exercise: BENCH, mention: 'banca', sets: [set({ reps: 10, weightKg: 62.5 })] },
      { exercise: ROW, mention: 'Remo con barra', sets: [set({ reps: 12, weightKg: 40 })] },
    ]);
  });

  it('takes the day, time, minutes, effort and name of the editor', () => {
    let session = open();
    session = sessionReducer(session, {
      type: 'setStart',
      localDate: '2026-11-22',
      startedAt: '2026-11-22T08:00:00.000Z',
    });
    const next = ok(
      voiceWorkoutFromSession(
        gym,
        session,
        { minutes: 65, sessionRpe: null, name: '  ', startTime: '09:00' },
        input,
      ),
    );
    expect(next).toMatchObject({
      localDate: '2026-11-22',
      startTime: '09:00',
      minutes: 65,
      minutesAssumed: false,
      sessionRpe: null,
      name: null,
      programSessionId: SESSION_A.id,
    });
  });

  it('keeps an estimate left as shown «estimada», computed again from the sets kept (D12)', () => {
    const assumed: GymOp = { ...gym, minutes: 12, minutesAssumed: true };
    let session = open(assumed);
    const bench = session.exercises[0]!;
    session = sessionReducer(session, {
      type: 'uncompleteSet',
      uid: bench.uid,
      setId: bench.sets[1]!.id,
    });
    // Warm-up 5 + ⌈(45 s + 90 s) + (60 s + 90 s)⌉ = 10 minutes.
    const shown = voiceWorkoutMinutes(assumed, session);
    expect(shown).toBe(10);
    expect(voiceWorkoutMinutes(gym, session)).toBe(50);
    expect(
      ok(voiceWorkoutFromSession(assumed, session, { ...finish, minutes: shown }, input)),
    ).toMatchObject({ minutes: 10, minutesAssumed: true });
    expect(
      ok(voiceWorkoutFromSession(assumed, session, { ...finish, minutes: 40 }, input)),
    ).toMatchObject({ minutes: 40, minutesAssumed: false });
  });

  it('marks «Revisa» on a weight more than 50 % above the best (D14)', () => {
    let session = open();
    const bench = session.exercises[0]!;
    const heavy = { ...input, heaviestKg: new Map([[BENCH.id, 30]]) };
    expect(ok(voiceWorkoutFromSession(gym, session, finish, heavy)).doubtful).toBe(true);
    session = sessionReducer(session, {
      type: 'updateSet',
      uid: bench.uid,
      setId: bench.sets[0]!.id,
      values: { weightKg: 45 },
    });
    session = sessionReducer(session, {
      type: 'updateSet',
      uid: bench.uid,
      setId: bench.sets[1]!.id,
      values: { weightKg: 45 },
    });
    expect(ok(voiceWorkoutFromSession(gym, session, finish, heavy)).doubtful).toBe(false);
  });

  it('refuses no set ✓, a day beyond the 6 days back and values out of range, never clamped', () => {
    const session = open();
    const bench = session.exercises[0]!;
    const none = session.exercises.reduce(
      (s, e) =>
        e.sets.reduce(
          (t, x) => sessionReducer(t, { type: 'uncompleteSet', uid: e.uid, setId: x.id }),
          s,
        ),
      session,
    );
    expect(voiceWorkoutFromSession(gym, none, finish, input)).toEqual({
      ok: false,
      reason: 'missing_values',
    });
    const old = sessionReducer(session, {
      type: 'setStart',
      localDate: '2026-11-18',
      startedAt: '2026-11-18T08:00:00.000Z',
    });
    expect(voiceWorkoutFromSession(gym, old, finish, input)).toEqual({
      ok: false,
      reason: 'day_out_of_range',
    });
    const heavy = sessionReducer(session, {
      type: 'updateSet',
      uid: bench.uid,
      setId: bench.sets[0]!.id,
      values: { weightKg: 600 },
    });
    expect(voiceWorkoutFromSession(gym, heavy, finish, input)).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
    for (const bad of [
      { minutes: 0 },
      { minutes: 601 },
      { sessionRpe: 11 },
      { startTime: '25:00' },
    ]) {
      expect(voiceWorkoutFromSession(gym, session, { ...finish, ...bad }, input)).toEqual({
        ok: false,
        reason: 'out_of_range',
      });
    }
  });

  it('refuses an exercise it cannot find in the catalog', () => {
    const session = open();
    const unknown = sessionReducer(session, {
      type: 'replaceExercise',
      uid: session.exercises[0]!.uid,
      exercise: { id: uuid(599), label: 'Nuevo', tracking: 'weight_reps' },
      stats: null,
    });
    expect(voiceWorkoutFromSession(gym, unknown, finish, input)).toEqual({
      ok: false,
      reason: 'missing_values',
    });
  });
});
