import {
  PlanContainerOriginSchema,
  type PlanContainer,
  type PlanContainerKind,
  type PlanDelete,
  type PlannedMealItem,
  type PlannedOrigin,
  type PlannedWorkout,
} from '@pt/contracts';
import { resolvePlannedOrigin } from '@pt/core';
import { and, asc, eq, gte, inArray, isNull, lte, ne, schema, sql, type Db } from '@pt/db';
import type { Ownership, PlanContainerWrites, PlanWriteResult, Store } from '../deps';

const { planContainers, plannedMealItems, plannedWorkouts, workouts } = schema;

type ItemRow = typeof plannedMealItems.$inferSelect;
type SessionRow = typeof plannedWorkouts.$inferSelect;
type ContainerRow = typeof planContainers.$inferSelect;
type Reader = Pick<Db, 'select'>;
/** The database or a transaction already open (a proposal accepted writes the plan inside its own). */
export type PlanWriter = Pick<Db, 'select' | 'insert' | 'update'>;

function toPlannedItem(row: ItemRow): PlannedMealItem {
  return {
    id: row.id,
    localDate: row.localDate,
    mealType: row.mealType,
    foodId: row.foodId,
    servingId: row.servingId,
    servings: row.servings,
    servingLabel: row.servingLabel,
    grams: row.grams,
    unit: row.quantityUnit,
    label: row.label,
    nutrients: {
      kcal: row.kcal,
      proteinG: row.proteinG,
      carbsG: row.carbsG,
      fatG: row.fatG,
      fiberG: row.fiberG,
    },
    recordedAt: row.recordedAt.toISOString(),
    proposalId: row.proposalId,
    containerId: row.containerId,
    origin: row.origin,
  };
}

function toPlannedWorkout(row: SessionRow): PlannedWorkout {
  return {
    id: row.id,
    localDate: row.localDate,
    startMinute: row.startMinute,
    kind: row.kind,
    activity: row.activity,
    name: row.name,
    minutes: row.minutes,
    isMatch: row.isMatch,
    programSessionId: row.programSessionId,
    repeatWorkoutId: row.repeatWorkoutId,
    recordedAt: row.recordedAt.toISOString(),
    proposalId: row.proposalId,
    containerId: row.containerId,
    origin: row.origin,
  };
}

function toContainer(row: ContainerRow): PlanContainer {
  return {
    id: row.id,
    kind: row.kind,
    origin: PlanContainerOriginSchema.parse(row.origin),
    aiJobId: row.aiJobId,
    fromDate: row.fromDate,
    toDate: row.toDate,
    recordedAt: row.recordedAt.toISOString(),
  };
}

/** The live planned sessions of a range, by day and start time (untimed last). */
async function loadPlannedWorkouts(db: Reader, userId: string, from: string, to: string) {
  const rows = await db
    .select({ row: plannedWorkouts, repeatLive: workouts.id })
    .from(plannedWorkouts)
    .leftJoin(
      workouts,
      and(eq(workouts.id, plannedWorkouts.repeatWorkoutId), isNull(workouts.deletedAt)),
    )
    .where(
      and(
        eq(plannedWorkouts.userId, userId),
        isNull(plannedWorkouts.deletedAt),
        gte(plannedWorkouts.localDate, from),
        lte(plannedWorkouts.localDate, to),
      ),
    )
    .orderBy(
      asc(plannedWorkouts.localDate),
      asc(plannedWorkouts.startMinute),
      asc(plannedWorkouts.recordedAt),
    );
  // A deleted workout to repeat leaves a free gym session with its name (spec 013 Stale links).
  return rows.map(({ row, repeatLive }) => ({
    ...toPlannedWorkout(row),
    repeatWorkoutId: repeatLive ?? null,
  }));
}

/** The deletes of a bulk write grouped by device time: one statement per time (a copy uses one). */
function byRecordedAt(deletes: readonly PlanDelete[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const d of deletes) groups.set(d.recordedAt, [...(groups.get(d.recordedAt) ?? []), d.id]);
  return groups;
}

const ownership = (row: { userId: string } | undefined, userId: string): Ownership =>
  !row ? 'missing' : row.userId === userId ? 'own' : 'other';

const NO_CONTAINER_WRITES: PlanContainerWrites = { upserts: [], deletes: [] };

/** Whether a container id of the write belongs to another user. */
async function containerTaken(tx: PlanWriter, userId: string, writes: PlanContainerWrites) {
  const ids = writes.upserts.map((c) => c.id);
  if (ids.length === 0) return false;
  const taken = await tx
    .select({ id: planContainers.id })
    .from(planContainers)
    .where(and(inArray(planContainers.id, ids), ne(planContainers.userId, userId)))
    .limit(1);
  return taken.length > 0;
}

/**
 * The origin of each container the rows point at (spec 028 AC17): the user's live containers of the
 * kind, with those the write stores and removes.
 */
async function containerOrigins(
  tx: PlanWriter,
  userId: string,
  kind: PlanContainerKind,
  rows: readonly { containerId?: string | null }[],
  writes: PlanContainerWrites,
) {
  const origins = new Map<string, PlannedOrigin>();
  const referenced = [...new Set(rows.flatMap((r) => (r.containerId ? [r.containerId] : [])))];
  if (referenced.length > 0) {
    const live = await tx
      .select({ id: planContainers.id, origin: planContainers.origin })
      .from(planContainers)
      .where(
        and(
          inArray(planContainers.id, referenced),
          eq(planContainers.userId, userId),
          eq(planContainers.kind, kind),
          isNull(planContainers.deletedAt),
        ),
      );
    for (const c of live) origins.set(c.id, c.origin);
  }
  for (const c of writes.upserts) if (c.kind === kind) origins.set(c.id, c.origin);
  for (const d of writes.deletes) origins.delete(d.id);
  return (id: string) => {
    const origin = origins.get(id);
    return origin === 'menu' || origin === 'ai' ? origin : null;
  };
}

/**
 * The container and origin stored for each row (spec 028 AC17): a stored row keeps its own; a new
 * row of a proposal is `professional`, else it takes its container's origin, or `manual`. The index
 * of a row that points at a container that is not the user's, or null.
 */
function resolveOrigins(
  rows: readonly { id: string; containerId?: string | null; proposalId?: string | null }[],
  stored: Map<string, { containerId: string | null; origin: PlannedOrigin }>,
  containerOrigin: (id: string) => 'menu' | 'ai' | null,
): { containerId: string | null; origin: PlannedOrigin }[] | { unknownContainer: number } {
  const resolved: { containerId: string | null; origin: PlannedOrigin }[] = [];
  for (const [i, row] of rows.entries()) {
    const own = stored.get(row.id) ?? null;
    if (!own && row.proposalId) {
      resolved.push({ containerId: null, origin: 'professional' });
      continue;
    }
    const origin = resolvePlannedOrigin({
      stored: own,
      containerId: row.containerId,
      containerOrigin,
    });
    if (origin === 'unknown_container') return { unknownContainer: i };
    resolved.push(origin);
  }
  return resolved;
}

/** Stores the containers of a write (the later device time wins) and marks the removed ones. */
async function writeContainersIn(tx: PlanWriter, userId: string, writes: PlanContainerWrites) {
  if (writes.upserts.length > 0) {
    await tx
      .insert(planContainers)
      .values(
        writes.upserts.map((c) => ({
          id: c.id,
          userId,
          kind: c.kind,
          origin: c.origin,
          aiJobId: c.aiJobId,
          fromDate: c.fromDate,
          toDate: c.toDate,
          recordedAt: new Date(c.recordedAt),
        })),
      )
      .onConflictDoUpdate({
        target: planContainers.id,
        set: {
          fromDate: sql`excluded.from_date`,
          toDate: sql`excluded.to_date`,
          recordedAt: sql`excluded.recorded_at`,
          deletedAt: null,
          updatedAt: sql`now()`,
        },
        setWhere: sql`${planContainers.userId} = ${userId} and ${planContainers.recordedAt} <= excluded.recorded_at`,
      });
  }
  for (const [recordedAt, group] of byRecordedAt(writes.deletes)) {
    const at = new Date(recordedAt);
    await tx
      .update(planContainers)
      .set({
        deletedAt: sql`coalesce(${planContainers.deletedAt}, now())`,
        recordedAt: at,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          inArray(planContainers.id, group),
          eq(planContainers.userId, userId),
          lte(planContainers.recordedAt, at),
        ),
      );
  }
}

/**
 * The planned items of a bulk write, inside a transaction already open: refuses an id of another user
 * (`id_taken`), applies the deletes and the upserts (the later device time wins, also against a delete)
 * and returns the rows written that are live. An update keeps the item's proposal ("Propuesto por",
 * spec 022 D27), its container and its origin (spec 028 AC17); the write's containers go first, so its
 * rows can point at them. Nothing is written when a row points at a container that is not the user's.
 */
export async function writeMealItemsIn(
  tx: PlanWriter,
  userId: string,
  rows: readonly PlannedMealItem[],
  deletes: readonly PlanDelete[],
  containers: PlanContainerWrites = NO_CONTAINER_WRITES,
): Promise<PlanWriteResult<PlannedMealItem>> {
  const ids = rows.map((r) => r.id);
  if (ids.length > 0) {
    const taken = await tx
      .select({ id: plannedMealItems.id })
      .from(plannedMealItems)
      .where(and(inArray(plannedMealItems.id, ids), ne(plannedMealItems.userId, userId)))
      .limit(1);
    if (taken.length > 0) return 'id_taken';
  }
  if (await containerTaken(tx, userId, containers)) return 'id_taken';
  const stored = new Map(
    ids.length === 0
      ? []
      : (
          await tx
            .select({
              id: plannedMealItems.id,
              containerId: plannedMealItems.containerId,
              origin: plannedMealItems.origin,
            })
            .from(plannedMealItems)
            .where(and(inArray(plannedMealItems.id, ids), eq(plannedMealItems.userId, userId)))
        ).map((r) => [r.id, r] as const),
  );
  const origins = resolveOrigins(
    rows,
    stored,
    await containerOrigins(tx, userId, 'meal', rows, containers),
  );
  if (!Array.isArray(origins)) return origins;

  await writeContainersIn(tx, userId, containers);
  for (const [recordedAt, group] of byRecordedAt(deletes)) {
    const at = new Date(recordedAt);
    await tx
      .update(plannedMealItems)
      .set({
        deletedAt: sql`coalesce(${plannedMealItems.deletedAt}, now())`,
        recordedAt: at,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          inArray(plannedMealItems.id, group),
          eq(plannedMealItems.userId, userId),
          lte(plannedMealItems.recordedAt, at),
        ),
      );
  }
  if (ids.length === 0) return [];
  await tx
    .insert(plannedMealItems)
    .values(
      rows.map((r, i) => ({
        id: r.id,
        userId,
        localDate: r.localDate,
        mealType: r.mealType,
        foodId: r.foodId,
        servingId: r.servingId,
        servings: r.servings,
        servingLabel: r.servingLabel,
        label: r.label,
        grams: r.grams,
        quantityUnit: r.unit,
        kcal: r.nutrients.kcal,
        proteinG: r.nutrients.proteinG,
        carbsG: r.nutrients.carbsG,
        fatG: r.nutrients.fatG,
        fiberG: r.nutrients.fiberG,
        proposalId: r.proposalId ?? null,
        // An update keeps the stored container and origin: they are left out of `set` below.
        containerId: origins[i]!.containerId,
        origin: origins[i]!.origin,
        recordedAt: new Date(r.recordedAt),
      })),
    )
    .onConflictDoUpdate({
      target: plannedMealItems.id,
      set: {
        localDate: sql`excluded.local_date`,
        mealType: sql`excluded.meal_type`,
        foodId: sql`excluded.food_id`,
        servingId: sql`excluded.serving_id`,
        servings: sql`excluded.servings`,
        servingLabel: sql`excluded.serving_label`,
        label: sql`excluded.label`,
        grams: sql`excluded.grams`,
        quantityUnit: sql`excluded.quantity_unit`,
        kcal: sql`excluded.kcal`,
        proteinG: sql`excluded.protein_g`,
        carbsG: sql`excluded.carbs_g`,
        fatG: sql`excluded.fat_g`,
        fiberG: sql`excluded.fiber_g`,
        recordedAt: sql`excluded.recorded_at`,
        deletedAt: null,
        updatedAt: sql`now()`,
      },
      // The later device time wins, also against a delete; another user's id is never touched.
      setWhere: sql`${plannedMealItems.userId} = ${userId} and ${plannedMealItems.recordedAt} <= excluded.recorded_at`,
    });
  const written = await tx
    .select()
    .from(plannedMealItems)
    .where(
      and(
        inArray(plannedMealItems.id, ids),
        eq(plannedMealItems.userId, userId),
        isNull(plannedMealItems.deletedAt),
      ),
    );
  const byId = new Map(written.map((row) => [row.id, toPlannedItem(row)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** The same for planned sessions (spec 013 AC23). */
export async function writeWorkoutsIn(
  tx: PlanWriter,
  userId: string,
  rows: readonly PlannedWorkout[],
  deletes: readonly PlanDelete[],
  containers: PlanContainerWrites = NO_CONTAINER_WRITES,
): Promise<PlanWriteResult<PlannedWorkout>> {
  const ids = rows.map((r) => r.id);
  if (ids.length > 0) {
    const taken = await tx
      .select({ id: plannedWorkouts.id })
      .from(plannedWorkouts)
      .where(and(inArray(plannedWorkouts.id, ids), ne(plannedWorkouts.userId, userId)))
      .limit(1);
    if (taken.length > 0) return 'id_taken';
  }
  if (await containerTaken(tx, userId, containers)) return 'id_taken';
  const stored = new Map(
    ids.length === 0
      ? []
      : (
          await tx
            .select({
              id: plannedWorkouts.id,
              containerId: plannedWorkouts.containerId,
              origin: plannedWorkouts.origin,
            })
            .from(plannedWorkouts)
            .where(and(inArray(plannedWorkouts.id, ids), eq(plannedWorkouts.userId, userId)))
        ).map((r) => [r.id, r] as const),
  );
  const origins = resolveOrigins(
    rows,
    stored,
    await containerOrigins(tx, userId, 'training', rows, containers),
  );
  if (!Array.isArray(origins)) return origins;

  await writeContainersIn(tx, userId, containers);
  for (const [recordedAt, group] of byRecordedAt(deletes)) {
    const at = new Date(recordedAt);
    await tx
      .update(plannedWorkouts)
      .set({
        deletedAt: sql`coalesce(${plannedWorkouts.deletedAt}, now())`,
        recordedAt: at,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          inArray(plannedWorkouts.id, group),
          eq(plannedWorkouts.userId, userId),
          lte(plannedWorkouts.recordedAt, at),
        ),
      );
  }
  if (ids.length === 0) return [];
  await tx
    .insert(plannedWorkouts)
    .values(
      rows.map((r, i) => ({
        id: r.id,
        userId,
        localDate: r.localDate,
        startMinute: r.startMinute,
        kind: r.kind,
        activity: r.activity,
        name: r.name,
        minutes: r.minutes,
        isMatch: r.isMatch,
        programSessionId: r.programSessionId,
        repeatWorkoutId: r.repeatWorkoutId,
        proposalId: r.proposalId ?? null,
        containerId: origins[i]!.containerId,
        origin: origins[i]!.origin,
        recordedAt: new Date(r.recordedAt),
      })),
    )
    .onConflictDoUpdate({
      target: plannedWorkouts.id,
      set: {
        localDate: sql`excluded.local_date`,
        startMinute: sql`excluded.start_minute`,
        kind: sql`excluded.kind`,
        activity: sql`excluded.activity`,
        name: sql`excluded.name`,
        minutes: sql`excluded.minutes`,
        isMatch: sql`excluded.is_match`,
        programSessionId: sql`excluded.program_session_id`,
        repeatWorkoutId: sql`excluded.repeat_workout_id`,
        recordedAt: sql`excluded.recorded_at`,
        deletedAt: null,
        updatedAt: sql`now()`,
      },
      setWhere: sql`${plannedWorkouts.userId} = ${userId} and ${plannedWorkouts.recordedAt} <= excluded.recorded_at`,
    });
  const written = await tx
    .select()
    .from(plannedWorkouts)
    .where(
      and(
        inArray(plannedWorkouts.id, ids),
        eq(plannedWorkouts.userId, userId),
        isNull(plannedWorkouts.deletedAt),
      ),
    );
  const byId = new Map(written.map((row) => [row.id, toPlannedWorkout(row)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

type PlanStore = Pick<
  Store,
  | 'listPlan'
  | 'writePlannedMealItems'
  | 'writePlannedWorkouts'
  | 'plannedItemOwner'
  | 'plannedWorkoutOwner'
  | 'workoutOwner'
>;

/**
 * The weekly planner (spec 013), on Drizzle. Bulk writes run in one transaction with one statement per
 * kind of change; the later `recordedAt` of a row wins, also against a delete (a tombstone, AC23).
 */
export function createPlanStore(db: Db): PlanStore {
  return {
    async listPlan(userId, from, to) {
      const [items, sessions, containers] = await Promise.all([
        db
          .select()
          .from(plannedMealItems)
          .where(
            and(
              eq(plannedMealItems.userId, userId),
              isNull(plannedMealItems.deletedAt),
              gte(plannedMealItems.localDate, from),
              lte(plannedMealItems.localDate, to),
            ),
          )
          .orderBy(asc(plannedMealItems.localDate), asc(plannedMealItems.recordedAt)),
        loadPlannedWorkouts(db, userId, from, to),
        // The live containers whose days overlap the range (spec 028).
        db
          .select()
          .from(planContainers)
          .where(
            and(
              eq(planContainers.userId, userId),
              isNull(planContainers.deletedAt),
              lte(planContainers.fromDate, to),
              gte(planContainers.toDate, from),
            ),
          )
          .orderBy(asc(planContainers.fromDate), asc(planContainers.recordedAt)),
      ]);
      return {
        mealItems: items.map(toPlannedItem),
        workouts: sessions,
        containers: containers.map(toContainer),
      };
    },

    async writePlannedMealItems(userId, rows, deletes, containers) {
      return db.transaction((tx) => writeMealItemsIn(tx, userId, rows, deletes, containers));
    },

    async writePlannedWorkouts(userId, rows, deletes, containers) {
      return db.transaction((tx) => writeWorkoutsIn(tx, userId, rows, deletes, containers));
    },

    async plannedItemOwner(userId, id) {
      const [row] = await db
        .select({ userId: plannedMealItems.userId })
        .from(plannedMealItems)
        .where(eq(plannedMealItems.id, id));
      return ownership(row, userId);
    },

    async plannedWorkoutOwner(userId, id) {
      const [row] = await db
        .select({ userId: plannedWorkouts.userId })
        .from(plannedWorkouts)
        .where(eq(plannedWorkouts.id, id));
      return ownership(row, userId);
    },

    async workoutOwner(userId, id) {
      const [row] = await db
        .select({ userId: workouts.userId })
        .from(workouts)
        .where(eq(workouts.id, id));
      return ownership(row, userId);
    },
  };
}

/** The plan for "Descargar mis datos" (AC25): every planned row, deleted ones with their date. */
export async function exportPlan(db: Reader, userId: string) {
  const [items, sessions, containers] = await Promise.all([
    db
      .select()
      .from(plannedMealItems)
      .where(eq(plannedMealItems.userId, userId))
      .orderBy(asc(plannedMealItems.localDate), asc(plannedMealItems.recordedAt)),
    db
      .select()
      .from(plannedWorkouts)
      .where(eq(plannedWorkouts.userId, userId))
      .orderBy(asc(plannedWorkouts.localDate), asc(plannedWorkouts.startMinute)),
    db
      .select()
      .from(planContainers)
      .where(eq(planContainers.userId, userId))
      .orderBy(asc(planContainers.fromDate)),
  ]);
  const deletedAt = (row: { deletedAt: Date | null }) => row.deletedAt?.toISOString() ?? null;
  return {
    mealItems: items.map((row) => ({ ...toPlannedItem(row), deletedAt: deletedAt(row) })),
    workouts: sessions.map((row) => ({ ...toPlannedWorkout(row), deletedAt: deletedAt(row) })),
    containers: containers.map((row) => ({ ...toContainer(row), deletedAt: deletedAt(row) })),
  };
}
