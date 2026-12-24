import type {
  MealItem,
  PlanContainer,
  PlanContainerOrigin,
  PlannedMealItem,
  PlannedOrigin,
  PlannedWorkout,
  Workout,
} from '@pt/contracts';
import type { PlanChanges } from './changes';
import { pendingPlannedItems, pendingPlannedWorkouts } from './status';

/**
 * The plan container and the origin of planned rows (spec 028, ADR 006): a menu or an AI plan accepted
 * at once points its rows at a container, so the planner can say where they came from and remove what
 * is left of it in one tap. The API sets the origin; the app only reads it.
 */

/** The container of a proposed menu (AC14): its first to its last day. */
export function menuContainer(
  id: string,
  localDates: readonly string[],
  recordedAt: string,
  /** The AI job of an AI menu (spec 025 part c): origin `ai`; null: the free menu, `menu`. */
  aiJobId: string | null = null,
): PlanContainer {
  const sorted = [...localDates].sort();
  const fromDate = sorted[0] ?? '';
  return {
    id,
    kind: 'meal',
    origin: aiJobId === null ? 'menu' : 'ai',
    aiJobId,
    fromDate,
    toDate: sorted[sorted.length - 1] ?? fromDate,
    recordedAt,
  };
}

/** Where a planned row came from: a row cached by an older app has no origin (AC17). */
export function plannedOriginOf(row: {
  origin?: PlannedOrigin;
  proposalId?: string | null;
}): PlannedOrigin {
  return row.origin ?? (row.proposalId ? 'professional' : 'manual');
}

/** A row made again by hand (a copy): no container, no proposal (AC17). */
export function handMade<R extends { containerId?: string | null; proposalId?: string | null }>(
  row: R,
): R & { containerId: null; origin: 'manual'; proposalId: null } {
  return { ...row, containerId: null, origin: 'manual', proposalId: null };
}

/**
 * The container and origin the API stores for a planned row the app writes (AC17). A row already stored
 * (a tombstone too) keeps its own, whatever the app sends; a new row gets its container's origin, or
 * `manual`. `containerOrigin` finds the user's live containers, those of the same request included;
 * null for an id that is not one of them.
 */
export function resolvePlannedOrigin(input: {
  stored: { containerId: string | null; origin: PlannedOrigin } | null;
  containerId: string | null | undefined;
  containerOrigin: (id: string) => PlanContainerOrigin | null;
}): { containerId: string | null; origin: PlannedOrigin } | 'unknown_container' {
  if (input.stored) {
    return { containerId: input.stored.containerId, origin: input.stored.origin };
  }
  if (input.containerId == null) return { containerId: null, origin: 'manual' };
  const origin = input.containerOrigin(input.containerId);
  return origin === null ? 'unknown_container' : { containerId: input.containerId, origin };
}

/** The container's planned items no log points at, on any of its days (AC16). */
export function pendingContainerItems(
  container: Pick<PlanContainer, 'id'>,
  items: readonly PlannedMealItem[],
  logged: readonly Pick<MealItem, 'plannedItemId'>[],
): PlannedMealItem[] {
  return pendingPlannedItems(
    items.filter((item) => item.containerId === container.id),
    logged,
  );
}

/**
 * "Quitar este menú" (AC16): deletes the container's pending items and marks it removed; logged items
 * and the items added by hand stay. The undo stores them again with the container; stamp it with
 * `stampChanges` at undo time so it wins over the removal.
 */
export function removeContainerChanges(
  container: PlanContainer,
  items: readonly PlannedMealItem[],
  logged: readonly Pick<MealItem, 'plannedItemId'>[],
  recordedAt: string,
): { changes: PlanChanges; undo: PlanChanges; count: number } {
  const pending = pendingContainerItems(container, items, logged);
  return {
    count: pending.length,
    changes: {
      mealItems: {
        upserts: [],
        deletes: pending.map((item) => ({ id: item.id, recordedAt })),
        containerDeletes: [{ id: container.id, recordedAt }],
      },
      workouts: { upserts: [], deletes: [] },
    },
    undo: {
      mealItems: { upserts: pending, deletes: [], containers: [container] },
      workouts: { upserts: [], deletes: [] },
    },
  };
}

/**
 * "Quitar este plan" of a training container (spec 030 AC12): deletes its planned sessions from today
 * on that no workout does, and marks it removed; the routine stays, and so do past and done sessions
 * and those added by hand. The undo stores them again with the container; stamp it with
 * `stampChanges` at undo time.
 */
export function removeTrainingContainerChanges(
  container: PlanContainer,
  sessions: readonly PlannedWorkout[],
  workouts: readonly Pick<Workout, 'plannedWorkoutId'>[],
  today: string,
  recordedAt: string,
): { changes: PlanChanges; undo: PlanChanges; count: number } {
  const pending = pendingPlannedWorkouts(
    sessions.filter((s) => s.containerId === container.id && s.localDate >= today),
    workouts,
  );
  return {
    count: pending.length,
    changes: {
      mealItems: { upserts: [], deletes: [] },
      workouts: {
        upserts: [],
        deletes: pending.map((s) => ({ id: s.id, recordedAt })),
        containerDeletes: [{ id: container.id, recordedAt }],
      },
    },
    undo: {
      mealItems: { upserts: [], deletes: [] },
      workouts: { upserts: pending, deletes: [], containers: [container] },
    },
  };
}
