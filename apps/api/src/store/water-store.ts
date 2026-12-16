import { WATER_LIMITS, type WaterDay, type WaterEntry } from '@pt/contracts';
import { and, asc, eq, gte, isNotNull, isNull, lt, lte, schema, sql, type Db } from '@pt/db';
import type { Store } from '../deps';

const { waterEntries, waterDays, profiles, mealItems, foods, recipeIngredients } = schema;

type EntryRow = typeof waterEntries.$inferSelect;
type Reader = Pick<Db, 'select'>;

const toEntry = (row: EntryRow): WaterEntry => ({
  id: row.id,
  localDate: row.localDate,
  ml: row.ml,
  drankAt: row.drankAt.toISOString(),
  recordedAt: row.recordedAt.toISOString(),
});

const toDay = (row: typeof waterDays.$inferSelect): WaterDay => ({
  localDate: row.localDate,
  hotDay: row.hotDay,
  recordedAt: row.recordedAt.toISOString(),
});

async function liveEntry(db: Reader, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(waterEntries)
    .where(and(eq(waterEntries.id, id), eq(waterEntries.userId, userId)));
  return row && row.deletedAt === null ? toEntry(row) : null;
}

/** The water counter (spec 023): entries with client ids, the hot-day chip and the own target. */
export function createWaterStore(
  db: Db,
): Pick<
  Store,
  | 'listWaterEntries'
  | 'upsertWaterEntry'
  | 'deleteWaterEntry'
  | 'listWaterFoodDrinks'
  | 'listWaterDays'
  | 'setWaterHotDay'
  | 'getWaterTarget'
  | 'setWaterTarget'
> {
  return {
    async listWaterEntries(userId, from, to) {
      const rows = await db
        .select()
        .from(waterEntries)
        .where(
          and(
            eq(waterEntries.userId, userId),
            gte(waterEntries.localDate, from),
            lte(waterEntries.localDate, to),
            isNull(waterEntries.deletedAt),
          ),
        )
        .orderBy(asc(waterEntries.drankAt));
      return rows.map(toEntry);
    },

    async upsertWaterEntry(userId, entry, at) {
      const update = {
        localDate: entry.localDate,
        ml: entry.ml,
        drankAt: new Date(entry.drankAt),
        recordedAt: new Date(entry.recordedAt),
        deletedAt: null,
      };
      // AC8: the later device time wins, also against a delete; another user's id is never touched.
      await db
        .insert(waterEntries)
        .values({ id: entry.id, userId, ...update })
        .onConflictDoUpdate({
          target: waterEntries.id,
          set: { ...update, updatedAt: sql`now()` },
          setWhere: sql`${waterEntries.userId} = ${userId} and ${waterEntries.recordedAt} <= ${entry.recordedAt}::timestamptz`,
        });
      // D8: no purge job exists, so a write clears the user's old tombstones.
      const purgeBefore = new Date(at.getTime() - WATER_LIMITS.tombstoneDays * 86_400_000);
      await db
        .delete(waterEntries)
        .where(
          and(
            eq(waterEntries.userId, userId),
            isNotNull(waterEntries.deletedAt),
            lt(waterEntries.deletedAt, purgeBefore),
          ),
        );
      return liveEntry(db, userId, entry.id);
    },

    async deleteWaterEntry(userId, id, recordedAt) {
      const at = new Date(recordedAt);
      await db
        .update(waterEntries)
        .set({
          deletedAt: sql`coalesce(${waterEntries.deletedAt}, now())`,
          recordedAt: at,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(waterEntries.id, id),
            eq(waterEntries.userId, userId),
            lte(waterEntries.recordedAt, at),
          ),
        );
      return liveEntry(db, userId, id);
    },

    async listWaterFoodDrinks(userId, from, to) {
      // A recipe counts unless one of its ingredients is alcoholic (D7): read now, never stored.
      const alcoholicIngredient = sql`exists (
        select 1 from ${recipeIngredients}
        join ${foods} as ingredient_food on ingredient_food.id = ${recipeIngredients.foodId}
        where ${recipeIngredients.recipeId} = ${mealItems.foodId}
          and ingredient_food.contains_alcohol)`;
      const rows = await db
        .select({
          mealItemId: mealItems.id,
          localDate: mealItems.localDate,
          mealType: mealItems.mealType,
          label: mealItems.label,
          grams: mealItems.grams,
        })
        .from(mealItems)
        .leftJoin(foods, eq(foods.id, mealItems.foodId))
        .where(
          and(
            eq(mealItems.userId, userId),
            gte(mealItems.localDate, from),
            lte(mealItems.localDate, to),
            isNull(mealItems.deletedAt),
            eq(mealItems.quantityUnit, 'ml'),
            isNotNull(mealItems.grams),
            sql`coalesce(${foods.containsAlcohol}, false) = false`,
            sql`not ${alcoholicIngredient}`,
          ),
        )
        .orderBy(asc(mealItems.localDate), asc(mealItems.recordedAt));
      return rows.map((row) => ({
        mealItemId: row.mealItemId,
        localDate: row.localDate,
        mealType: row.mealType,
        label: row.label,
        ml: Math.round(row.grams ?? 0),
      }));
    },

    async listWaterDays(userId, from, to) {
      const rows = await db
        .select()
        .from(waterDays)
        .where(
          and(
            eq(waterDays.userId, userId),
            gte(waterDays.localDate, from),
            lte(waterDays.localDate, to),
          ),
        )
        .orderBy(asc(waterDays.localDate));
      return rows.map(toDay);
    },

    async setWaterHotDay(userId, day) {
      const values = { hotDay: day.hotDay, recordedAt: new Date(day.recordedAt) };
      // D10: the row stays when the chip is turned off, so an older write cannot turn it back on.
      await db
        .insert(waterDays)
        .values({ userId, localDate: day.localDate, ...values })
        .onConflictDoUpdate({
          target: [waterDays.userId, waterDays.localDate],
          set: { ...values, updatedAt: sql`now()` },
          setWhere: sql`${waterDays.recordedAt} <= ${day.recordedAt}::timestamptz`,
        });
      const [row] = await db
        .select({ hotDay: waterDays.hotDay })
        .from(waterDays)
        .where(and(eq(waterDays.userId, userId), eq(waterDays.localDate, day.localDate)));
      return row?.hotDay ?? false;
    },

    async getWaterTarget(userId) {
      const [row] = await db
        .select({ ml: profiles.waterTargetMl })
        .from(profiles)
        .where(eq(profiles.id, userId));
      return row?.ml ?? null;
    },

    async setWaterTarget(userId, ml, at) {
      const updated = await db
        .update(profiles)
        .set({ waterTargetMl: ml, updatedAt: at })
        .where(eq(profiles.id, userId))
        .returning({ id: profiles.id });
      return updated.length > 0;
    },
  };
}

/** The water data of "Descargar mis datos" (AC13): deleted entries included with their date. */
export async function exportWater(db: Reader, userId: string) {
  const [entries, days, [profile]] = await Promise.all([
    db
      .select()
      .from(waterEntries)
      .where(eq(waterEntries.userId, userId))
      .orderBy(asc(waterEntries.localDate), asc(waterEntries.drankAt)),
    db
      .select()
      .from(waterDays)
      .where(eq(waterDays.userId, userId))
      .orderBy(asc(waterDays.localDate)),
    db.select({ ml: profiles.waterTargetMl }).from(profiles).where(eq(profiles.id, userId)),
  ]);
  return {
    waterEntries: entries.map((row) => ({
      ...toEntry(row),
      deletedAt: row.deletedAt?.toISOString() ?? null,
    })),
    waterDays: days.map(toDay),
    waterTargetMl: profile?.ml ?? null,
  };
}
