import { INSIGHT_AI_LIMITS, type WeeklyInsights } from '@pt/contracts';
import { and, asc, desc, eq, lt, schema, sql, type Db } from '@pt/db';
import type { Store, StoredWeeklyInsights } from '../deps';

const { weeklyInsights } = schema;

const toInsights = (row: typeof weeklyInsights.$inferSelect): StoredWeeklyInsights => ({
  weekStart: row.weekStart,
  patterns: row.patterns,
  missing: row.missing,
  rulesVersion: row.rulesVersion,
  texts: row.texts,
  createdAt: row.createdAt.toISOString(),
  aiCalls: row.aiCalls,
});

const ofWeek = (userId: string, weekStart: string) =>
  and(eq(weeklyInsights.userId, userId), eq(weeklyInsights.weekStart, weekStart));

/** The insights, oldest first, for "Descargar mis datos" (spec 035 AC16). */
export async function exportWeeklyInsights(db: Db, userId: string): Promise<WeeklyInsights[]> {
  const rows = await db
    .select()
    .from(weeklyInsights)
    .where(eq(weeklyInsights.userId, userId))
    .orderBy(asc(weeklyInsights.weekStart));
  return rows.map(toInsights).map(({ aiCalls: _, ...insights }) => insights);
}

/** The weekly insights (spec 035). */
export function createInsightStore(
  db: Db,
): Pick<
  Store,
  'listWeeklyInsights' | 'insertWeeklyInsights' | 'takeInsightCall' | 'setInsightTexts'
> {
  return {
    async listWeeklyInsights(userId, limit) {
      const rows = await db
        .select()
        .from(weeklyInsights)
        .where(eq(weeklyInsights.userId, userId))
        .orderBy(desc(weeklyInsights.weekStart))
        .limit(limit);
      return rows.map(toInsights);
    },

    async insertWeeklyInsights(userId, draft, at) {
      await db
        .insert(weeklyInsights)
        .values({ userId, ...draft, createdAt: at })
        // Two first reads at once: the first one stored wins, the second reads it back.
        .onConflictDoNothing({ target: [weeklyInsights.userId, weeklyInsights.weekStart] });
      const [row] = await db.select().from(weeklyInsights).where(ofWeek(userId, draft.weekStart));
      return toInsights(row!);
    },

    async takeInsightCall(userId, weekStart) {
      const taken = await db
        .update(weeklyInsights)
        .set({ aiCalls: sql`${weeklyInsights.aiCalls} + 1` })
        .where(
          and(
            ofWeek(userId, weekStart),
            lt(weeklyInsights.aiCalls, INSIGHT_AI_LIMITS.callsPerWeek),
          ),
        )
        .returning({ id: weeklyInsights.id });
      return taken.length > 0;
    },

    async setInsightTexts(userId, weekStart, texts) {
      await db.update(weeklyInsights).set({ texts }).where(ofWeek(userId, weekStart));
    },
  };
}
