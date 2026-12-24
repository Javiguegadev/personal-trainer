import type { ExportedWeeklyChallenge, UserAchievement } from '@pt/contracts';
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, schema, type Db } from '@pt/db';
import type { Store, StoredChallenges } from '../deps';

const { weeklyChallenges, userAchievements, profiles, workouts, plannedMealItems, foods } = schema;

const toWeek = (row: typeof weeklyChallenges.$inferSelect): StoredChallenges => ({
  weekStart: row.weekStart,
  offers: row.offers,
  chosenKind: row.chosenKind,
  completedOn: row.completedOn,
  points: row.points,
  seen: row.seenAt !== null,
});

const ofWeek = (userId: string, weekStart: string) =>
  and(eq(weeklyChallenges.userId, userId), eq(weeklyChallenges.weekStart, weekStart));

/** The challenges and achievements for "Descargar mis datos" (spec 036 AC18). */
export async function exportChallenges(
  db: Db,
  userId: string,
): Promise<{
  weeklyChallenges: ExportedWeeklyChallenge[];
  achievements: UserAchievement[];
  challengesEnabled: boolean;
}> {
  const [weeks, achievements, [profile]] = await Promise.all([
    db
      .select()
      .from(weeklyChallenges)
      .where(eq(weeklyChallenges.userId, userId))
      .orderBy(asc(weeklyChallenges.weekStart)),
    db
      .select()
      .from(userAchievements)
      .where(eq(userAchievements.userId, userId))
      .orderBy(asc(userAchievements.earnedOn)),
    db
      .select({ enabled: profiles.challengesEnabled })
      .from(profiles)
      .where(eq(profiles.id, userId)),
  ]);
  return {
    weeklyChallenges: weeks.map((row) => ({
      weekStart: row.weekStart,
      offers: row.offers,
      chosenKind: row.chosenKind,
      completedOn: row.completedOn,
      points: row.points,
      rulesVersion: row.rulesVersion,
      createdAt: row.createdAt.toISOString(),
    })),
    achievements: achievements.map(({ code, earnedOn, points }) => ({ code, earnedOn, points })),
    challengesEnabled: profile?.enabled ?? true,
  };
}

/** The weekly challenges and the achievements (spec 036). */
export function createChallengeStore(
  db: Db,
): Pick<
  Store,
  | 'getChallengesEnabled'
  | 'setChallengesEnabled'
  | 'listChallengeWeeks'
  | 'insertChallengeWeek'
  | 'chooseChallenge'
  | 'completeChallenge'
  | 'listAchievements'
  | 'addAchievements'
  | 'listPlannedMealTimes'
  | 'getAchievementHistory'
  | 'markChallengesSeen'
> {
  return {
    async getChallengesEnabled(userId) {
      const [row] = await db
        .select({ enabled: profiles.challengesEnabled })
        .from(profiles)
        .where(eq(profiles.id, userId));
      return row?.enabled ?? null;
    },

    async setChallengesEnabled(userId, enabled, at) {
      const updated = await db
        .update(profiles)
        .set({ challengesEnabled: enabled, updatedAt: at })
        .where(eq(profiles.id, userId))
        .returning({ id: profiles.id });
      return updated.length > 0;
    },

    async listChallengeWeeks(userId) {
      const rows = await db
        .select()
        .from(weeklyChallenges)
        .where(eq(weeklyChallenges.userId, userId))
        .orderBy(desc(weeklyChallenges.weekStart));
      return rows.map(toWeek);
    },

    async insertChallengeWeek(userId, week, at) {
      await db
        .insert(weeklyChallenges)
        .values({ userId, ...week, createdAt: at })
        // Two first reads at once: the first one stored wins, the second reads it back.
        .onConflictDoNothing({ target: [weeklyChallenges.userId, weeklyChallenges.weekStart] });
      const [row] = await db.select().from(weeklyChallenges).where(ofWeek(userId, week.weekStart));
      return toWeek(row!);
    },

    async chooseChallenge(userId, weekStart, kind) {
      const updated = await db
        .update(weeklyChallenges)
        .set({ chosenKind: kind })
        .where(and(ofWeek(userId, weekStart), isNull(weeklyChallenges.completedOn)))
        .returning({ id: weeklyChallenges.id });
      return updated.length > 0;
    },

    async completeChallenge(userId, { weekStart, kind, completedOn, points }) {
      const updated = await db
        .update(weeklyChallenges)
        .set({ completedOn, points })
        .where(
          and(
            ofWeek(userId, weekStart),
            // Another device may have changed the choice since it was read.
            eq(weeklyChallenges.chosenKind, kind),
            isNull(weeklyChallenges.completedOn),
          ),
        )
        .returning({ id: weeklyChallenges.id });
      return updated.length > 0;
    },

    async listAchievements(userId) {
      const rows = await db
        .select()
        .from(userAchievements)
        .where(eq(userAchievements.userId, userId));
      return rows.map((row) => ({
        code: row.code,
        earnedOn: row.earnedOn,
        points: row.points,
        seen: row.seenAt !== null,
      }));
    },

    async addAchievements(userId, achievements, at) {
      if (achievements.length === 0) return;
      await db
        .insert(userAchievements)
        .values(achievements.map((a) => ({ ...a, userId, createdAt: at })))
        .onConflictDoNothing();
    },

    async listPlannedMealTimes(userId, from, to) {
      const rows = await db
        .select({
          localDate: plannedMealItems.localDate,
          createdAt: plannedMealItems.createdAt,
          recordedAt: plannedMealItems.recordedAt,
        })
        .from(plannedMealItems)
        .where(
          and(
            eq(plannedMealItems.userId, userId),
            gte(plannedMealItems.localDate, from),
            lte(plannedMealItems.localDate, to),
            isNull(plannedMealItems.deletedAt),
          ),
        );
      return rows.map((r) => ({
        localDate: r.localDate,
        plannedAt: (r.createdAt < r.recordedAt ? r.createdAt : r.recordedAt).toISOString(),
      }));
    },

    async getAchievementHistory(userId) {
      const [days, [recipe]] = await Promise.all([
        db
          .selectDistinct({ day: workouts.localDate })
          .from(workouts)
          .where(
            and(
              eq(workouts.userId, userId),
              isNull(workouts.deletedAt),
              // An imported copy is not the user logging (spec 027 D18).
              ne(workouts.inputMethod, 'health_import'),
            ),
          ),
        db
          .select({ createdAt: foods.createdAt })
          .from(foods)
          .where(
            and(
              eq(foods.ownerId, userId),
              eq(foods.origin, 'recipe'),
              // A copy from the community is not the user's own.
              isNull(foods.basedOnRecipeId),
            ),
          )
          .orderBy(asc(foods.createdAt))
          .limit(1),
      ]);
      return {
        workoutDays: days.map((r) => r.day),
        firstRecipeOn: recipe?.createdAt.toISOString().slice(0, 10) ?? null,
      };
    },

    async markChallengesSeen(userId, { challenges, achievements }, at) {
      await Promise.all([
        challenges.length > 0
          ? db
              .update(weeklyChallenges)
              .set({ seenAt: at })
              .where(
                and(
                  eq(weeklyChallenges.userId, userId),
                  inArray(weeklyChallenges.weekStart, challenges),
                  isNull(weeklyChallenges.seenAt),
                ),
              )
          : null,
        achievements.length > 0
          ? db
              .update(userAchievements)
              .set({ seenAt: at })
              .where(
                and(
                  eq(userAchievements.userId, userId),
                  inArray(userAchievements.code, achievements),
                  isNull(userAchievements.seenAt),
                ),
              )
          : null,
      ]);
    },
  };
}
