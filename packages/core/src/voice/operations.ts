import {
  ACTIVITY_TYPES,
  FOOD_LOG_LIMITS,
  MEAL_DRAFT_LIMITS,
  PROGRAM_LIMITS,
  RECIPE_LIMITS,
  TRAINING_LIMITS,
  VOICE_COMMAND_LIMITS,
  WORKOUT_LIMITS,
  WeekRequestSchema,
  type ActivityDay,
  type ActivityKindForLog,
  type ActivityType,
  type Exercise,
  type ExerciseTracking,
  type Food,
  type Locale,
  type MealItem,
  type PlannedActivity,
  type PlannedMealItem,
  type PlannedWorkout,
  type Portion,
  type VoiceCandidates,
  type VoiceCommandResponse,
  type VoiceDropReason,
  type VoiceDropped,
  type VoiceFoodItem,
  type VoiceOperation,
  type VoiceProgram,
  type VoiceReading,
  type VoiceReadingFood,
  type VoiceReadingOperation,
  type VoiceReadingRoutineAction,
  type VoiceReadingWeekAction,
  type VoiceRoutineChange,
  type VoiceWeek,
  type VoiceWeekChange,
  type WorkBlock,
  type Workout,
  type VoiceSafetyKind,
  type SetValues,
  type WorkoutDraftExercise,
} from '@pt/contracts';
import { assistantSafetySignals } from '../assistant/safety';
import { addDays } from '../dates';
import { implausiblePortion } from '../food/meal-draft';
import { portionGrams } from '../food/nutrition';
import { portionPreview } from '../food/portion';
import { checkRecipe, recipeNutrition, type RecipeComputation } from '../food/recipe';
import { planHorizon } from '../plan/horizon';
import { defaultGymMinutes } from '../plan/items';
import { expandSets } from '../training/draft';
import {
  canSaveProgram,
  programExerciseFor,
  programReducer,
  type ProgramTargetPatch,
} from '../training/program';
import { WARM_UP_MINUTES, WORK_SECONDS_PER_SET } from '../training/routine';
import { isWeightJump, setMatchesTracking } from '../training/sets';
import { canRewriteWorkout } from '../training/view';
import {
  applyDaysToActivity,
  sameTrainingLoad,
  setActivityStartMinute,
  setMatchDay,
  toggleActivityDay,
  toggleWorkDay,
  weekToRequest,
} from '../week/typical';
import { parseClockTime, voiceDay, voiceMealType, type VoiceDayUse } from './command';

/**
 * Voice commands (spec 021 AC5–AC14): the model's reading becomes the operations of the summary. The
 * model only picks refs the tools showed in this request and reads the words; this keeps the refs it
 * knows, checks every number and day against the write rules of specs 005, 010, 012, 013 and 020, and
 * computes every snapshot. Out-of-range numbers are dropped with their reason, never clamped quietly.
 * Nothing is saved here: the app sends the operations through the existing writes at "Confirmar".
 */

/** The refs the API handed out in this request (D1). Routine (`r1`, `r1x2`) and week (`a1`) refs are positions. */
export interface VoiceRefs {
  /** `f1` → a catalog food, an own food or a recipe; `f1s2` is its second serving. */
  foods: ReadonlyMap<string, Food>;
  /** `e3` → a catalog or own exercise. */
  exercises: ReadonlyMap<string, Exercise>;
  /** `m2` → a food log item; `m2s1` is the first serving of its food. */
  mealItems: ReadonlyMap<string, MealItem>;
  /** `w1` → a logged workout or activity. */
  workouts: ReadonlyMap<string, Workout>;
  /** `p1` → a planned meal item; `q1` → a planned session or activity. */
  plannedMeals: ReadonlyMap<string, PlannedMealItem>;
  plannedWorkouts: ReadonlyMap<string, PlannedWorkout>;
  /** The foods of the items above, by food id, for a new portion. */
  itemFoods: ReadonlyMap<string, Food>;
}

export interface VoiceOperationsInput {
  reading: VoiceReading;
  /** The command, handed to the assistant when it is a question (AC12). */
  text: string;
  /** The user's day and clock (`HH:MM`). */
  today: string;
  localTime: string;
  locale: Locale;
  refs: VoiceRefs;
  /** The user's routine and typical week; null when there is none. */
  program: VoiceProgram | null;
  week: VoiceWeek | null;
  /** The heaviest weight ever lifted, by exercise id: a set far above it is checked (spec 009 Safety). */
  heaviestKg: ReadonlyMap<string, number>;
  /** Ids of new routine sessions. */
  newId: () => string;
}

type Result<T> = { ok: true; value: T } | { ok: false; reason: VoiceDropReason };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (reason: VoiceDropReason): { ok: false; reason: VoiceDropReason } => ({
  ok: false,
  reason,
});

/** A number said: not said, within the limits (rounded to a whole number), or out of them. */
type Said = { kind: 'none' } | { kind: 'ok'; value: number } | { kind: 'out' };

function wholeIn(value: number | null, min: number, max: number): Said {
  if (value === null) return { kind: 'none' };
  if (!Number.isFinite(value)) return { kind: 'out' };
  const n = Math.round(value);
  return n >= min && n <= max ? { kind: 'ok', value: n } : { kind: 'out' };
}

const mentionOf = (words: string) => words.trim().slice(0, VOICE_COMMAND_LIMITS.mentionMax);

/** A positional ref (`r2`, `a1`): the item at that place of the list. */
function at<T>(list: readonly T[], ref: string | null, pattern: RegExp): T | undefined {
  const match = ref === null ? null : pattern.exec(ref.trim());
  return match ? list[Number(match[1]) - 1] : undefined;
}
const SESSION_REF = /^r(\d+)$/;
const ROUTINE_EXERCISE_REF = /^r(\d+)x(\d+)$/;
const ACTIVITY_REF = /^a(\d+)$/;
const SERVING_REF = /^(.+)s(\d+)$/;

interface Context extends VoiceOperationsInput {
  operations: VoiceOperation[];
  candidates: VoiceCandidates[];
  dropped: VoiceDropped[];
}

const drop = (ctx: Context, mention: string, reason: VoiceDropReason) =>
  ctx.dropped.push({ mention: mentionOf(mention), reason });

function day(ctx: Context, offset: number | null, use: VoiceDayUse): Result<string> {
  const result = voiceDay(offset, ctx.today, use);
  return 'date' in result ? ok(result.date) : fail(result.error);
}

// ── Foods and portions (AC5, AC14) ────────────────────────────────────────────────────────────────

interface SaidPortion {
  servingRef: string | null;
  servings: number | null;
  grams: number | null;
}

/**
 * The portion said for a food, checked against the log limits without clamping (AC14): a serving
 * (`f1s2`, else the item's own serving, else the first one for a count) times 0.5–20 servings, or 1–2000
 * g or ml in the food's unit. Null when no usable quantity was said.
 */
function saidPortion(
  said: SaidPortion,
  food: Food,
  refPrefix: string,
  currentServingId: string | null,
): Result<Portion> | null {
  const match = said.servingRef === null ? null : SERVING_REF.exec(said.servingRef.trim());
  const named = match && match[1] === refPrefix ? food.servings[Number(match[2]) - 1] : undefined;
  const counted =
    said.grams === null && said.servings !== null
      ? (food.servings.find((s) => s.id === currentServingId) ?? food.servings[0])
      : undefined;
  const serving = named ?? counted;
  if (serving) {
    const asked = said.servings ?? 1;
    if (!Number.isFinite(asked)) return fail('out_of_range');
    const step = FOOD_LOG_LIMITS.servingsStep;
    const servings = Math.round(asked / step) * step;
    if (servings < FOOD_LOG_LIMITS.servingsMin || servings > FOOD_LOG_LIMITS.servingsMax) {
      return fail('out_of_range');
    }
    return ok({ kind: 'serving', servingId: serving.id, servings });
  }
  if (said.grams !== null) {
    if (!Number.isFinite(said.grams)) return fail('out_of_range');
    const grams = Math.round(said.grams * 10) / 10;
    if (grams < FOOD_LOG_LIMITS.gramsMin || grams > FOOD_LOG_LIMITS.gramsMax) {
      return fail('out_of_range');
    }
    return ok({ kind: 'grams', grams });
  }
  return null;
}

/** No quantity said: one household serving, else 100 g or ml (spec 007). */
function defaultPortion(food: Food): Portion {
  const first = food.servings[0];
  return first
    ? { kind: 'serving', servingId: first.id, servings: 1 }
    : { kind: 'grams', grams: 100 };
}

/** The snapshot of a portion, refused above 2000 g or ml (a serving times its count included). */
function snapshot(food: Food, portion: Portion): Result<VoiceFoodItem['nutrients']> {
  const preview = portionPreview(food, portion);
  if (!preview || preview.grams > FOOD_LOG_LIMITS.gramsMax) return fail('out_of_range');
  return ok(preview.nutrients);
}

function readFood(ctx: Context, said: VoiceReadingFood, isIngredient: boolean) {
  const food = said.foodRef === null ? undefined : ctx.refs.foods.get(said.foodRef.trim());
  if (!food) return fail('food_not_found');
  // A recipe inside a recipe is out of spec 020's scope.
  if (isIngredient && food.recipe !== null) return fail('rules');
  const portion = saidPortion(said, food, said.foodRef!.trim(), null);
  if (portion && !portion.ok) return portion;
  const chosen = portion ? portion.value : defaultPortion(food);
  const nutrients = snapshot(food, chosen);
  if (!nutrients.ok) return nutrients;
  // 100 g is only a placeholder without a household serving; an implausible portion may be a
  // number misheard: both are checked on the screen, never confirmed by a spoken yes (AC17).
  const placeholder = !portion && food.servings.length === 0;
  return ok<VoiceFoodItem>({
    food,
    portion: chosen,
    mention: mentionOf(said.mention) || food.name.slice(0, VOICE_COMMAND_LIMITS.mentionMax),
    quantityAssumed: portion ? said.quantityAssumed : true,
    doubtful: placeholder || implausiblePortion(food, chosen),
    nutrients: nutrients.value,
  });
}

function readFoods(
  ctx: Context,
  foods: readonly VoiceReadingFood[],
  max: number,
  ingredient: boolean,
) {
  const items: VoiceFoodItem[] = [];
  for (const said of foods) {
    if (items.length >= max) {
      drop(ctx, said.mention, 'too_many');
      continue;
    }
    const item = readFood(ctx, said, ingredient);
    if (item.ok) items.push(item.value);
    else drop(ctx, said.mention, item.reason);
  }
  return items;
}

type ReadingOf<K extends VoiceReadingOperation['op']> = Extract<VoiceReadingOperation, { op: K }>;

function meal(ctx: Context, op: ReadingOf<'log_meal'> | ReadingOf<'plan_meal'>) {
  const date = day(ctx, op.dayOffset, op.op === 'log_meal' ? 'log' : 'plan');
  if (!date.ok) return drop(ctx, op.mention, date.reason);
  if (op.foods.length === 0) return drop(ctx, op.mention, 'food_not_found');
  const items = readFoods(ctx, op.foods, MEAL_DRAFT_LIMITS.itemsMax, false);
  if (items.length === 0) return;
  const base = {
    mention: mentionOf(op.mention),
    localDate: date.value,
    mealType: voiceMealType(op.mealType, ctx.localTime),
    items,
  };
  ctx.operations.push(
    op.op === 'log_meal'
      ? { kind: 'log_meal_items', ...base }
      : { kind: 'plan_meal_items', ...base },
  );
}

// ── Workouts and activities (AC6, AC7) ────────────────────────────────────────────────────────────

const clockTime = (text: string | null) => (parseClockTime(text) === null ? null : text);

function workout(ctx: Context, op: ReadingOf<'log_workout'>) {
  const date = day(ctx, op.dayOffset, 'workout');
  if (!date.ok) return drop(ctx, op.mention, date.reason);
  if (op.exercises.length === 0) return drop(ctx, op.mention, 'missing_values');
  const exercises: WorkoutDraftExercise[] = [];
  for (const said of op.exercises) {
    if (exercises.length >= WORKOUT_LIMITS.exercisesPerSessionMax) {
      drop(ctx, said.mention, 'too_many');
      continue;
    }
    const exercise =
      said.exerciseRef === null ? undefined : ctx.refs.exercises.get(said.exerciseRef.trim());
    if (!exercise) {
      drop(ctx, said.mention, 'exercise_not_found');
      continue;
    }
    // Never filled in by guess (D11): an exercise needs its sets, each with what it tracks; a set
    // count of none or above 20 is out of range, not cut (AC14).
    const counts = said.setGroups.map((g) => (Number.isFinite(g.count) ? Math.round(g.count) : 0));
    const countOut =
      counts.some((n) => n < 1) ||
      counts.reduce((sum, n) => sum + n, 0) > WORKOUT_LIMITS.setsPerExerciseMax;
    const sets = expandSets(said.setGroups, exercise.tracking);
    const reason: VoiceDropReason | null =
      sets.length === 0
        ? 'missing_values'
        : countOut || sets.some((s) => s.clamped)
          ? 'out_of_range'
          : sets.some((s) => !setMatchesTracking(s.values, exercise.tracking))
            ? 'missing_values'
            : null;
    if (reason) {
      drop(ctx, said.mention, reason);
      continue;
    }
    exercises.push({ exercise, mention: mentionOf(said.mention) || exercise.nameEs, sets });
  }
  if (exercises.length === 0) return;

  const minutes = wholeIn(op.minutes, WORKOUT_LIMITS.minutesMin, WORKOUT_LIMITS.minutesMax);
  if (minutes.kind === 'out') drop(ctx, op.mention, 'out_of_range');
  const rpe = wholeIn(op.sessionRpe, WORKOUT_LIMITS.rpeMin, WORKOUT_LIMITS.rpeMax);
  if (rpe.kind === 'out') drop(ctx, op.mention, 'out_of_range');
  const session = ctx.program ? at(ctx.program.sessions, op.sessionRef, SESSION_REF) : undefined;
  ctx.operations.push({
    kind: 'log_workout',
    mention: mentionOf(op.mention),
    localDate: date.value,
    startTime: clockTime(op.startTime),
    name: session?.name ?? null,
    programSessionId: session?.id ?? null,
    minutes: minutes.kind === 'ok' ? minutes.value : estimatedWorkoutMinutes(exercises),
    minutesAssumed: minutes.kind !== 'ok',
    sessionRpe: rpe.kind === 'ok' ? rpe.value : null,
    exercises,
    doubtful: workoutWeightJump(exercises, ctx.heaviestKg),
  });
}

/**
 * The minutes of a gym session said without them (D12): the warm-up, then each set's work (its time,
 * else 45 s) and rest, as spec 010 estimates a routine session.
 */
export function estimatedWorkoutMinutes(
  exercises: readonly { sets: readonly { values: Pick<SetValues, 'durationS'> }[] }[],
): number {
  const seconds = exercises
    .flatMap((e) => e.sets)
    .reduce(
      (sum, s) => sum + (s.values.durationS ?? WORK_SECONDS_PER_SET) + WORKOUT_LIMITS.defaultRestS,
      0,
    );
  return Math.min(WORKOUT_LIMITS.minutesMax, WARM_UP_MINUTES + Math.ceil(seconds / 60));
}

/** A weight far above the best (spec 009 Safety) may be a number misheard: «Revisa» (D14). */
export const workoutWeightJump = (
  exercises: readonly WorkoutDraftExercise[],
  heaviestKg: ReadonlyMap<string, number>,
) =>
  exercises.some((e) =>
    e.sets.some((s) => isWeightJump(s.values.weightKg, heaviestKg.get(e.exercise.id) ?? null)),
  );

const weekActivity = (ctx: Context, ref: string | null): PlannedActivity | undefined =>
  ctx.week ? at(ctx.week.plannedActivities, ref, ACTIVITY_REF) : undefined;

interface ActivityPick {
  activityKind: ActivityKindForLog;
  activity: ActivityType | null;
  name: string | null;
}

/** As the activity chips (spec 009 AC16): a named activity of the week, else the type said. */
function activityPick(
  planned: PlannedActivity | undefined,
  said: ActivityType | null,
): ActivityPick | null {
  if (planned && planned.kind !== 'strength' && planned.label) {
    return { activityKind: planned.kind, activity: null, name: planned.label };
  }
  if (said) return { activityKind: ACTIVITY_TYPES[said], activity: said, name: null };
  if (planned && planned.kind !== 'strength') {
    return { activityKind: planned.kind, activity: null, name: null };
  }
  return null;
}

/** An activity's minutes: said within 5–600, else the week activity's usual ones. */
function activityMinutes(
  said: number | null,
  planned: PlannedActivity | undefined,
): Result<number> {
  const minutes = wholeIn(said, WORKOUT_LIMITS.activityMinutesMin, WORKOUT_LIMITS.minutesMax);
  if (minutes.kind === 'out') return fail('out_of_range');
  if (minutes.kind === 'ok') return ok(minutes.value);
  return planned ? ok(planned.minutesPerSession) : fail('missing_values');
}

function activity(ctx: Context, op: ReadingOf<'log_activity'>) {
  const date = day(ctx, op.dayOffset, 'workout');
  if (!date.ok) return drop(ctx, op.mention, date.reason);
  const planned = weekActivity(ctx, op.activityRef);
  const usable = planned?.kind === 'strength' ? undefined : planned;
  const pick = activityPick(usable, op.activity)!;
  const minutes = activityMinutes(op.minutes, usable);
  if (!minutes.ok) return drop(ctx, op.mention, minutes.reason);
  const rpe = wholeIn(op.sessionRpe, WORKOUT_LIMITS.rpeMin, WORKOUT_LIMITS.rpeMax);
  if (rpe.kind === 'out') drop(ctx, op.mention, 'out_of_range');
  ctx.operations.push({
    kind: 'log_activity',
    mention: mentionOf(op.mention),
    localDate: date.value,
    startTime: clockTime(op.startTime),
    ...pick,
    minutes: minutes.value,
    minutesAssumed: op.minutes === null,
    sessionRpe: rpe.kind === 'ok' ? rpe.value : null,
  });
}

const freeName = (name: string | null) => {
  const trimmed = name?.trim().slice(0, WORKOUT_LIMITS.nameMax).trim();
  return trimmed ? trimmed : null;
};

function planWorkout(ctx: Context, op: ReadingOf<'plan_workout'>) {
  const date = day(ctx, op.dayOffset, 'plan');
  if (!date.ok) return drop(ctx, op.mention, date.reason);
  let choice: {
    name: string | null;
    programSessionId: string | null;
    repeatWorkoutId: string | null;
  };
  if (op.sessionRef !== null) {
    const session = ctx.program ? at(ctx.program.sessions, op.sessionRef, SESSION_REF) : undefined;
    if (!session) return drop(ctx, op.mention, 'session_not_found');
    choice = { name: session.name, programSessionId: session.id, repeatWorkoutId: null };
  } else if (op.repeatRef !== null) {
    const done = ctx.refs.workouts.get(op.repeatRef.trim());
    if (!done || done.kind !== 'gym') return drop(ctx, op.mention, 'item_not_found');
    choice = { name: done.name, programSessionId: null, repeatWorkoutId: done.id };
  } else {
    choice = { name: freeName(op.name), programSessionId: null, repeatWorkoutId: null };
  }
  const minutes = wholeIn(op.minutes, WORKOUT_LIMITS.minutesMin, WORKOUT_LIMITS.minutesMax);
  if (minutes.kind === 'out') drop(ctx, op.mention, 'out_of_range');
  ctx.operations.push({
    kind: 'plan_workout',
    mention: mentionOf(op.mention),
    localDate: date.value,
    startMinute: parseClockTime(op.startTime),
    ...choice,
    minutes:
      minutes.kind === 'ok' ? minutes.value : defaultGymMinutes(ctx.week?.plannedActivities ?? []),
  });
}

function planActivity(ctx: Context, op: ReadingOf<'plan_activity'>) {
  const date = day(ctx, op.dayOffset, 'plan');
  if (!date.ok) return drop(ctx, op.mention, date.reason);
  const planned = weekActivity(ctx, op.activityRef);
  const startMinute = parseClockTime(op.startTime);
  const minutes = activityMinutes(op.minutes, planned);
  if (planned?.kind === 'strength') {
    // The gym of the week is a session, not an activity (spec 013 AC10).
    if (!minutes.ok) return drop(ctx, op.mention, minutes.reason);
    ctx.operations.push({
      kind: 'plan_workout',
      mention: mentionOf(op.mention),
      localDate: date.value,
      startMinute,
      name: planned.label,
      minutes: minutes.value,
      programSessionId: null,
      repeatWorkoutId: null,
    });
    return;
  }
  const pick = activityPick(planned, op.activity);
  if (!pick) return drop(ctx, op.mention, 'activity_not_found');
  if (!minutes.ok) return drop(ctx, op.mention, minutes.reason);
  ctx.operations.push({
    kind: 'plan_activity',
    mention: mentionOf(op.mention),
    localDate: date.value,
    startMinute,
    ...pick,
    minutes: minutes.value,
    isMatch: op.isMatch && pick.activityKind === 'sport',
  });
}

// ── Recipes (AC8) ─────────────────────────────────────────────────────────────────────────────────

/**
 * The values of a recipe of a command as spec 020 computes them (its ingredients in the recipe's unit,
 * the total, one serving): the draft is built with it, and the sheet reads it again for its questions
 * ("¿Pesa 300 g? Los ingredientes suman 377,5 g").
 */
export function voiceRecipeNutrition(
  op: Pick<
    Extract<VoiceOperation, { kind: 'create_recipe' }>,
    'unit' | 'servings' | 'totalQuantity' | 'ingredients'
  >,
): RecipeComputation {
  return recipeNutrition({
    unit: op.unit,
    servings: op.servings,
    totalQuantity: op.totalQuantity,
    parts: op.ingredients.map((i) => ({
      quantity: portionGrams(i.portion, i.food) ?? 0,
      unit: i.food.unit,
      density: i.food.density,
      nutrients: i.nutrients,
    })),
  });
}

function recipe(ctx: Context, op: ReadingOf<'create_recipe'>) {
  const name = op.name.trim().slice(0, RECIPE_LIMITS.nameMax).trim();
  if (!name) return drop(ctx, op.mention, 'missing_values');
  const servings = wholeIn(op.servings, RECIPE_LIMITS.servingsMin, RECIPE_LIMITS.servingsMax);
  if (servings.kind === 'out') return drop(ctx, op.mention, 'out_of_range');
  let totalQuantity: number | null = null;
  if (op.totalQuantity !== null) {
    const total = Math.round(op.totalQuantity * 10) / 10;
    if (!(total >= RECIPE_LIMITS.totalMin && total <= RECIPE_LIMITS.totalMax)) {
      return drop(ctx, op.mention, 'out_of_range');
    }
    totalQuantity = total;
  }
  const ingredients = readFoods(ctx, op.ingredients, RECIPE_LIMITS.ingredientsMax, true);
  if (ingredients.length === 0) return drop(ctx, op.mention, 'missing_values');

  // A drink when said, or when every ingredient is measured in ml (spec 020).
  const unit =
    op.isDrink === true || (op.isDrink === null && ingredients.every((i) => i.food.unit === 'ml'))
      ? 'ml'
      : 'g';
  const count = servings.kind === 'ok' ? servings.value : 1;
  const computation = voiceRecipeNutrition({ unit, servings: count, totalQuantity, ingredients });
  const check = checkRecipe(computation);
  ctx.operations.push({
    kind: 'create_recipe',
    mention: mentionOf(op.mention),
    name,
    unit,
    servings: count,
    servingsAssumed: servings.kind === 'none',
    totalQuantity,
    ingredients,
    perServing: computation.perServing,
    problems: check.problems,
    confirmations: [
      ...(check.confirmTotal ? (['total_quantity'] as const) : []),
      ...(check.confirmOil ? (['oil'] as const) : []),
    ],
  });
}

// ── Changes to logged and planned items (AC9) ─────────────────────────────────────────────────────

/**
 * The operation on each item the words fit (D3): one becomes the operation, 2–5 a "¿Cuál?" choice;
 * none says so, with the reason of the first item that could not change.
 */
function choose(ctx: Context, mention: string, results: readonly Result<VoiceOperation>[]) {
  const options = results.flatMap((r) => (r.ok ? [r.value] : []));
  const firstFailure = results.find((r) => !r.ok);
  if (options.length === 0) {
    return drop(
      ctx,
      mention,
      firstFailure && !firstFailure.ok ? firstFailure.reason : 'item_not_found',
    );
  }
  if (options.length === 1) ctx.operations.push(options[0]!);
  else {
    ctx.candidates.push({
      mention: mentionOf(mention),
      options: options.slice(0, VOICE_COMMAND_LIMITS.candidatesMax),
    });
  }
}

/** The items of the refs, each once, kept only within the days a change may reach. */
function targets<T extends { id: string; localDate: string }>(
  refs: readonly string[],
  lookup: (ref: string) => T | undefined,
  from: string,
  to: string,
): { ref: string; item: T }[] {
  const seen = new Set<string>();
  const found: { ref: string; item: T }[] = [];
  for (const raw of refs) {
    const ref = raw.trim();
    const item = lookup(ref);
    if (!item || seen.has(item.id) || item.localDate < from || item.localDate > to) continue;
    seen.add(item.id);
    found.push({ ref, item });
  }
  return found;
}

const changeFrom = (ctx: Context) => addDays(ctx.today, -VOICE_COMMAND_LIMITS.changeDaysBack);

interface MealChange extends SaidPortion {
  dayOffset: number | null;
  mealType: MealItem['mealType'] | null;
}

/** A logged or planned meal item's new day, meal or portion, with the new snapshot (spec 005 AC9). */
function mealChange(
  ctx: Context,
  ref: string,
  before: MealItem | PlannedMealItem,
  said: MealChange,
  use: VoiceDayUse,
) {
  let localDate = before.localDate;
  if (said.dayOffset !== null) {
    const date = day(ctx, said.dayOffset, use);
    if (!date.ok) return date;
    localDate = date.value;
  }
  const mealType = said.mealType ?? before.mealType;
  const food = before.foodId === null ? null : (ctx.refs.itemFoods.get(before.foodId) ?? null);
  let portion: Portion | null = null;
  let nutrients = before.nutrients;
  if (said.servingRef !== null || said.servings !== null || said.grams !== null) {
    // A quick add has no food to weigh, and a food that left the catalog none to compute.
    if (!food) return fail('rules');
    const read = saidPortion(said, food, ref, before.servingId);
    if (!read) return fail('missing_values');
    if (!read.ok) return read;
    const computed = snapshot(food, read.value);
    if (!computed.ok) return computed;
    portion = read.value;
    nutrients = computed.value;
  }
  if (localDate === before.localDate && mealType === before.mealType && portion === null) {
    return fail('nothing_to_change');
  }
  return ok({
    food,
    doubtful: portion !== null && food !== null && implausiblePortion(food, portion),
    after: { localDate, mealType, portion, nutrients },
  });
}

function editMealItem(ctx: Context, op: ReadingOf<'edit_meal_item'>) {
  const found = targets(op.itemRefs, (r) => ctx.refs.mealItems.get(r), changeFrom(ctx), ctx.today);
  const mention = mentionOf(op.mention);
  choose(
    ctx,
    op.mention,
    found.map(({ ref, item }) => {
      const change = mealChange(ctx, ref, item, op, 'change');
      return change.ok
        ? ok<VoiceOperation>({ kind: 'edit_meal_item', mention, before: item, ...change.value })
        : change;
    }),
  );
}

function deleteMealItem(ctx: Context, op: ReadingOf<'delete_meal_item'>) {
  const found = targets(op.itemRefs, (r) => ctx.refs.mealItems.get(r), changeFrom(ctx), ctx.today);
  const mention = mentionOf(op.mention);
  choose(
    ctx,
    op.mention,
    found.map(({ item }) =>
      ok<VoiceOperation>({ kind: 'delete_meal_item', mention, before: item }),
    ),
  );
}

type Planned =
  | { side: 'meal'; id: string; localDate: string; item: PlannedMealItem }
  | { side: 'workout'; id: string; localDate: string; item: PlannedWorkout };

function plannedTargets(ctx: Context, refs: readonly string[]) {
  return targets<Planned>(
    refs,
    (ref) => {
      const meal = ctx.refs.plannedMeals.get(ref);
      if (meal) return { side: 'meal', id: meal.id, localDate: meal.localDate, item: meal };
      const session = ctx.refs.plannedWorkouts.get(ref);
      return session
        ? { side: 'workout', id: session.id, localDate: session.localDate, item: session }
        : undefined;
    },
    changeFrom(ctx),
    planHorizon(ctx.today).to,
  );
}

function plannedWorkoutChange(
  ctx: Context,
  before: PlannedWorkout,
  said: ReadingOf<'edit_planned'>,
): Result<{ localDate: string; startMinute: number | null; minutes: number | null }> {
  let localDate = before.localDate;
  if (said.dayOffset !== null) {
    const date = day(ctx, said.dayOffset, 'plan');
    if (!date.ok) return date;
    localDate = date.value;
  }
  let startMinute = before.startMinute;
  if (said.startTime !== null) {
    startMinute = parseClockTime(said.startTime);
    if (startMinute === null) return fail('out_of_range');
  }
  const minMinutes =
    before.kind === 'gym' ? WORKOUT_LIMITS.minutesMin : WORKOUT_LIMITS.activityMinutesMin;
  const minutes = wholeIn(said.minutes, minMinutes, WORKOUT_LIMITS.minutesMax);
  if (minutes.kind === 'out') return fail('out_of_range');
  const after = {
    localDate,
    startMinute,
    minutes: minutes.kind === 'ok' ? minutes.value : before.minutes,
  };
  if (
    after.localDate === before.localDate &&
    after.startMinute === before.startMinute &&
    after.minutes === before.minutes
  ) {
    return fail('nothing_to_change');
  }
  return ok(after);
}

function editPlanned(ctx: Context, op: ReadingOf<'edit_planned'>) {
  const mention = mentionOf(op.mention);
  choose(
    ctx,
    op.mention,
    plannedTargets(ctx, op.itemRefs).map(({ ref, item: target }) => {
      if (target.side === 'meal') {
        const change = mealChange(ctx, ref, target.item, op, 'plan');
        return change.ok
          ? ok<VoiceOperation>({
              kind: 'edit_planned_meal',
              mention,
              before: target.item,
              ...change.value,
            })
          : change;
      }
      const after = plannedWorkoutChange(ctx, target.item, op);
      return after.ok
        ? ok<VoiceOperation>({
            kind: 'edit_planned_workout',
            mention,
            before: target.item,
            after: after.value,
          })
        : after;
    }),
  );
}

function deletePlanned(ctx: Context, op: ReadingOf<'delete_planned'>) {
  const mention = mentionOf(op.mention);
  choose(
    ctx,
    op.mention,
    plannedTargets(ctx, op.itemRefs).map(({ item: target }) =>
      ok<VoiceOperation>(
        target.side === 'meal'
          ? { kind: 'delete_planned_meal', mention, before: target.item }
          : { kind: 'delete_planned_workout', mention, before: target.item },
      ),
    ),
  );
}

const workoutTargets = (ctx: Context, refs: readonly string[]) =>
  targets(refs, (r) => ctx.refs.workouts.get(r), changeFrom(ctx), ctx.today);

/**
 * A change or a delete writes the whole workout again (the change, or the undo): one holding an
 * exercise deleted since would lose its sets, so it is left to the workout screen (spec 009 Safety).
 */
const rewritable = (workout: Workout) =>
  workout.kind !== 'gym' ||
  (canRewriteWorkout(workout) && workout.exercises.some((e) => e.sets.length > 0));

function editWorkout(ctx: Context, op: ReadingOf<'edit_workout'>) {
  const mention = mentionOf(op.mention);
  choose(
    ctx,
    op.mention,
    workoutTargets(ctx, op.itemRefs).map(({ item: before }): Result<VoiceOperation> => {
      if (!rewritable(before)) return fail('rules');
      let localDate = before.localDate;
      if (op.dayOffset !== null) {
        const date = day(ctx, op.dayOffset, 'change');
        if (!date.ok) return date;
        localDate = date.value;
      }
      const minutes = wholeIn(
        op.minutes,
        WORKOUT_LIMITS.activityMinutesMin,
        WORKOUT_LIMITS.minutesMax,
      );
      const rpe = wholeIn(op.sessionRpe, WORKOUT_LIMITS.rpeMin, WORKOUT_LIMITS.rpeMax);
      if (minutes.kind === 'out' || rpe.kind === 'out') return fail('out_of_range');
      const after = {
        localDate,
        minutes: minutes.kind === 'ok' ? minutes.value : before.minutes,
        sessionRpe: rpe.kind === 'ok' ? rpe.value : before.sessionRpe,
      };
      if (
        after.localDate === before.localDate &&
        after.minutes === before.minutes &&
        after.sessionRpe === before.sessionRpe
      ) {
        return fail('nothing_to_change');
      }
      return ok({
        kind: before.kind === 'gym' ? 'edit_workout' : 'edit_activity',
        mention,
        before,
        after,
      });
    }),
  );
}

function deleteWorkout(ctx: Context, op: ReadingOf<'delete_workout'>) {
  const mention = mentionOf(op.mention);
  choose(
    ctx,
    op.mention,
    workoutTargets(ctx, op.itemRefs).map(({ item: before }) =>
      rewritable(before)
        ? ok<VoiceOperation>({
            kind: before.kind === 'gym' ? 'delete_workout' : 'delete_activity',
            mention,
            before,
          })
        : fail('rules'),
    ),
  );
}

// ── The routine (AC10, D5) ────────────────────────────────────────────────────────────────────────

/** The target said for an exercise, checked against what it tracks and the routine limits. */
function targetPatch(
  action: VoiceReadingRoutineAction,
  tracking: ExerciseTracking,
): Result<ProgramTargetPatch> {
  const patch: ProgramTargetPatch = {};
  const sets = wholeIn(action.sets, PROGRAM_LIMITS.setsMin, PROGRAM_LIMITS.setsMax);
  if (sets.kind === 'out') return fail('out_of_range');
  if (sets.kind === 'ok') patch.sets = sets.value;
  if (action.repsMin !== null || action.repsMax !== null) {
    if (tracking !== 'weight_reps' && tracking !== 'reps') return fail('rules');
    const min = wholeIn(
      action.repsMin ?? action.repsMax,
      WORKOUT_LIMITS.repsMin,
      WORKOUT_LIMITS.repsMax,
    );
    const max = wholeIn(
      action.repsMax ?? action.repsMin,
      WORKOUT_LIMITS.repsMin,
      WORKOUT_LIMITS.repsMax,
    );
    if (min.kind !== 'ok' || max.kind !== 'ok' || min.value > max.value)
      return fail('out_of_range');
    patch.repsMin = min.value;
    patch.repsMax = max.value;
  }
  if (action.durationS !== null) {
    if (tracking !== 'duration') return fail('rules');
    const duration = wholeIn(
      action.durationS,
      WORKOUT_LIMITS.durationSMin,
      WORKOUT_LIMITS.durationSMax,
    );
    if (duration.kind !== 'ok') return fail('out_of_range');
    patch.durationS = duration.value;
  }
  return ok(patch);
}

interface RoutineState {
  draft: VoiceProgram;
  /** The refs of each session's exercises (`r1x2`), kept in step with the draft's order. */
  tags: Map<string, string[]>;
}

const sessionChange = (
  action: VoiceRoutineChange['action'],
  sessionName: string,
  newName: string | null = null,
): VoiceRoutineChange => ({
  action,
  sessionName,
  exerciseLabel: null,
  sets: null,
  repsMin: null,
  repsMax: null,
  durationS: null,
  newName,
});

function routineAction(
  ctx: Context,
  before: VoiceProgram,
  state: RoutineState,
  action: VoiceReadingRoutineAction,
): Result<VoiceRoutineChange> {
  const { draft } = state;
  const sessionName = (action.name ?? '').trim().slice(0, PROGRAM_LIMITS.sessionNameMax).trim();
  if (action.action === 'add_session') {
    if (!sessionName) return fail('missing_values');
    if (draft.sessions.length >= PROGRAM_LIMITS.sessionsMax) return fail('rules');
    const id = ctx.newId();
    state.draft = programReducer(draft, { type: 'addSession', id, name: sessionName });
    state.tags.set(id, []);
    return ok(sessionChange('add_session', sessionName));
  }

  // The exercise's own ref names its session; else the session ref. Both are places in the routine
  // as `get_routine` showed it, so earlier changes of the command do not shift them.
  const exerciseMatch =
    action.exerciseRef === null ? null : ROUTINE_EXERCISE_REF.exec(action.exerciseRef.trim());
  const original = exerciseMatch
    ? before.sessions[Number(exerciseMatch[1]) - 1]
    : at(before.sessions, action.sessionRef, SESSION_REF);
  const session = draft.sessions.find((s) => s.id === original?.id);
  if (!session) return fail('session_not_found');
  const tags = state.tags.get(session.id)!;

  switch (action.action) {
    case 'remove_session':
      if (draft.sessions.length <= PROGRAM_LIMITS.sessionsMin) return fail('rules');
      state.draft = programReducer(draft, { type: 'removeSession', sessionId: session.id });
      return ok(sessionChange('remove_session', session.name));
    case 'rename_session':
      if (!sessionName) return fail('missing_values');
      state.draft = programReducer(draft, {
        type: 'renameSession',
        sessionId: session.id,
        name: sessionName,
      });
      return ok(sessionChange('rename_session', session.name, sessionName));
    case 'add_exercise': {
      const exercise =
        action.exerciseRef === null ? undefined : ctx.refs.exercises.get(action.exerciseRef.trim());
      if (!exercise) return fail('exercise_not_found');
      if (session.exercises.length >= PROGRAM_LIMITS.exercisesPerSessionMax) return fail('rules');
      const patch = targetPatch(action, exercise.tracking);
      if (!patch.ok) return patch;
      const label = ctx.locale === 'en' ? exercise.nameEn : exercise.nameEs;
      const added = {
        ...programExerciseFor({ id: exercise.id, label, tracking: exercise.tracking }),
        ...patch.value,
      };
      state.draft = programReducer(draft, {
        type: 'addExercises',
        sessionId: session.id,
        exercises: [added],
      });
      tags.push(`new:${tags.length}:${exercise.id}`);
      return ok({
        ...sessionChange('add_exercise', session.name),
        exerciseLabel: label,
        sets: added.sets,
        repsMin: added.repsMin,
        repsMax: added.repsMax,
        durationS: added.durationS,
      });
    }
    case 'remove_exercise':
    case 'update_exercise': {
      const index = exerciseMatch ? tags.indexOf(exerciseMatch[0]) : -1;
      const current = session.exercises[index];
      if (!current) return fail('exercise_not_found');
      if (action.action === 'remove_exercise') {
        state.draft = programReducer(draft, {
          type: 'removeExercise',
          sessionId: session.id,
          index,
        });
        tags.splice(index, 1);
        return ok({
          ...sessionChange('remove_exercise', session.name),
          exerciseLabel: current.label,
        });
      }
      const patch = targetPatch(action, current.tracking);
      if (!patch.ok) return patch;
      if (Object.keys(patch.value).length === 0) return fail('nothing_to_change');
      state.draft = programReducer(draft, {
        type: 'updateExercise',
        sessionId: session.id,
        index,
        patch: patch.value,
      });
      const updated = state.draft.sessions.find((s) => s.id === session.id)!.exercises[index]!;
      return ok({
        ...sessionChange('update_exercise', session.name),
        exerciseLabel: updated.label,
        sets: updated.sets,
        repsMin: updated.repsMin,
        repsMax: updated.repsMax,
        durationS: updated.durationS,
      });
    }
  }
}

function routine(ctx: Context, op: ReadingOf<'edit_routine'>) {
  const before = ctx.program;
  if (!before) return drop(ctx, op.mention, 'nothing_to_change');
  const state: RoutineState = {
    draft: before,
    tags: new Map(
      before.sessions.map((s, i) => [s.id, s.exercises.map((_, k) => `r${i + 1}x${k + 1}`)]),
    ),
  };
  const changes: VoiceRoutineChange[] = [];
  for (const action of op.actions) {
    const change = routineAction(ctx, before, state, action);
    if (change.ok) changes.push(change.value);
    else drop(ctx, op.mention, change.reason);
  }
  if (changes.length === 0) return;
  if (!canSaveProgram(state.draft)) return drop(ctx, op.mention, 'rules');
  ctx.operations.push({
    kind: 'edit_routine',
    mention: mentionOf(op.mention),
    before,
    after: state.draft,
    changes,
  });
}

// ── The week (AC10, D5, D6) ───────────────────────────────────────────────────────────────────────

interface WeekState {
  workPattern: VoiceWeek['workPattern'];
  workBlocks: WorkBlock[];
  activities: PlannedActivity[];
  /** The refs of the activities (`a1`), kept in step with the list. */
  tags: string[];
}

function weekdayOf(value: number | null): Result<number> | null {
  if (value === null) return null;
  const n = wholeIn(value, 1, 7);
  return n.kind === 'ok' ? ok(n.value) : fail('out_of_range');
}

/** A clock time said: not said, a minute of the day, or not a time. */
function minuteOf(text: string | null): Result<number> | null {
  if (text === null) return null;
  const minute = parseClockTime(text.trim());
  return minute === null ? fail('out_of_range') : ok(minute);
}

const weekChange = (
  action: VoiceWeekChange['action'],
  activity: PlannedActivity | null,
  over: Partial<VoiceWeekChange> = {},
): VoiceWeekChange => ({
  action,
  activityLabel: activity?.label ?? null,
  activityKind: activity?.kind ?? null,
  weekday: null,
  toWeekday: null,
  startMinute: null,
  endMinute: null,
  minutesAssumed: false,
  ...over,
});

function workHours(state: WeekState, action: VoiceReadingWeekAction): Result<VoiceWeekChange> {
  if (state.workPattern === 'shifts' || state.workPattern === 'irregular') return fail('rules');
  const weekday = weekdayOf(action.weekday);
  const start = minuteOf(action.startTime);
  const end = minuteOf(action.endTime);
  for (const said of [weekday, start, end]) if (said && !said.ok) return said;
  const startMinute = start?.ok ? start.value : undefined;
  const endMinute = end?.ok ? end.value : undefined;
  if (startMinute === undefined && endMinute === undefined) return fail('missing_values');
  const days = weekday?.ok ? [weekday.value] : state.workBlocks.map((b) => b.weekday);
  if (days.length === 0) return fail('missing_values');
  let blocks = state.workBlocks;
  for (const wd of days) {
    const current = blocks.find((b) => b.weekday === wd);
    const hours = {
      startMinute: startMinute ?? current?.startMinute,
      endMinute: endMinute ?? current?.endMinute,
    };
    if (hours.startMinute === undefined || hours.endMinute === undefined) {
      return fail('missing_values');
    }
    if (hours.startMinute === hours.endMinute) return fail('rules');
    const next = { startMinute: hours.startMinute, endMinute: hours.endMinute };
    blocks = current
      ? blocks.map((b) => (b.weekday === wd ? { ...b, ...next } : b))
      : toggleWorkDay(blocks, wd, next);
  }
  state.workBlocks = blocks;
  state.workPattern = 'fixed';
  return ok(
    weekChange('set_work_hours', null, {
      weekday: weekday?.ok ? weekday.value : null,
      startMinute: startMinute ?? null,
      endMinute: endMinute ?? null,
    }),
  );
}

function addActivity(state: WeekState, action: VoiceReadingWeekAction): Result<VoiceWeekChange> {
  if (state.activities.length >= TRAINING_LIMITS.activitiesMax) return fail('rules');
  if (action.activityKind === null) return fail('missing_values');
  const minutes = wholeIn(
    action.minutes,
    TRAINING_LIMITS.minutesPerSession.min,
    TRAINING_LIMITS.minutesPerSession.max,
  );
  if (minutes.kind === 'out') return fail('out_of_range');
  const weekday = weekdayOf(action.weekday);
  const start = minuteOf(action.startTime);
  if (weekday && !weekday.ok) return weekday;
  if (start && !start.ok) return start;
  const label = action.label?.trim().slice(0, TRAINING_LIMITS.labelMax).trim() || null;
  const days: ActivityDay[] = weekday?.ok
    ? [
        {
          weekday: weekday.value,
          startMinute: start?.ok ? start.value : null,
          isMatch: action.isMatch === true,
        },
      ]
    : [];
  const added = applyDaysToActivity(
    {
      kind: action.activityKind,
      label,
      sessionsPerWeek: 1,
      minutesPerSession:
        minutes.kind === 'ok' ? minutes.value : VOICE_COMMAND_LIMITS.assumedActivityMinutes,
      intensity: action.intensity ?? 'moderate',
      days: [],
    },
    days,
  );
  state.activities.push(added);
  state.tags.push(`new:${state.tags.length}`);
  return ok(
    weekChange('add_activity', added, {
      weekday: days[0]?.weekday ?? null,
      startMinute: days[0]?.startMinute ?? null,
      minutesAssumed: minutes.kind === 'none',
    }),
  );
}

function weekAction(state: WeekState, action: VoiceReadingWeekAction): Result<VoiceWeekChange> {
  if (action.action === 'set_work_hours') return workHours(state, action);
  if (action.action === 'remove_work_day') {
    const weekday = weekdayOf(action.weekday);
    if (!weekday) return fail('missing_values');
    if (!weekday.ok) return weekday;
    const block = state.workBlocks.find((b) => b.weekday === weekday.value);
    if (!block) return fail('nothing_to_change');
    state.workBlocks = toggleWorkDay(state.workBlocks, weekday.value, block);
    return ok(weekChange('remove_work_day', null, { weekday: weekday.value }));
  }
  if (action.action === 'add_activity') return addActivity(state, action);

  const index = action.activityRef === null ? -1 : state.tags.indexOf(action.activityRef.trim());
  const activity = state.activities[index];
  if (!activity) return fail('activity_not_found');
  if (action.action === 'remove_activity') {
    state.activities.splice(index, 1);
    state.tags.splice(index, 1);
    return ok(weekChange('remove_activity', activity));
  }

  const weekday = weekdayOf(action.weekday);
  const toWeekday = weekdayOf(action.toWeekday);
  const start = minuteOf(action.startTime);
  for (const said of [weekday, toWeekday, start]) if (said && !said.ok) return said;
  const wd = weekday?.ok ? weekday.value : null;
  const to = toWeekday?.ok ? toWeekday.value : null;
  const startMinute = start?.ok ? start.value : null;
  const dayOf = (n: number | null) => activity.days.find((d) => d.weekday === n);
  const set = (next: PlannedActivity, over: Partial<VoiceWeekChange> = {}) => {
    state.activities[index] = next;
    return ok(weekChange(action.action, activity, { weekday: wd, ...over }));
  };

  switch (action.action) {
    case 'add_activity_day': {
      if (wd === null) return fail('missing_values');
      if (dayOf(wd)) return fail('nothing_to_change');
      const added = toggleActivityDay(activity, wd);
      return set(startMinute === null ? added : setActivityStartMinute(added, startMinute), {
        startMinute,
      });
    }
    case 'remove_activity_day':
      if (wd === null) return fail('missing_values');
      if (!dayOf(wd)) return fail('nothing_to_change');
      return set(toggleActivityDay(activity, wd));
    case 'move_activity_day': {
      if (wd === null || to === null) return fail('missing_values');
      if (!dayOf(wd)) return fail('nothing_to_change');
      if (dayOf(to)) return fail('rules');
      const days = activity.days.map((d) => (d.weekday === wd ? { ...d, weekday: to } : d));
      return set(applyDaysToActivity(activity, days), { toWeekday: to });
    }
    case 'set_activity_time': {
      if (startMinute === null) return fail('missing_values');
      const match = dayOf(wd);
      return set(
        match?.isMatch
          ? setMatchDay(activity, match.weekday, { isMatch: true, startMinute })
          : setActivityStartMinute(activity, startMinute),
        { startMinute },
      );
    }
    case 'set_match_day': {
      if (activity.kind !== 'sport') return fail('rules');
      if (wd === null) return fail('missing_values');
      const current = dayOf(wd);
      if (!current) return fail('rules');
      const isMatch = action.isMatch ?? true;
      return set(
        setMatchDay(activity, wd, { isMatch, startMinute: startMinute ?? current.startMinute }),
        { startMinute: startMinute ?? current.startMinute },
      );
    }
  }
}

function week(ctx: Context, op: ReadingOf<'edit_week'>) {
  const before = ctx.week;
  if (!before) return drop(ctx, op.mention, 'nothing_to_change');
  const state: WeekState = {
    workPattern: before.workPattern,
    workBlocks: [...before.workBlocks],
    activities: [...before.plannedActivities],
    tags: before.plannedActivities.map((_, i) => `a${i + 1}`),
  };
  const changes: VoiceWeekChange[] = [];
  for (const action of op.actions) {
    const change = weekAction(state, action);
    if (change.ok) changes.push(change.value);
    else drop(ctx, op.mention, change.reason);
  }
  if (changes.length === 0) return;
  // The rules of "Mi semana" (spec 010): days, times, session and minute limits.
  const request = weekToRequest({
    workPattern: state.workPattern,
    workBlocks: state.workBlocks,
    dayStartMinute: before.dayStartMinute,
    plannedActivities: state.activities,
    today: ctx.today,
  });
  if (!WeekRequestSchema.safeParse(request).success) return drop(ctx, op.mention, 'rules');
  const after: VoiceWeek = {
    workPattern: request.workPattern,
    workBlocks: request.workBlocks,
    dayStartMinute: request.dayStartMinute,
    plannedActivities: request.plannedActivities,
  };
  ctx.operations.push({
    kind: 'edit_week',
    mention: mentionOf(op.mention),
    before,
    after,
    changes,
    targetsChange: !sameTrainingLoad(before.plannedActivities, after.plannedActivities),
    // The API computes them (D6); never under `ed_soft_stop` (D7).
    targets: null,
  });
}

// ── The command ───────────────────────────────────────────────────────────────────────────────────

function operation(ctx: Context, op: VoiceReadingOperation) {
  switch (op.op) {
    case 'log_meal':
    case 'plan_meal':
      return meal(ctx, op);
    case 'log_workout':
      return workout(ctx, op);
    case 'log_activity':
      return activity(ctx, op);
    case 'plan_workout':
      return planWorkout(ctx, op);
    case 'plan_activity':
      return planActivity(ctx, op);
    case 'create_recipe':
      return recipe(ctx, op);
    case 'edit_meal_item':
      return editMealItem(ctx, op);
    case 'delete_meal_item':
      return deleteMealItem(ctx, op);
    case 'edit_planned':
      return editPlanned(ctx, op);
    case 'delete_planned':
      return deletePlanned(ctx, op);
    case 'edit_workout':
      return editWorkout(ctx, op);
    case 'delete_workout':
      return deleteWorkout(ctx, op);
    case 'edit_routine':
      return routine(ctx, op);
    case 'edit_week':
      return week(ctx, op);
  }
}

/**
 * The response of a command from the model's reading (AC4, AC11–AC14): a screen to open, a question
 * for the assistant, why nothing can be done, or the draft of operations, "¿Cuál?" choices and what
 * was left out. A command holds at most 10 operations and choices; the rest are dropped (AC14).
 */
export function validateVoiceOperations(input: VoiceOperationsInput): VoiceCommandResponse {
  const { reading } = input;
  // Signals the model noticed beyond the term lists, checked before the model (AC23, spec 015):
  // the fixed reply, never a draft. The API raises the flags and sets `flagsChanged`.
  const safety = (['self_harm', 'eating_disorder', 'pregnancy'] as const).find((s) =>
    reading.signals.includes(s),
  );
  if (safety) return { status: 'safety', kind: SAFETY_REPLY[safety], flagsChanged: false };
  switch (reading.kind) {
    case 'navigate':
      return reading.screen
        ? { status: 'navigate', screen: reading.screen }
        : { status: 'unclear', reason: 'too_vague' };
    case 'question':
      return { status: 'question', text: input.text.trim() };
    case 'unclear':
      return { status: 'unclear', reason: reading.unclearReason ?? 'too_vague' };
    case 'operations':
      break;
  }
  const ctx: Context = { ...input, operations: [], candidates: [], dropped: [] };
  for (const op of reading.operations) {
    if (ctx.operations.length + ctx.candidates.length >= VOICE_COMMAND_LIMITS.operationsMax) {
      drop(ctx, op.mention, 'too_many');
      continue;
    }
    operation(ctx, op);
  }
  if (ctx.operations.length + ctx.candidates.length + ctx.dropped.length === 0) {
    return { status: 'unclear', reason: 'too_vague' };
  }
  return {
    status: 'draft',
    operations: ctx.operations,
    candidates: ctx.candidates,
    dropped: ctx.dropped,
    // The model's flag, or spec 015's injury terms: the referral line of spec 015 AC13.
    painMentioned:
      reading.painMentioned ||
      reading.signals.includes('injury') ||
      assistantSafetySignals(input.text).includes('injury'),
  };
}

const SAFETY_REPLY = {
  self_harm: 'crisis',
  eating_disorder: 'support',
  pregnancy: 'pregnancy',
} as const satisfies Record<string, VoiceSafetyKind>;
