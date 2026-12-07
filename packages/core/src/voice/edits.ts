/**
 * "Editar" on a line of a command's summary (spec 021 AC15, D9): the portion sheet, or the day,
 * minutes and effort of a logged session, give back the operation with every value computed again
 * here, never clamped (AC14). Nothing is written until "Confirmar".
 */
import {
  FOOD_LOG_LIMITS,
  RECIPE_LIMITS,
  SetValuesSchema,
  VOICE_COMMAND_LIMITS,
  WORKOUT_LIMITS,
  WeekRequestSchema,
  type Exercise,
  type ExerciseStats,
  type Food,
  type ActivityKindForLog,
  type ActivityType,
  type Locale,
  type MealType,
  type PlannedWorkout,
  type Portion,
  type QuantityUnit,
  type VoiceDropReason,
  type VoiceFoodItem,
  type VoiceOperation,
  type VoiceProgram,
  type VoiceWeek,
  type WorkoutDraftExercise,
} from '@pt/contracts';
import { lastDays } from '../dates';
import { itemPortion } from '../food/item-request';
import { implausiblePortion } from '../food/meal-draft';
import { portionPreview } from '../food/portion';
import { checkRecipe } from '../food/recipe';
import { canPlan } from '../plan/horizon';
import { plannedSessionFor, type PlanSessionChoice } from '../plan/items';
import { canSaveProgram } from '../training/program';
import { newLiveExercise, startSession, type LiveSession } from '../training/session';
import { setForTracking, setMatchesTracking } from '../training/sets';
import { labelFor } from '../training/write';
import { parseClockTime } from './command';
import { sameTrainingLoad, weekToRequest } from '../week/typical';
import { voiceRoutineChanges, voiceWeekChanges } from './editor-diff';
import { estimatedWorkoutMinutes, voiceRecipeNutrition, workoutWeightJump } from './operations';

/** A line of the summary: an operation with a local key (it has no id until it is written). */
export interface VoiceRow {
  key: string;
  op: VoiceOperation;
}

export type VoiceEditResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: Extract<
        VoiceDropReason,
        'out_of_range' | 'day_out_of_range' | 'nothing_to_change' | 'rules' | 'missing_values'
      >;
    };

const ok = <T>(value: T): VoiceEditResult<T> => ({ ok: true, value });
const fail = <T>(
  reason: Extract<VoiceEditResult<T>, { ok: false }>['reason'],
): VoiceEditResult<T> => ({
  ok: false,
  reason,
});

/** The snapshot of a portion, refused above 2000 g or ml (a serving times its count included). */
function snapshot(food: VoiceFoodItem['food'], portion: Portion) {
  const preview = portionPreview(food, portion);
  return preview && preview.grams <= FOOD_LOG_LIMITS.gramsMax ? preview.nutrients : null;
}

/**
 * A food of a command with the portion chosen on the portion sheet: the snapshot computed again, the
 * quantity no longer assumed (the user chose it), and «Revisa» kept on an implausible portion (D14).
 */
export function editVoiceFoodItem(
  item: VoiceFoodItem,
  portion: Portion,
): VoiceEditResult<VoiceFoodItem> {
  const nutrients = snapshot(item.food, portion);
  if (!nutrients) return fail('out_of_range');
  return ok({
    ...item,
    portion,
    quantityAssumed: false,
    doubtful: implausiblePortion(item.food, portion),
    nutrients,
  });
}

type MealOp = Extract<VoiceOperation, { kind: 'log_meal_items' | 'plan_meal_items' }>;

const isMeal = (op: VoiceOperation): op is MealOp =>
  op.kind === 'log_meal_items' || op.kind === 'plan_meal_items';

/**
 * "Editar" on one food of a meal: its new portion in place, or, with another meal chosen, the food
 * moves to that meal of the same day: into its line when the summary has one, else into a new line
 * (`newKey`) right after its own. A meal left without foods goes.
 */
export function editVoiceMealItem(
  rows: readonly VoiceRow[],
  edit: { key: string; index: number; portion: Portion; mealType: MealType },
  newKey: string,
): VoiceEditResult<VoiceRow[]> {
  const at = rows.findIndex((row) => row.key === edit.key);
  const op = rows[at]?.op;
  const item = op && isMeal(op) ? op.items[edit.index] : undefined;
  if (!op || !isMeal(op) || !item) return fail('nothing_to_change');
  const edited = editVoiceFoodItem(item, edit.portion);
  if (!edited.ok) return edited;

  if (edit.mealType === op.mealType) {
    const items = op.items.map((it, i) => (i === edit.index ? edited.value : it));
    return ok(rows.map((row, i) => (i === at ? { key: row.key, op: { ...op, items } } : row)));
  }

  const rest = op.items.filter((_, i) => i !== edit.index);
  const joins = rows.findIndex(
    ({ op: other }) =>
      other.kind === op.kind &&
      isMeal(other) &&
      other.localDate === op.localDate &&
      other.mealType === edit.mealType,
  );
  const next: VoiceRow[] = rows.flatMap((row, i): VoiceRow[] => {
    if (i === joins && isMeal(row.op)) {
      return [{ key: row.key, op: { ...row.op, items: [...row.op.items, edited.value] } }];
    }
    if (i !== at) return [row];
    const kept: VoiceRow[] = rest.length > 0 ? [{ key: row.key, op: { ...op, items: rest } }] : [];
    if (joins !== -1) return kept;
    const moved: MealOp = {
      ...op,
      mention: item.mention,
      mealType: edit.mealType,
      items: [edited.value],
    };
    return [...kept, { key: newKey, op: moved }];
  });
  return ok(next);
}

type MealChangeOp = Extract<VoiceOperation, { kind: 'edit_meal_item' | 'edit_planned_meal' }>;

/** The portion the portion sheet starts from: the new one, or the item's own. */
export function voiceMealChangePortion(op: MealChangeOp): Portion | null {
  return op.after.portion ?? itemPortion(op.before);
}

const samePortion = (a: Portion, b: Portion, foodUnit: string) =>
  a.kind === 'serving'
    ? b.kind === 'serving' && a.servingId === b.servingId && a.servings === b.servings
    : b.kind === 'grams' && a.grams === b.grams && (a.unit ?? foodUnit) === (b.unit ?? foodUnit);

/**
 * "Editar" on a change of a logged or planned item: the portion and the meal chosen. The item's own
 * portion keeps its snapshot (the write keeps it too); a quick add, or a food that left the catalog,
 * has no portion to change. Put back as it was, the change changes nothing.
 */
export function editVoiceMealChange<T extends MealChangeOp>(
  op: T,
  edit: { portion: Portion | null; mealType: MealType },
): VoiceEditResult<T> {
  const own = itemPortion(op.before);
  let portion: Portion | null = null;
  let nutrients = op.before.nutrients;
  if (edit.portion !== null && !(own && op.food && samePortion(edit.portion, own, op.food.unit))) {
    if (!op.food) return fail('rules');
    const computed = snapshot(op.food, edit.portion);
    if (!computed) return fail('out_of_range');
    portion = edit.portion;
    nutrients = computed;
  }
  const after = { ...op.after, mealType: edit.mealType, portion, nutrients };
  if (
    after.localDate === op.before.localDate &&
    after.mealType === op.before.mealType &&
    portion === null
  ) {
    return fail('nothing_to_change');
  }
  return ok({
    ...op,
    doubtful: portion !== null && op.food !== null && implausiblePortion(op.food, portion),
    after,
  });
}

/** The days a logged session can move to by voice: today and the 7 days before, newest first. */
export function voiceChangeDays(today: string): string[] {
  return lastDays(today, VOICE_COMMAND_LIMITS.changeDaysBack + 1);
}

type WorkoutChangeOp = Extract<VoiceOperation, { kind: 'edit_workout' | 'edit_activity' }>;

const wholeIn = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

/**
 * "Editar" on a change of a logged session (D24): its day, minutes and effort, checked as the command
 * checks them. Put back as it was, the change changes nothing.
 */
export function editVoiceWorkoutChange<T extends WorkoutChangeOp>(
  op: T,
  after: T['after'],
  today: string,
): VoiceEditResult<T> {
  if (
    !wholeIn(after.minutes, WORKOUT_LIMITS.activityMinutesMin, WORKOUT_LIMITS.minutesMax) ||
    (after.sessionRpe !== null &&
      !wholeIn(after.sessionRpe, WORKOUT_LIMITS.rpeMin, WORKOUT_LIMITS.rpeMax))
  ) {
    return fail('out_of_range');
  }
  if (!voiceChangeDays(today).includes(after.localDate)) return fail('day_out_of_range');
  const { before } = op;
  if (
    after.localDate === before.localDate &&
    after.minutes === before.minutes &&
    after.sessionRpe === before.sessionRpe
  ) {
    return fail('nothing_to_change');
  }
  return ok({ ...op, after });
}

type RecipeOp = Extract<VoiceOperation, { kind: 'create_recipe' }>;

/** The recipe form's values (spec 020): each ingredient with the index it had in the summary. */
export interface VoiceRecipeForm {
  name: string;
  unit: QuantityUnit;
  servings: number;
  totalQuantity: number | null;
  /** `from`: the ingredient of the command it was; null for one picked in the form. */
  ingredients: readonly { food: Food; portion: Portion; from: number | null }[];
}

/**
 * The recipe form opened from the summary (AC8, D9) gives back the recipe of the command: an ingredient
 * left as it was stays as it was, a changed one keeps the words said, a new one is named by its food;
 * one serving, the blocking problems and the questions are computed again (spec 020 `checkRecipe`).
 */
export function voiceRecipeFromForm(
  previous: RecipeOp,
  form: VoiceRecipeForm,
): VoiceEditResult<RecipeOp> {
  const name = form.name.trim();
  if (!name || form.ingredients.length < RECIPE_LIMITS.ingredientsMin)
    return fail('missing_values');
  if (
    name.length > RECIPE_LIMITS.nameMax ||
    form.ingredients.length > RECIPE_LIMITS.ingredientsMax ||
    !wholeIn(form.servings, RECIPE_LIMITS.servingsMin, RECIPE_LIMITS.servingsMax) ||
    (form.totalQuantity !== null &&
      !(
        form.totalQuantity >= RECIPE_LIMITS.totalMin && form.totalQuantity <= RECIPE_LIMITS.totalMax
      ))
  ) {
    return fail('out_of_range');
  }
  const ingredients: VoiceFoodItem[] = [];
  for (const { food, portion, from } of form.ingredients) {
    // A recipe inside a recipe is out of spec 020's scope.
    if (food.recipe !== null) return fail('rules');
    const said = from === null ? undefined : previous.ingredients[from];
    if (said && said.food.id === food.id && samePortion(portion, said.portion, food.unit)) {
      ingredients.push(said);
      continue;
    }
    const nutrients = snapshot(food, portion);
    if (!nutrients) return fail('out_of_range');
    ingredients.push({
      food,
      portion,
      mention: said?.mention ?? food.name.slice(0, VOICE_COMMAND_LIMITS.mentionMax),
      quantityAssumed: false,
      doubtful: implausiblePortion(food, portion),
      nutrients,
    });
  }
  const values = {
    unit: form.unit,
    servings: form.servings,
    totalQuantity: form.totalQuantity,
    ingredients,
  };
  const computation = voiceRecipeNutrition(values);
  const check = checkRecipe(computation);
  return ok({
    ...previous,
    ...values,
    name,
    servingsAssumed: false,
    perServing: computation.perServing,
    problems: check.problems,
    confirmations: [
      ...(check.confirmTotal ? (['total_quantity'] as const) : []),
      ...(check.confirmOil ? (['oil'] as const) : []),
    ],
  });
}

type PlanOp = Extract<VoiceOperation, { kind: 'plan_workout' | 'plan_activity' }>;
type PlannedChangeOp = Extract<VoiceOperation, { kind: 'edit_planned_workout' }>;

/** What a session planned by a command is, as the plan sheet chooses it (spec 013 AC10). */
export function voicePlanChoice(op: PlanOp): PlanSessionChoice {
  if (op.kind === 'plan_activity') {
    return {
      type: 'activity',
      choice: { kind: op.activityKind, activity: op.activity, name: op.name },
      minutes: op.minutes,
      isMatch: op.isMatch,
    };
  }
  if (op.programSessionId !== null) {
    return { type: 'program', session: { id: op.programSessionId, name: op.name ?? '' } };
  }
  if (op.repeatWorkoutId !== null) {
    return { type: 'repeat', workout: { id: op.repeatWorkoutId, name: op.name } };
  }
  return { type: 'free', name: op.name };
}

/**
 * The planned session a line of the summary stands for: what the plan sheet opens with (D9), and what
 * "Confirmar" writes. A change keeps the session's own id and what it is.
 */
export function voicePlannedSession(
  op: PlanOp | PlannedChangeOp,
  id: string,
  recordedAt: string,
): PlannedWorkout {
  if (op.kind === 'edit_planned_workout') return { ...op.before, ...op.after };
  return plannedSessionFor(voicePlanChoice(op), {
    id,
    localDate: op.localDate,
    startMinute: op.startMinute,
    minutes: op.kind === 'plan_workout' ? op.minutes : null,
    recordedAt,
  });
}

/** A gym session's optional minutes, or an activity's minutes, within spec 009's limits. */
const plannedMinutesOk = (kind: PlannedWorkout['kind'], minutes: number | null) =>
  kind === 'gym'
    ? minutes === null || wholeIn(minutes, WORKOUT_LIMITS.minutesMin, WORKOUT_LIMITS.minutesMax)
    : minutes !== null &&
      wholeIn(minutes, WORKOUT_LIMITS.activityMinutesMin, WORKOUT_LIMITS.minutesMax);

/**
 * The plan sheet opened from the summary gives back the line (D9): a planned session or activity, which
 * may now be the other; a change of a planned session, only its day, time and minutes (it stays what
 * it is). The day must be within the plan (spec 013 AC1).
 */
export function voicePlanFromSheet(
  previous: PlanOp | PlannedChangeOp,
  row: PlannedWorkout,
  today: string,
): VoiceEditResult<PlanOp | PlannedChangeOp> {
  if (!canPlan(row.localDate, today)) return fail('day_out_of_range');
  if (previous.kind === 'edit_planned_workout') {
    const { before } = previous;
    if (!plannedMinutesOk(before.kind, row.minutes)) return fail('out_of_range');
    const after = { localDate: row.localDate, startMinute: row.startMinute, minutes: row.minutes };
    if (
      after.localDate === before.localDate &&
      after.startMinute === before.startMinute &&
      after.minutes === before.minutes
    ) {
      return fail('nothing_to_change');
    }
    return ok({ ...previous, after });
  }
  if (!plannedMinutesOk(row.kind, row.minutes)) return fail('out_of_range');
  const place = {
    mention: previous.mention,
    localDate: row.localDate,
    startMinute: row.startMinute,
  };
  if (row.kind === 'gym') {
    return ok({
      kind: 'plan_workout',
      ...place,
      name: row.name,
      minutes: row.minutes,
      programSessionId: row.programSessionId,
      repeatWorkoutId: row.repeatWorkoutId,
    });
  }
  return ok({
    kind: 'plan_activity',
    ...place,
    activityKind: row.kind,
    activity: row.activity,
    name: row.name,
    minutes: row.minutes!,
    isMatch: row.isMatch,
  });
}

/** The days an activity of a command can be logged on: today and the 6 days before, newest first. */
export function voiceWorkoutDays(today: string): string[] {
  return lastDays(today, WORKOUT_LIMITS.pastDaysUi + 1);
}

type ActivityOp = Extract<VoiceOperation, { kind: 'log_activity' }>;

/**
 * The activity sheet opened from the summary gives back the activity (D9): its type, day, minutes and
 * effort as chosen there, so the minutes are no longer assumed; the time said stays.
 */
export function voiceActivityFromSheet(
  previous: ActivityOp,
  values: {
    activityKind: ActivityKindForLog;
    activity: ActivityType | null;
    name: string | null;
    localDate: string;
    minutes: number;
    sessionRpe: number | null;
  },
  today: string,
): VoiceEditResult<ActivityOp> {
  if (!voiceWorkoutDays(today).includes(values.localDate)) return fail('day_out_of_range');
  if (
    !wholeIn(values.minutes, WORKOUT_LIMITS.activityMinutesMin, WORKOUT_LIMITS.minutesMax) ||
    (values.sessionRpe !== null &&
      !wholeIn(values.sessionRpe, WORKOUT_LIMITS.rpeMin, WORKOUT_LIMITS.rpeMax))
  ) {
    return fail('out_of_range');
  }
  return ok({ ...previous, ...values, minutesAssumed: false });
}

type GymOp = Extract<VoiceOperation, { kind: 'log_workout' }>;

/**
 * "Editar" on a gym workout of a command (D9, D26): the session editor of a past session in the `text`
 * input method, as a sentence draft opens it (spec 012), with every set said completed, so "Terminar"
 * keeps them all.
 */
export function voiceWorkoutSession(
  op: GymOp,
  input: {
    id: string;
    startedAt: string;
    stats: ReadonlyMap<string, ExerciseStats>;
    newId: () => string;
    locale: Locale;
  },
): LiveSession {
  return {
    ...startSession({
      id: input.id,
      localDate: op.localDate,
      startedAt: input.startedAt,
      mode: 'manual',
    }),
    inputMethod: 'text',
    programSessionId: op.programSessionId,
    name: op.name,
    minutes: op.minutes,
    sessionRpe: op.sessionRpe,
    exercises: op.exercises.map(({ exercise, sets }) => ({
      ...newLiveExercise({
        exercise: {
          id: exercise.id,
          label: labelFor(exercise, input.locale),
          tracking: exercise.tracking,
        },
        stats: input.stats.get(exercise.id) ?? null,
        newId: input.newId,
      }),
      sets: sets.map((set) => ({
        id: input.newId(),
        values: setForTracking(set.values, exercise.tracking),
        placeholder: null,
        completedAt: input.startedAt,
        restS: null,
      })),
    })),
  };
}

/** The sets ✓ of each card: a card without one is left out, as "Terminar" leaves it (spec 009 AC12). */
const completedCards = (session: LiveSession) =>
  session.exercises
    .map((card) => ({ card, sets: card.sets.filter((set) => set.completedAt !== null) }))
    .filter(({ sets }) => sets.length > 0);

/**
 * The minutes the finish sheet shows for a workout of a command: those said, or an estimate (D12)
 * computed again from the sets ✓, since the editor may have changed them.
 */
export function voiceWorkoutMinutes(previous: GymOp, session: LiveSession): number {
  return previous.minutesAssumed
    ? estimatedWorkoutMinutes(completedCards(session))
    : previous.minutes;
}

/**
 * The session editor gives back the workout of the command (D9, D26): the sets ✓ of each card,
 * checked as the command is (no clamping), the day, the time and what the finish sheet asked. An
 * estimate left as shown stays «estimada»; «Revisa» is computed again from the weights (D14).
 */
export function voiceWorkoutFromSession(
  previous: GymOp,
  session: LiveSession,
  finish: {
    minutes: number;
    sessionRpe: number | null;
    name: string | null;
    /** The time shown, or null when the command said none and the user left it. */
    startTime: string | null;
  },
  input: {
    today: string;
    /** The catalog and the user's own exercises, for a card added in the editor. */
    exercises: ReadonlyMap<string, Exercise>;
    heaviestKg: ReadonlyMap<string, number>;
  },
): VoiceEditResult<GymOp> {
  if (!voiceWorkoutDays(input.today).includes(session.localDate)) return fail('day_out_of_range');
  const exercises: WorkoutDraftExercise[] = [];
  for (const { card, sets } of completedCards(session)) {
    const said = previous.exercises.find((e) => e.exercise.id === card.exerciseId);
    const exercise = said?.exercise ?? input.exercises.get(card.exerciseId);
    if (!exercise) return fail('missing_values');
    const values = sets.map((set) => setForTracking(set.values, exercise.tracking));
    if (
      values.length > WORKOUT_LIMITS.setsPerExerciseMax ||
      values.some((v) => !SetValuesSchema.safeParse(v).success)
    ) {
      return fail('out_of_range');
    }
    if (values.some((v) => !setMatchesTracking(v, exercise.tracking))) {
      return fail('missing_values');
    }
    exercises.push({
      exercise,
      mention: said?.mention ?? exercise.nameEs,
      sets: values.map((v) => ({ values: v, clamped: false })),
    });
  }
  if (exercises.length === 0) return fail('missing_values');
  if (
    exercises.length > WORKOUT_LIMITS.exercisesPerSessionMax ||
    !wholeIn(finish.minutes, WORKOUT_LIMITS.minutesMin, WORKOUT_LIMITS.minutesMax) ||
    (finish.sessionRpe !== null &&
      !wholeIn(finish.sessionRpe, WORKOUT_LIMITS.rpeMin, WORKOUT_LIMITS.rpeMax)) ||
    (finish.startTime !== null && parseClockTime(finish.startTime) === null)
  ) {
    return fail('out_of_range');
  }
  return ok({
    ...previous,
    localDate: session.localDate,
    startTime: finish.startTime,
    name: finish.name?.trim().slice(0, WORKOUT_LIMITS.nameMax) || null,
    minutes: finish.minutes,
    minutesAssumed:
      previous.minutesAssumed && finish.minutes === estimatedWorkoutMinutes(exercises),
    sessionRpe: finish.sessionRpe,
    exercises,
    doubtful: workoutWeightJump(exercises, input.heaviestKg),
  });
}

type RoutineChangeOp = Extract<VoiceOperation, { kind: 'edit_routine' }>;

/**
 * The routine editor opened from the summary gives back the routine (D27): what "Guardar rutina"
 * would save, with the lines computed again from the routine saved now. One put back as it was
 * changes nothing; one the editor could not save is refused.
 */
export function voiceRoutineFromEditor(
  previous: RoutineChangeOp,
  edited: VoiceProgram,
): VoiceEditResult<RoutineChangeOp> {
  if (!canSaveProgram(edited)) return fail('rules');
  const changes = voiceRoutineChanges(previous.before, edited);
  const [first, ...rest] = changes;
  if (!first) return fail('nothing_to_change');
  return ok({ ...previous, after: edited, changes: [first, ...rest] });
}

type WeekChangeOp = Extract<VoiceOperation, { kind: 'edit_week' }>;

/**
 * "Mi semana" opened from the summary gives back the week (D27): what "Guardar" would save, with the
 * lines computed again from the week saved now and no target numbers (D25), only whether they will
 * change. A week left as the command made it keeps its line, numbers included; one that breaks the
 * rules of "Mi semana", or is the one saved, is refused.
 */
export function voiceWeekFromEditor(
  previous: WeekChangeOp,
  edited: VoiceWeek,
  today: string,
): VoiceEditResult<WeekChangeOp> {
  const request = weekToRequest({ ...edited, today });
  if (!WeekRequestSchema.safeParse(request).success) return fail('rules');
  const after: VoiceWeek = {
    workPattern: request.workPattern,
    workBlocks: request.workBlocks,
    dayStartMinute: request.dayStartMinute,
    plannedActivities: request.plannedActivities,
  };
  if (voiceWeekChanges(previous.after, after).length === 0) return ok(previous);
  const [first, ...rest] = voiceWeekChanges(previous.before, after, previous.changes);
  if (!first) return fail('nothing_to_change');
  return ok({
    ...previous,
    after,
    changes: [first, ...rest],
    targetsChange: !sameTrainingLoad(previous.before.plannedActivities, after.plannedActivities),
    targets: null,
  });
}
