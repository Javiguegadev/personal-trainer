import {
  PLAN_LIMITS,
  type Locale,
  type PlanContainer,
  type PlanDelete,
  type PlanMealChangesRequest,
  type PlannedMealItem,
  type PlannedWorkout,
  type PlanWorkoutChangesRequest,
} from '@pt/contracts';
import { plannedItemToUpsert, plannedWorkoutToUpsert } from './items';

/**
 * One queue scope of a change: the planned rows to store and the ids to delete, and the plan containers
 * stored or removed with them (spec 028: `meal` ones with the planned meals, `training` ones with the
 * sessions).
 */
export interface PlanSide<R> {
  upserts: R[];
  deletes: PlanDelete[];
  containers?: PlanContainer[];
  containerDeletes?: PlanDelete[];
}

/**
 * A change of the plan (spec 013 AC22): the planned rows to store and the ids to delete, per queue
 * scope (meals in `food`, sessions in `training`). Rows, not upserts, so the same value feeds the
 * optimistic cache and the bulk writes.
 */
export interface PlanChanges {
  mealItems: PlanSide<PlannedMealItem>;
  workouts: PlanSide<PlannedWorkout>;
}

export const EMPTY_PLAN_CHANGES: PlanChanges = {
  mealItems: { upserts: [], deletes: [] },
  workouts: { upserts: [], deletes: [] },
};

const sideIsEmpty = (side: PlanSide<unknown>) =>
  side.upserts.length === 0 &&
  side.deletes.length === 0 &&
  (side.containers?.length ?? 0) === 0 &&
  (side.containerDeletes?.length ?? 0) === 0;

export function isEmptyPlanChanges(changes: PlanChanges): boolean {
  return sideIsEmpty(changes.mealItems) && sideIsEmpty(changes.workouts);
}

type Op<R> = { type: 'upsert'; row: R } | { type: 'delete'; del: PlanDelete };

/** Rows and deletes of one kind, the last change of each id winning. */
function mergeOps<R extends { id: string }>(
  parts: readonly { upserts: readonly R[]; deletes: readonly PlanDelete[] }[],
): { upserts: R[]; deletes: PlanDelete[] } {
  const ops = new Map<string, Op<R>>();
  for (const part of parts) {
    for (const del of part.deletes) {
      ops.delete(del.id);
      ops.set(del.id, { type: 'delete', del });
    }
    for (const row of part.upserts) {
      ops.delete(row.id);
      ops.set(row.id, { type: 'upsert', row });
    }
  }
  const upserts: R[] = [];
  const deletes: PlanDelete[] = [];
  for (const op of ops.values()) {
    if (op.type === 'upsert') upserts.push(op.row);
    else deletes.push(op.del);
  }
  return { upserts, deletes };
}

/** One side of the changes, the last change of each row and of each container winning. */
function mergeSide<R extends { id: string }>(sides: readonly PlanSide<R>[]): PlanSide<R> {
  const rows = mergeOps(sides);
  const containers = mergeOps(
    sides.map((side) => ({
      upserts: side.containers ?? [],
      deletes: side.containerDeletes ?? [],
    })),
  );
  if (containers.upserts.length === 0 && containers.deletes.length === 0) return rows;
  return { ...rows, containers: containers.upserts, containerDeletes: containers.deletes };
}

/** The changes one after the other: a later change of an id replaces an earlier one. */
export function mergePlanChanges(...changes: readonly PlanChanges[]): PlanChanges {
  return {
    mealItems: mergeSide(changes.map((c) => c.mealItems)),
    workouts: mergeSide(changes.map((c) => c.workouts)),
  };
}

const stamp = <T extends { recordedAt: string }>(rows: readonly T[], recordedAt: string) =>
  rows.map((row) => ({ ...row, recordedAt }));

function stampSide<R extends { recordedAt: string }>(
  side: PlanSide<R>,
  recordedAt: string,
): PlanSide<R> {
  const stamped: PlanSide<R> = {
    upserts: stamp(side.upserts, recordedAt),
    deletes: stamp(side.deletes, recordedAt),
  };
  if (side.containers) stamped.containers = stamp(side.containers, recordedAt);
  if (side.containerDeletes) stamped.containerDeletes = stamp(side.containerDeletes, recordedAt);
  return stamped;
}

/** Every row, container and delete with this device time: an undo must win over its change (AC20). */
export function stampChanges(changes: PlanChanges, recordedAt: string): PlanChanges {
  return {
    mealItems: stampSide(changes.mealItems, recordedAt),
    workouts: stampSide(changes.workouts, recordedAt),
  };
}

/** One bulk write: at most `changesMax` changes, the deletes first; containers in the first one. */
export type PlanBatch<R> = PlanSide<R>;

/**
 * Batches of at most `changesMax` changes; the deletes go first, so a replaced day never overflows. The
 * containers go with the first batch, before the rows that point at them (spec 028).
 */
function chunk<R>(side: PlanSide<R>): PlanBatch<R>[] {
  const containers = side.containers ?? [];
  const containerDeletes = side.containerDeletes ?? [];
  const ops: Op<R>[] = [
    ...side.deletes.map((del): Op<R> => ({ type: 'delete', del })),
    ...side.upserts.map((row): Op<R> => ({ type: 'upsert', row })),
  ];
  const first = containers.length + containerDeletes.length;
  const batches: PlanBatch<R>[] = [];
  let start = 0;
  while (start < ops.length || (batches.length === 0 && first > 0)) {
    const room = Math.max(PLAN_LIMITS.changesMax - (batches.length === 0 ? first : 0), 1);
    const slice = ops.slice(start, start + room);
    const batch: PlanBatch<R> = {
      upserts: slice.flatMap((op) => (op.type === 'upsert' ? [op.row] : [])),
      deletes: slice.flatMap((op) => (op.type === 'delete' ? [op.del] : [])),
    };
    if (batches.length === 0 && first > 0) {
      batch.containers = containers;
      batch.containerDeletes = containerDeletes;
    }
    batches.push(batch);
    start += room;
  }
  return batches;
}

/**
 * The bulk writes of a change as rows (AC22): planned meals for the `food` queue scope, planned sessions
 * for the `training` scope, so a planned row is sent before the log that points at it. Big changes (a
 * copied week) are cut at `changesMax`. The rows are what the app shows until the API answers.
 */
export function planChangeBatches(changes: PlanChanges): {
  mealItems: PlanBatch<PlannedMealItem>[];
  workouts: PlanBatch<PlannedWorkout>[];
} {
  const merged = mergePlanChanges(changes);
  return { mealItems: chunk(merged.mealItems), workouts: chunk(merged.workouts) };
}

/** The containers of a batch, only when it has any (older requests stay as they were). */
function containerFields(batch: PlanBatch<unknown>) {
  if (!batch.containers?.length && !batch.containerDeletes?.length) return {};
  return { containers: batch.containers ?? [], containerDeletes: batch.containerDeletes ?? [] };
}

/** The request of a batch of planned items: `POST /me/plan/meal-items`. */
export function planMealRequest(
  batch: PlanBatch<PlannedMealItem>,
  locale: Locale,
): PlanMealChangesRequest {
  return {
    locale,
    upserts: batch.upserts.map(plannedItemToUpsert),
    deletes: batch.deletes,
    ...containerFields(batch),
  };
}

/** The request of a batch of planned sessions: `POST /me/plan/workouts`. */
export function planWorkoutRequest(
  batch: PlanBatch<PlannedWorkout>,
  locale: Locale,
): PlanWorkoutChangesRequest {
  return {
    locale,
    upserts: batch.upserts.map(plannedWorkoutToUpsert),
    deletes: batch.deletes,
    ...containerFields(batch),
  };
}

/** The bulk write requests of a change (AC22), in the order they are sent. */
export function planChangesToRequests(
  changes: PlanChanges,
  locale: Locale,
): { mealItems: PlanMealChangesRequest[]; workouts: PlanWorkoutChangesRequest[] } {
  const batches = planChangeBatches(changes);
  return {
    mealItems: batches.mealItems.map((batch) => planMealRequest(batch, locale)),
    workouts: batches.workouts.map((batch) => planWorkoutRequest(batch, locale)),
  };
}
