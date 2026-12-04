import type {
  Food,
  Locale,
  MealItem,
  MealItemUpsertRequest,
  PlannedMealItem,
  PlannedWorkout,
  Program,
  ProgramUpsertRequest,
  Recipe,
  RecipeUpsertRequest,
  VoiceOperation,
  WeekRequest,
  Workout,
  WorkoutUpsertRequest,
} from '@pt/contracts';
import { itemToRequest, type ItemPlacement } from '../food/item-request';
import { recipeAsFood, buildRecipe } from '../food/recipe';
import { mealItemFromRequest } from '../food/write';
import { mergePlanChanges, stampChanges, type PlanChanges } from '../plan/changes';
import {
  plannedMealItemFromUpsert,
  plannedSessionFor,
  type PlanSessionChoice,
} from '../plan/items';
import { programToRequest } from '../training/program';
import { workoutFromRequest, type LoggableExercise } from '../training/write';
import { weekToRequest } from '../week/typical';

/**
 * Voice commands (spec 021 AC18): the existing writes that apply a confirmed summary, in order, and the
 * writes that undo it. Each write is what the app's mutation of that screen already sends, with the
 * row the screen shows until the API answers (`preview`), so the writes stay offline-safe and
 * idempotent (D2). The undo runs the inverses last operation first; `restampVoiceWrites` gives them
 * the time of the "Deshacer" tap so they win over the writes they undo.
 */

export interface VoiceStamp {
  /** The device time of "Confirmar". */
  recordedAt: string;
  today: string;
  locale: Locale;
  newId: () => string;
  /** When a workout on that day started: the time said, else the default start (the device knows the zone). */
  startedAt: (localDate: string, startTime: string | null) => string;
}

export type VoiceWrite =
  | { type: 'save_meal_item'; id: string; request: MealItemUpsertRequest; preview: MealItem }
  | { type: 'delete_meal_item'; id: string; recordedAt: string }
  /** The plan's two queues (spec 013), every planned change of the command in one write. */
  | { type: 'plan'; changes: PlanChanges }
  | { type: 'save_workout'; id: string; request: WorkoutUpsertRequest; preview: Workout }
  | { type: 'delete_workout'; id: string; recordedAt: string }
  | { type: 'save_recipe'; id: string; request: RecipeUpsertRequest; preview: Recipe }
  /** A recipe is deleted as the food it is (spec 020). */
  | { type: 'delete_food'; food: Food }
  | { type: 'save_program'; id: string; request: ProgramUpsertRequest; preview: Program }
  /** Needs a connection, as "Mi semana" (D6). */
  | { type: 'save_week'; request: WeekRequest };

interface Writes {
  forward: VoiceWrite[];
  /** Already in the order the undo runs them. */
  undo: VoiceWrite[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A row the operation was checked to give: an error here is a bug, never a user's input. */
function invariant<T>(value: T): Exclude<T, { error: unknown }> {
  if (value !== null && typeof value === 'object' && 'error' in value) {
    throw new Error(`voiceWrites: ${String(value.error)}`);
  }
  return value as Exclude<T, { error: unknown }>;
}

const planUpserts = (
  mealItems: PlannedMealItem[],
  workouts: PlannedWorkout[] = [],
): PlanChanges => ({
  mealItems: { upserts: mealItems, deletes: [] },
  workouts: { upserts: workouts, deletes: [] },
});

const planDeletes = (meals: string[], workouts: string[], recordedAt: string): PlanChanges => ({
  mealItems: { upserts: [], deletes: meals.map((id) => ({ id, recordedAt })) },
  workouts: { upserts: [], deletes: workouts.map((id) => ({ id, recordedAt })) },
});

// ── Logged meal items ─────────────────────────────────────────────────────────────────────────────

function placementOf(
  stamp: VoiceStamp,
  localDate: string,
  mealType: MealItem['mealType'],
  plannedItemId: string | null,
): ItemPlacement {
  return {
    localDate,
    mealType,
    recordedAt: stamp.recordedAt,
    today: stamp.today,
    locale: stamp.locale,
    plannedItemId,
  };
}

/** The item written again as it was: the undo of a change or a delete (spec 005 AC11). */
function restoreMealItem(item: MealItem, stamp: VoiceStamp): VoiceWrite {
  return {
    type: 'save_meal_item',
    id: item.id,
    request: itemToRequest(
      item,
      placementOf(stamp, item.localDate, item.mealType, item.plannedItemId),
    ),
    preview: { ...item, recordedAt: stamp.recordedAt },
  };
}

// ── Workouts ──────────────────────────────────────────────────────────────────────────────────────

/** The whole workout as `PUT /me/workouts/:id` takes it, sets included (spec 009 AC23). */
function workoutRequest(
  workout: Workout,
  stamp: VoiceStamp,
  change: Pick<Workout, 'localDate' | 'minutes' | 'sessionRpe' | 'startedAt'> = workout,
): WorkoutUpsertRequest {
  const placement = {
    localDate: change.localDate,
    startedAt: change.startedAt,
    sessionRpe: change.sessionRpe,
    recordedAt: stamp.recordedAt,
    today: stamp.today,
    locale: stamp.locale,
    plannedWorkoutId: workout.plannedWorkoutId,
  };
  if (workout.kind === 'gym') {
    return {
      kind: 'gym',
      name: workout.name,
      minutes: change.minutes,
      exercises: workout.exercises.flatMap((e) =>
        e.exerciseId === null
          ? []
          : [
              {
                exerciseId: e.exerciseId,
                sets: e.sets.map((s) => ({
                  reps: s.reps,
                  weightKg: s.weightKg,
                  durationS: s.durationS,
                  distanceM: s.distanceM,
                  restS: s.restS,
                })),
              },
            ],
      ),
      inputMethod: workout.inputMethod === 'activity' ? 'manual' : workout.inputMethod,
      programSessionId: workout.programSessionId,
      ...placement,
    };
  }
  return {
    kind: workout.kind,
    activity: workout.activity,
    name: workout.name,
    minutes: change.minutes,
    inputMethod: workout.inputMethod === 'text' ? 'text' : 'activity',
    ...placement,
  };
}

function restoreWorkout(workout: Workout, stamp: VoiceStamp): VoiceWrite {
  return {
    type: 'save_workout',
    id: workout.id,
    request: workoutRequest(workout, stamp),
    preview: { ...workout, recordedAt: stamp.recordedAt },
  };
}

/** A workout moved to another day starts at the same time of that day. */
function movedStart(workout: Workout, localDate: string): string {
  const days = Math.round((Date.parse(localDate) - Date.parse(workout.localDate)) / DAY_MS);
  return days === 0
    ? workout.startedAt
    : new Date(Date.parse(workout.startedAt) + days * DAY_MS).toISOString();
}

function newWorkout(
  stamp: VoiceStamp,
  request: WorkoutUpsertRequest,
  exercises: readonly LoggableExercise[],
): Writes {
  const id = stamp.newId();
  const preview = invariant(
    workoutFromRequest(id, request, new Map(exercises.map((e) => [e.id, e]))),
  );
  return {
    forward: [{ type: 'save_workout', id, request, preview }],
    undo: [{ type: 'delete_workout', id, recordedAt: stamp.recordedAt }],
  };
}

// ── One operation ─────────────────────────────────────────────────────────────────────────────────

/** The planned changes of the command, merged into one plan write at the end. */
interface PlanAccumulator {
  plan: PlanChanges[];
  undoPlan: PlanChanges[];
}

function writesOf(op: VoiceOperation, stamp: VoiceStamp, plan: PlanAccumulator): Writes {
  const none: Writes = { forward: [], undo: [] };
  const { recordedAt } = stamp;
  switch (op.kind) {
    case 'log_meal_items': {
      const ids = op.items.map(() => stamp.newId());
      const forward: VoiceWrite[] = op.items.map((item, i) => {
        const id = ids[i]!;
        const request: MealItemUpsertRequest = {
          kind: 'food',
          foodId: item.food.id,
          portion: item.portion,
          // The sentence shortcut's method (spec 007): a command is a spoken or typed sentence.
          inputMethod: 'text',
          ...placementOf(stamp, op.localDate, op.mealType, null),
        };
        const preview = invariant(mealItemFromRequest(id, request, item.food));
        return { type: 'save_meal_item', id, request, preview };
      });
      return {
        forward,
        undo: ids.map((id): VoiceWrite => ({ type: 'delete_meal_item', id, recordedAt })).reverse(),
      };
    }
    case 'plan_meal_items': {
      const rows = op.items.map((item) =>
        invariant(
          plannedMealItemFromUpsert(
            {
              kind: 'food',
              id: stamp.newId(),
              foodId: item.food.id,
              portion: item.portion,
              localDate: op.localDate,
              mealType: op.mealType,
              recordedAt,
            },
            item.food,
          ),
        ),
      );
      plan.plan.push(planUpserts(rows));
      plan.undoPlan.push(planDeletes(rows.map((r) => r.id).reverse(), [], recordedAt));
      return none;
    }
    case 'plan_workout':
    case 'plan_activity': {
      const choice: PlanSessionChoice =
        op.kind === 'plan_activity'
          ? {
              type: 'activity',
              choice: { kind: op.activityKind, activity: op.activity, name: op.name },
              minutes: op.minutes,
              isMatch: op.isMatch,
            }
          : op.programSessionId !== null
            ? { type: 'program', session: { id: op.programSessionId, name: op.name ?? '' } }
            : op.repeatWorkoutId !== null
              ? { type: 'repeat', workout: { id: op.repeatWorkoutId, name: op.name } }
              : { type: 'free', name: op.name };
      const row = plannedSessionFor(choice, {
        id: stamp.newId(),
        localDate: op.localDate,
        startMinute: op.startMinute,
        minutes: op.kind === 'plan_workout' ? op.minutes : null,
        recordedAt,
      });
      plan.plan.push(planUpserts([], [row]));
      plan.undoPlan.push(planDeletes([], [row.id], recordedAt));
      return none;
    }
    case 'log_workout':
      return newWorkout(
        stamp,
        {
          kind: 'gym',
          name: op.name,
          minutes: op.minutes,
          exercises: op.exercises.map((e) => ({
            exerciseId: e.exercise.id,
            sets: e.sets.map((s) => ({ ...s.values, restS: null })),
          })),
          inputMethod: 'text',
          programSessionId: op.programSessionId,
          plannedWorkoutId: null,
          localDate: op.localDate,
          startedAt: stamp.startedAt(op.localDate, op.startTime),
          sessionRpe: op.sessionRpe,
          recordedAt,
          today: stamp.today,
          locale: stamp.locale,
        },
        op.exercises.map((e) => e.exercise),
      );
    case 'log_activity':
      return newWorkout(
        stamp,
        {
          kind: op.activityKind,
          activity: op.activity,
          name: op.name,
          minutes: op.minutes,
          inputMethod: 'text',
          plannedWorkoutId: null,
          localDate: op.localDate,
          startedAt: stamp.startedAt(op.localDate, op.startTime),
          sessionRpe: op.sessionRpe,
          recordedAt,
          today: stamp.today,
          locale: stamp.locale,
        },
        [],
      );
    case 'create_recipe': {
      const id = stamp.newId();
      const request: RecipeUpsertRequest = {
        name: op.name,
        unit: op.unit,
        servings: op.servings,
        totalQuantity: op.totalQuantity,
        servingIds: { one: stamp.newId(), whole: stamp.newId() },
        ingredients: op.ingredients.map((i) => ({
          kind: 'food',
          id: stamp.newId(),
          foodId: i.food.id,
          portion: i.portion,
        })),
        locale: stamp.locale,
      };
      const built = buildRecipe(
        id,
        request,
        new Map(op.ingredients.map((i) => [i.food.id, i.food])),
        new Map(),
      );
      if (!built.ok) throw new Error(`voiceWrites: recipe ${built.error}`);
      const preview: Recipe = {
        food: recipeAsFood(id, request, built.computation, stamp.locale),
        servings: request.servings,
        totalQuantity: request.totalQuantity,
        ingredients: built.ingredients,
        stale: false,
      };
      return {
        forward: [{ type: 'save_recipe', id, request, preview }],
        undo: [{ type: 'delete_food', food: preview.food }],
      };
    }
    case 'edit_meal_item': {
      const { before, after, food } = op;
      const placement = placementOf(stamp, after.localDate, after.mealType, before.plannedItemId);
      let write: VoiceWrite;
      if (after.portion !== null && food !== null) {
        const request: MealItemUpsertRequest = {
          kind: 'food',
          foodId: food.id,
          portion: after.portion,
          // A quick add has no food: its portion is never changed (`validateVoiceOperations`).
          inputMethod: before.inputMethod === 'quick_add' ? 'search' : before.inputMethod,
          ...placement,
        };
        const preview = invariant(mealItemFromRequest(before.id, request, food));
        write = { type: 'save_meal_item', id: before.id, request, preview };
      } else {
        write = {
          type: 'save_meal_item',
          id: before.id,
          request: itemToRequest(before, placement),
          preview: { ...before, localDate: after.localDate, mealType: after.mealType, recordedAt },
        };
      }
      return { forward: [write], undo: [restoreMealItem(before, stamp)] };
    }
    case 'delete_meal_item':
      return {
        forward: [{ type: 'delete_meal_item', id: op.before.id, recordedAt }],
        undo: [restoreMealItem(op.before, stamp)],
      };
    case 'edit_planned_meal': {
      const { before, after, food } = op;
      const row =
        after.portion !== null && food !== null
          ? invariant(
              plannedMealItemFromUpsert(
                {
                  kind: 'food',
                  id: before.id,
                  foodId: food.id,
                  portion: after.portion,
                  localDate: after.localDate,
                  mealType: after.mealType,
                  recordedAt,
                },
                food,
              ),
            )
          : { ...before, localDate: after.localDate, mealType: after.mealType, recordedAt };
      plan.plan.push(planUpserts([row]));
      plan.undoPlan.push(planUpserts([{ ...before, recordedAt }]));
      return none;
    }
    case 'delete_planned_meal':
      plan.plan.push(planDeletes([op.before.id], [], recordedAt));
      plan.undoPlan.push(planUpserts([{ ...op.before, recordedAt }]));
      return none;
    case 'edit_planned_workout':
      plan.plan.push(planUpserts([], [{ ...op.before, ...op.after, recordedAt }]));
      plan.undoPlan.push(planUpserts([], [{ ...op.before, recordedAt }]));
      return none;
    case 'delete_planned_workout':
      plan.plan.push(planDeletes([], [op.before.id], recordedAt));
      plan.undoPlan.push(planUpserts([], [{ ...op.before, recordedAt }]));
      return none;
    case 'edit_workout':
    case 'edit_activity': {
      const { before, after } = op;
      const change = { ...after, startedAt: movedStart(before, after.localDate) };
      return {
        forward: [
          {
            type: 'save_workout',
            id: before.id,
            request: workoutRequest(before, stamp, change),
            preview: { ...before, ...change, recordedAt },
          },
        ],
        undo: [restoreWorkout(before, stamp)],
      };
    }
    case 'delete_workout':
    case 'delete_activity':
      return {
        forward: [{ type: 'delete_workout', id: op.before.id, recordedAt }],
        undo: [restoreWorkout(op.before, stamp)],
      };
    case 'edit_routine': {
      const save = (program: typeof op.after): VoiceWrite => ({
        type: 'save_program',
        id: program.id,
        request: programToRequest(program, { recordedAt, locale: stamp.locale }),
        preview: { ...program, recordedAt },
      });
      return { forward: [save(op.after)], undo: [save(op.before)] };
    }
    case 'edit_week': {
      const save = (week: typeof op.after): VoiceWrite => ({
        type: 'save_week',
        request: weekToRequest({ ...week, today: stamp.today }),
      });
      return { forward: [save(op.after)], undo: [save(op.before)] };
    }
  }
}

/**
 * The writes of a confirmed summary (AC18) and of its undo. Operations write in the order said; every
 * planned change goes in one plan write, after the others. The undo restores what each write changed:
 * new rows deleted, deleted rows written back, changed rows, the routine and the week put back.
 */
export function voiceWrites(
  operations: readonly VoiceOperation[],
  stamp: VoiceStamp,
): { writes: VoiceWrite[]; undo: VoiceWrite[] } {
  const acc: PlanAccumulator = { plan: [], undoPlan: [] };
  const undoSteps: VoiceWrite[][] = [];
  const writes: VoiceWrite[] = [];
  for (const op of operations) {
    const step = writesOf(op, stamp, acc);
    writes.push(...step.forward);
    undoSteps.push(step.undo);
  }
  const undo = undoSteps.reverse().flat();
  const planned = mergePlanChanges(...acc.plan);
  if (acc.plan.length > 0) writes.push({ type: 'plan', changes: planned });
  if (acc.undoPlan.length > 0) {
    undo.push({ type: 'plan', changes: mergePlanChanges(...acc.undoPlan.reverse()) });
  }
  return { writes, undo };
}

/** The undo's writes with the time of the "Deshacer" tap, so each wins over the write it undoes. */
export function restampVoiceWrites(
  writes: readonly VoiceWrite[],
  recordedAt: string,
): VoiceWrite[] {
  return writes.map((write): VoiceWrite => {
    switch (write.type) {
      case 'save_meal_item':
      case 'save_workout':
      case 'save_program':
        return {
          ...write,
          request: { ...write.request, recordedAt },
          preview: { ...write.preview, recordedAt },
        } as VoiceWrite;
      case 'delete_meal_item':
      case 'delete_workout':
        return { ...write, recordedAt };
      case 'plan':
        return { type: 'plan', changes: stampChanges(write.changes, recordedAt) };
      case 'save_recipe':
      case 'delete_food':
      case 'save_week':
        return write;
    }
  });
}
