import { randomUUID } from 'node:crypto';
import { SafetyFlagSchema } from '@pt/contracts';
import { addDays, clearImportedSleep, type StoredWorkoutForImport } from '@pt/core';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  schema,
  sql,
  type Db,
  type SQL,
} from '@pt/db';
import type { LatestWeightFollow, Store } from '../deps';

const { bodyMeasurements, dailyCheckins, profiles, workouts } = schema;

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type ProfileRow = typeof profiles.$inferSelect;

/** `followLatestWeight` of the main store: the profile follows the most recent weight (spec 003). */
export type FollowLatestWeight = (
  tx: Tx,
  userId: string,
  profile: ProfileRow,
  follow: LatestWeightFollow,
  at: Date,
) => Promise<unknown>;

const sortedDays = (days: readonly string[]) => [...new Set(days)].sort();

/** The health import of spec 027: one transaction per sync, rules in `planHealthImport` of @pt/core. */
export function createHealthStore(
  db: Db,
  followLatestWeight: FollowLatestWeight,
): Pick<Store, 'importHealth' | 'deleteImportedHealth'> {
  const lockProfile = async (tx: Tx, userId: string) => {
    // The row lock serialises the writes of one user (two syncs, a sync and a weight).
    const [profile] = await tx.select().from(profiles).where(eq(profiles.id, userId)).for('update');
    return profile;
  };

  return {
    async importHealth(userId, request, plan, follow, at) {
      return db.transaction(async (tx) => {
        const profile = await lockProfile(tx, userId);
        if (!profile) return null;

        const sleepDays = sortedDays(request.sleep.map((d) => d.localDate));
        const weightDays = sortedDays(request.weights.map((d) => d.localDate));
        const workoutDays = sortedDays(request.workouts.map((w) => w.localDate));
        const storeIds = [
          ...new Set([...request.workouts.map((w) => w.externalId), ...request.deletedWorkoutIds]),
        ];

        const workoutRows: SQL[] = [];
        if (workoutDays.length > 0) {
          // A workout that crosses midnight overlaps one of the day before or after.
          workoutRows.push(
            and(
              gte(workouts.localDate, addDays(workoutDays[0]!, -1)),
              lte(workouts.localDate, addDays(workoutDays.at(-1)!, 1)),
            )!,
          );
        }
        if (storeIds.length > 0) {
          workoutRows.push(
            and(
              eq(workouts.importPlatform, request.platform),
              inArray(workouts.externalId, storeIds),
            )!,
          );
        }

        const [checkins, weights, before, workoutList] = await Promise.all([
          sleepDays.length === 0
            ? []
            : tx
                .select()
                .from(dailyCheckins)
                .where(
                  and(
                    eq(dailyCheckins.userId, userId),
                    inArray(dailyCheckins.localDate, sleepDays),
                  ),
                ),
          weightDays.length === 0
            ? []
            : tx
                .select()
                .from(bodyMeasurements)
                .where(
                  and(
                    eq(bodyMeasurements.userId, userId),
                    gte(bodyMeasurements.localDate, weightDays[0]!),
                    lte(bodyMeasurements.localDate, weightDays.at(-1)!),
                  ),
                ),
          // The 3 % rule compares with the latest weight before, whatever its age (D17).
          weightDays.length === 0
            ? []
            : tx
                .select()
                .from(bodyMeasurements)
                .where(
                  and(
                    eq(bodyMeasurements.userId, userId),
                    lt(bodyMeasurements.localDate, weightDays[0]!),
                  ),
                )
                .orderBy(desc(bodyMeasurements.localDate))
                .limit(1),
          workoutRows.length === 0
            ? []
            : tx
                .select({
                  id: workouts.id,
                  localDate: workouts.localDate,
                  startedAt: workouts.startedAt,
                  minutes: workouts.minutes,
                  inputMethod: workouts.inputMethod,
                  importPlatform: workouts.importPlatform,
                  externalId: workouts.externalId,
                  deletedAt: workouts.deletedAt,
                })
                .from(workouts)
                .where(and(eq(workouts.userId, userId), or(...workoutRows))),
        ]);

        const written = plan({
          safetyFlags: profile.safetyFlags.flatMap((v) => {
            const flag = SafetyFlagSchema.safeParse(v);
            return flag.success ? [flag.data] : [];
          }),
          checkins: checkins.map((c) => ({
            localDate: c.localDate,
            sleepMinutes: c.sleepMinutes,
            stress: c.stress,
            workShift: c.workShift,
            source: c.source,
            recordedAt: c.recordedAt.toISOString(),
            deleted: c.deletedAt !== null,
          })),
          profileWeightKg: profile.weightKg,
          weights: [...before, ...weights].map((w) => ({
            localDate: w.localDate,
            weightKg: w.weightKg,
            source: w.source,
          })),
          workouts: workoutList.map((w): StoredWorkoutForImport => ({
            id: w.id,
            localDate: w.localDate,
            startedAt: w.startedAt.toISOString(),
            minutes: w.minutes,
            inputMethod: w.inputMethod,
            importPlatform: w.importPlatform,
            externalId: w.externalId,
            deleted: w.deletedAt !== null,
          })),
        });

        for (const day of written.sleep.insert) {
          // A check-in the user saved meanwhile keeps the day.
          await tx
            .insert(dailyCheckins)
            .values({
              userId,
              localDate: day.localDate,
              sleepMinutes: day.minutes,
              source: 'health_import',
              recordedAt: new Date(day.recordedAt),
            })
            .onConflictDoNothing();
        }
        for (const day of written.sleep.update) {
          await tx
            .update(dailyCheckins)
            .set({ sleepMinutes: day.minutes, updatedAt: at })
            .where(
              and(
                eq(dailyCheckins.userId, userId),
                eq(dailyCheckins.localDate, day.localDate),
                eq(dailyCheckins.source, 'health_import'),
                isNull(dailyCheckins.deletedAt),
              ),
            );
        }
        for (const day of written.weights.upsert) {
          const entry = {
            weightKg: day.weightKg,
            source: 'health_import' as const,
            recordedAt: new Date(day.recordedAt),
            updatedAt: at,
          };
          await tx
            .insert(bodyMeasurements)
            .values({ userId, localDate: day.localDate, ...entry })
            .onConflictDoUpdate({
              target: [bodyMeasurements.userId, bodyMeasurements.localDate],
              set: entry,
              // A typed weight is never replaced (AC11).
              setWhere: eq(bodyMeasurements.source, 'health_import'),
            });
        }
        if (written.workouts.insert.length > 0) {
          await tx
            .insert(workouts)
            .values(
              written.workouts.insert.map((w) => ({
                id: randomUUID(),
                userId,
                localDate: w.localDate,
                kind: w.kind,
                activity: w.activity,
                name: w.name,
                startedAt: new Date(w.startedAt),
                minutes: w.minutes,
                sessionRpe: null,
                inputMethod: 'health_import' as const,
                importPlatform: request.platform,
                externalId: w.externalId,
                originName: w.originName,
                recordedAt: new Date(request.recordedAt),
              })),
            )
            // Another sync that imported the same store id first keeps it (AC14).
            .onConflictDoNothing();
        }
        const deleted = written.workouts.delete.map((d) => d.id);
        if (deleted.length > 0) {
          // `recorded_at` stays: an edit the user made offline before still wins when it arrives.
          await tx
            .update(workouts)
            .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
            .where(
              and(
                eq(workouts.userId, userId),
                inArray(workouts.id, deleted),
                eq(workouts.inputMethod, 'health_import'),
                isNull(workouts.deletedAt),
              ),
            );
        }

        if (written.weights.upsert.length > 0) {
          await followLatestWeight(tx, userId, profile, follow, at);
        }
        return { plan: written };
      });
    },

    async deleteImportedHealth(userId, follow, at) {
      return db.transaction(async (tx) => {
        const profile = await lockProfile(tx, userId);
        if (!profile) return null;

        const weights = await tx
          .delete(bodyMeasurements)
          .where(
            and(eq(bodyMeasurements.userId, userId), eq(bodyMeasurements.source, 'health_import')),
          )
          .returning({ localDate: bodyMeasurements.localDate });

        const checkins = await tx
          .select()
          .from(dailyCheckins)
          .where(and(eq(dailyCheckins.userId, userId), eq(dailyCheckins.source, 'health_import')));
        let sleepDays = 0;
        for (const checkin of checkins) {
          const day = and(
            eq(dailyCheckins.userId, userId),
            eq(dailyCheckins.localDate, checkin.localDate),
          );
          const change = clearImportedSleep(checkin);
          if (change === 'keep') continue;
          if (checkin.deletedAt === null) sleepDays += 1;
          // No tombstone: connecting again reads the day again (D7).
          if (change === 'delete') await tx.delete(dailyCheckins).where(day);
          else
            await tx
              .update(dailyCheckins)
              .set({ ...change, updatedAt: at })
              .where(day);
        }

        // Tombstones too (D7); a workout the user edited is theirs (`activity`) and stays.
        const removed = await tx
          .delete(workouts)
          .where(and(eq(workouts.userId, userId), eq(workouts.inputMethod, 'health_import')))
          .returning({ deletedAt: workouts.deletedAt });

        if (weights.length > 0) await followLatestWeight(tx, userId, profile, follow, at);
        return {
          sleepDays,
          weights: weights.length,
          workouts: removed.filter((w) => w.deletedAt === null).length,
        };
      });
    },
  };
}
