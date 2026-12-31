import type {
  ActivityDay,
  ConsentKind,
  PlannedActivity,
  SafetyFlag,
  StoredTargets,
  WorkBlock,
} from '@pt/contracts';
import { SafetyFlagSchema } from '@pt/contracts';
import { areasAfterProfileSave } from '@pt/core';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNull,
  lte,
  notInArray,
  schema,
  sql,
  type Db,
} from '@pt/db';
import { FAILED_AI_STATUSES, type LatestWeightFollow, type Store } from '../deps';
import { SafetyEventActionSchema, SafetyEventSourceSchema, type SafetyEvent } from '@pt/contracts';
import { createAiJobStore, exportAiJobs } from './ai-job-store';
import { createBetaStore } from './beta-store';
import { createCheckinStore, exportCheckins } from './checkin-store';
import { createAdaptationStore, exportTrainingAdaptations } from './adaptation-store';
import { createChallengeStore, exportChallenges } from './challenge-store';
import { createInsightStore, exportWeeklyInsights } from './insight-store';
import { createReviewStore, exportWeeklyReviews } from './review-store';
import { createCommunityStore, exportCommunity } from './community-store';
import { createDishStore } from './dish-store';
import { createHealthStore, readHealthMetrics } from './health-store';
import { createFoodStore, exportFoodLog } from './food-store';
import { createPlanStore, exportPlan } from './plan-store';
import { createProStore, exportProfessionals } from './pro-store';
import { createTrainingStore, exportTrainingLog } from './training-store';
import { createStrengthStore, exportStrengthComparison } from './strength-store';
import { createMealPhotoStore, exportMealPhotos } from './meal-photo-store';
import { createMemoryStore, exportMemories } from './memory-store';
import { createPushStore, exportPushDevices } from './push-store';
import { createWaterStore, exportWater } from './water-store';

/** The user's raises and lifts of `ed_soft_stop`, oldest first (spec 017). */
async function loadSafetyEvents(db: Pick<Db, 'select'>, userId: string): Promise<SafetyEvent[]> {
  const rows = await db
    .select()
    .from(schema.safetyEvents)
    .where(eq(schema.safetyEvents.userId, userId))
    .orderBy(asc(schema.safetyEvents.createdAt));
  return rows.map((row) => ({
    flag: 'ed_soft_stop',
    action: SafetyEventActionSchema.parse(row.action),
    source: SafetyEventSourceSchema.parse(row.source),
    createdAt: row.createdAt.toISOString(),
  }));
}

const {
  aiUsage,
  bodyMeasurements,
  consents,
  dietaryPrefs,
  lifestyleProfiles,
  nutritionTargets,
  plannedActivities,
  plannedActivityDays,
  profiles,
  safetyEvents,
  trainingProfiles,
  workBlocks,
} = schema;

type ProfileRow = typeof profiles.$inferSelect;
type PrefsRow = typeof dietaryPrefs.$inferSelect;
type LifestyleRow = typeof lifestyleProfiles.$inferSelect;
type TrainingRow = typeof trainingProfiles.$inferSelect;
type ActivityRow = typeof plannedActivities.$inferSelect;
type DayRow = typeof plannedActivityDays.$inferSelect;
type WorkBlockRow = typeof workBlocks.$inferSelect;
type TargetsRow = typeof nutritionTargets.$inferSelect;
type WeightRow = typeof bodyMeasurements.$inferSelect;
type Reader = Pick<Db, 'select'>;
type Writer = Pick<Db, 'insert' | 'delete'>;

/** What `toProfile` needs besides the profile row: the user's rows of the other profile tables. */
interface ProfileRows {
  lifestyle: LifestyleRow | undefined;
  training: TrainingRow | undefined;
  activities: ActivityRow[];
  days: DayRow[];
  blocks: WorkBlockRow[];
}

/** The rows of the other profile tables, read with `reader` (the db or a transaction). */
async function loadProfileRows(reader: Reader, userId: string): Promise<ProfileRows> {
  const [[lifestyle], [training], activities, days, blocks] = await Promise.all([
    reader.select().from(lifestyleProfiles).where(eq(lifestyleProfiles.userId, userId)),
    reader.select().from(trainingProfiles).where(eq(trainingProfiles.userId, userId)),
    reader
      .select()
      .from(plannedActivities)
      .where(eq(plannedActivities.userId, userId))
      .orderBy(asc(plannedActivities.position)),
    reader
      .select()
      .from(plannedActivityDays)
      .where(eq(plannedActivityDays.userId, userId))
      .orderBy(asc(plannedActivityDays.weekday)),
    reader
      .select()
      .from(workBlocks)
      .where(eq(workBlocks.userId, userId))
      .orderBy(asc(workBlocks.weekday)),
  ]);
  return { lifestyle, training, activities, days, blocks };
}

/**
 * Replaces the training list with its days (spec 002 AC5, spec 010 AC4). The list is small (at most 6
 * rows with 7 days each) and has no history; deleting an activity cascades to its days.
 */
async function replaceActivities(
  tx: Writer,
  userId: string,
  activities: readonly PlannedActivity[],
): Promise<void> {
  await tx.delete(plannedActivities).where(eq(plannedActivities.userId, userId));
  if (activities.length === 0) return;
  const inserted = await tx
    .insert(plannedActivities)
    .values(
      activities.map(({ days: _, ...activity }, position) => ({ userId, ...activity, position })),
    )
    .returning({ id: plannedActivities.id, position: plannedActivities.position });
  const days = inserted.flatMap(({ id, position }) =>
    activities[position]!.days.map((day) => ({ activityId: id, userId, ...day })),
  );
  if (days.length > 0) await tx.insert(plannedActivityDays).values(days);
}

/** Unknown values (e.g. a flag removed from the contract) are dropped instead of failing the response. */
function toFlags(values: readonly string[]): SafetyFlag[] {
  return values.flatMap((v) => {
    const parsed = SafetyFlagSchema.safeParse(v);
    return parsed.success ? [parsed.data] : [];
  });
}

function toActivity(row: ActivityRow, days: readonly DayRow[]): PlannedActivity {
  return {
    kind: row.kind,
    label: row.label,
    sessionsPerWeek: row.sessionsPerWeek,
    minutesPerSession: row.minutesPerSession,
    intensity: row.intensity,
    days: days
      .filter((day) => day.activityId === row.id)
      .map((day): ActivityDay => ({
        weekday: day.weekday,
        startMinute: day.startMinute,
        isMatch: day.isMatch,
      })),
  };
}

const toWorkBlock = (row: WorkBlockRow): WorkBlock => ({
  weekday: row.weekday,
  startMinute: row.startMinute,
  endMinute: row.endMinute,
});

function toProfile(
  row: ProfileRow,
  { lifestyle, training, activities, days, blocks }: ProfileRows,
) {
  return {
    sex: row.sex,
    birthDate: row.birthDate,
    heightCm: row.heightCm,
    weightKg: row.weightKg,
    targetWeightKg: row.targetWeightKg,
    // Null for an account created before spec 002 that has not filled in the form again (AC17).
    jobActivity: lifestyle?.jobActivity ?? null,
    plannedActivities: activities.map((activity) => toActivity(activity, days)),
    requestedGoal: row.requestedGoal,
    goal: row.goal,
    // Every profile has a row after migration 0005 (spec 004 AC13); null only for safety.
    trainingFocus: training?.focus ?? null,
    safetyFlags: toFlags(row.safetyFlags),
    injuries: row.injuries,
    units: row.units,
    locale: row.locale,
    onboardingCompletedAt: row.onboardingCompletedAt?.toISOString() ?? null,
    week: {
      workPattern: lifestyle?.workPattern ?? null,
      workBlocks: blocks.map(toWorkBlock),
      dayStartMinute: lifestyle?.dayStartMinute ?? 0,
    },
    trainingExperience: training?.experience ?? null,
    equipmentAccess: training?.equipment ?? null,
    injuryAreas: training?.injuryAreas ?? [],
    energyCalibrationKcal: row.energyCalibrationKcal,
  };
}

function toPrefs(row: PrefsRow) {
  return {
    dietType: row.dietType,
    allergies: row.allergies,
    dislikes: row.dislikes,
    restrictions: row.restrictions,
  };
}

function toTargets(row: TargetsRow) {
  return {
    kcal: row.kcal,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    fiberG: row.fiberG,
    formulaVersion: row.formulaVersion,
    clampedReason: row.clampedReason,
    validFrom: row.validFrom.toISOString(),
  };
}

function toWeight(row: WeightRow) {
  return {
    localDate: row.localDate,
    weightKg: row.weightKg,
    source: row.source,
    recordedAt: row.recordedAt.toISOString(),
  };
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Inside a transaction that locked the profile row: the profile follows the user's most recent weight
 * (spec 003 AC10–AC13), for a weight write, a health import or the deletion of imported data (spec 027).
 */
async function followLatestWeight(
  tx: Tx,
  userId: string,
  profile: ProfileRow,
  follow: LatestWeightFollow,
  at: Date,
): Promise<StoredTargets | null> {
  const [[latest], recent, profileRows, [targets]] = await Promise.all([
    tx
      .select()
      .from(bodyMeasurements)
      .where(eq(bodyMeasurements.userId, userId))
      .orderBy(desc(bodyMeasurements.localDate))
      .limit(1),
    tx
      .select()
      .from(bodyMeasurements)
      .where(
        and(
          eq(bodyMeasurements.userId, userId),
          gte(bodyMeasurements.localDate, follow.recentFrom),
        ),
      )
      .orderBy(asc(bodyMeasurements.localDate)),
    loadProfileRows(tx, userId),
    tx
      .select()
      .from(nutritionTargets)
      .where(and(eq(nutritionTargets.userId, userId), isNull(nutritionTargets.validTo)))
      .orderBy(desc(nutritionTargets.validFrom))
      .limit(1),
  ]);
  const previousTargets = targets ? toTargets(targets) : null;

  const decision = follow.decide({
    profile: toProfile(profile, profileRows),
    targets: previousTargets,
    latest: latest ? toWeight(latest) : null,
    recent: recent.map(toWeight),
  });
  if (decision) {
    await tx
      .update(profiles)
      .set({
        weightKg: decision.weightKg,
        goal: decision.goal,
        safetyFlags: decision.safetyFlags,
        updatedAt: at,
      })
      .where(eq(profiles.id, userId));
    if (decision.newTargets !== undefined) {
      await tx
        .update(nutritionTargets)
        .set({ validTo: at })
        .where(and(eq(nutritionTargets.userId, userId), isNull(nutritionTargets.validTo)));
      if (decision.newTargets) {
        await tx.insert(nutritionTargets).values({ userId, ...decision.newTargets, validFrom: at });
      }
    }
  }
  return previousTargets;
}

export function createDrizzleStore(db: Db): Store {
  const activeConsent = (userId: string, kind: ConsentKind) =>
    db
      .select({ version: consents.version })
      .from(consents)
      .where(and(eq(consents.userId, userId), eq(consents.kind, kind), isNull(consents.revokedAt)))
      .orderBy(desc(consents.grantedAt))
      .limit(1);

  return {
    ...createFoodStore(db),
    ...createDishStore(db),
    ...createCommunityStore(db),
    ...createTrainingStore(db),
    ...createCheckinStore(db),
    ...createHealthStore(db, followLatestWeight),
    ...createWaterStore(db),
    ...createMealPhotoStore(db),
    ...createMemoryStore(db),
    ...createPushStore(db),
    ...createStrengthStore(db),
    ...createPlanStore(db),
    ...createReviewStore(db),
    ...createAdaptationStore(db),
    ...createInsightStore(db),
    ...createChallengeStore(db),
    ...createBetaStore(db),
    ...createAiJobStore(db),
    ...createProStore(db),

    async getMe(userId) {
      const [[consent], [profile], profileRows, [prefs], [targets], events] = await Promise.all([
        activeConsent(userId, 'health_data'),
        db.select().from(profiles).where(eq(profiles.id, userId)),
        loadProfileRows(db, userId),
        db.select().from(dietaryPrefs).where(eq(dietaryPrefs.userId, userId)),
        db
          .select()
          .from(nutritionTargets)
          .where(and(eq(nutritionTargets.userId, userId), isNull(nutritionTargets.validTo)))
          .orderBy(desc(nutritionTargets.validFrom))
          .limit(1),
        loadSafetyEvents(db, userId),
      ]);
      return {
        consentVersion: consent?.version ?? null,
        profile: profile ? toProfile(profile, profileRows) : null,
        dietaryPrefs: prefs ? toPrefs(prefs) : null,
        targets: targets ? toTargets(targets) : null,
        safetyEvents: events,
      };
    },

    async hasConsent(userId, kind, version) {
      const [latest] = await activeConsent(userId, kind);
      return latest?.version === version;
    },

    async grantConsent(userId, kind, version, at) {
      await db.insert(consents).values({ userId, kind, version, grantedAt: at });
    },

    async getSafetyContext(userId, weightsFrom) {
      const [[row], weights] = await Promise.all([
        db
          .select({
            flags: profiles.safetyFlags,
            weightKg: profiles.weightKg,
            calibration: profiles.energyCalibrationKcal,
          })
          .from(profiles)
          .where(eq(profiles.id, userId)),
        db
          .select()
          .from(bodyMeasurements)
          .where(
            and(eq(bodyMeasurements.userId, userId), gte(bodyMeasurements.localDate, weightsFrom)),
          )
          .orderBy(asc(bodyMeasurements.localDate)),
      ]);
      return {
        flags: row ? toFlags(row.flags) : [],
        weightKg: row?.weightKg ?? null,
        weights: weights.map(toWeight),
        energyCalibrationKcal: row?.calibration ?? 0,
      };
    },

    async saveProfile(userId, data, at) {
      await db.transaction(async (tx) => {
        const {
          jobActivity,
          trainingFocus,
          plannedActivities: activities,
          ...profile
        } = data.profile;
        const values = { id: userId, ...profile, updatedAt: at };
        const [stored] = await tx
          .select({ weightKg: profiles.weightKg, injuries: profiles.injuries })
          .from(profiles)
          .where(eq(profiles.id, userId));
        await tx
          .insert(profiles)
          .values({ ...values, onboardingCompletedAt: at })
          .onConflictDoUpdate({
            target: profiles.id,
            set: {
              ...values,
              // Keeps its first value on later edits (Settings, AC16); set again when a migration
              // cleared it (spec 002 AC17).
              onboardingCompletedAt: sql`coalesce(${profiles.onboardingCompletedAt}, ${at.toISOString()}::timestamptz)`,
            },
          });

        // A new profile, or a weight typed in the profile form, is today's entry (spec 003 AC13).
        if (stored?.weightKg !== profile.weightKg) {
          const entry = { weightKg: profile.weightKg, recordedAt: at, updatedAt: at };
          await tx
            .insert(bodyMeasurements)
            .values({ userId, localDate: data.today, ...entry })
            .onConflictDoUpdate({
              target: [bodyMeasurements.userId, bodyMeasurements.localDate],
              set: entry,
            });
        }

        const lifestyle = { userId, jobActivity, updatedAt: at };
        await tx
          .insert(lifestyleProfiles)
          .values(lifestyle)
          .onConflictDoUpdate({ target: lifestyleProfiles.userId, set: lifestyle });

        const [screened] = await tx
          .select({ injuryAreas: trainingProfiles.injuryAreas })
          .from(trainingProfiles)
          .where(eq(trainingProfiles.userId, userId));
        const training = {
          userId,
          focus: trainingFocus,
          // Another injury text: the areas of the last screen are no longer known (spec 033 D12).
          injuryAreas: areasAfterProfileSave(
            stored && screened ? { ...stored, ...screened } : null,
            profile.injuries,
          ),
          updatedAt: at,
        };
        await tx
          .insert(trainingProfiles)
          .values(training)
          .onConflictDoUpdate({ target: trainingProfiles.userId, set: training });

        await replaceActivities(tx, userId, activities);

        const prefs = { userId, ...data.dietaryPrefs, updatedAt: at };
        await tx
          .insert(dietaryPrefs)
          .values(prefs)
          .onConflictDoUpdate({ target: dietaryPrefs.userId, set: prefs });

        await tx
          .update(nutritionTargets)
          .set({ validTo: at })
          .where(and(eq(nutritionTargets.userId, userId), isNull(nutritionTargets.validTo)));
        if (data.targets) {
          await tx.insert(nutritionTargets).values({ userId, ...data.targets, validFrom: at });
        }
      });
    },

    async listWeights(userId, from, to) {
      const rows = await db
        .select()
        .from(bodyMeasurements)
        .where(
          and(
            eq(bodyMeasurements.userId, userId),
            gte(bodyMeasurements.localDate, from),
            lte(bodyMeasurements.localDate, to),
          ),
        )
        .orderBy(asc(bodyMeasurements.localDate));
      return rows.map(toWeight);
    },

    async writeWeight(userId, write, decide, at) {
      return db.transaction(async (tx) => {
        // The row lock serialises the writes of one user, so "most recent entry" is read consistently.
        const [profile] = await tx
          .select()
          .from(profiles)
          .where(eq(profiles.id, userId))
          .for('update');
        if (!profile) return null;

        const day = and(
          eq(bodyMeasurements.userId, userId),
          eq(bodyMeasurements.localDate, write.localDate),
        );
        if (write.entry) {
          const entry = {
            weightKg: write.entry.weightKg,
            source: write.entry.source,
            recordedAt: new Date(write.entry.recordedAt),
            updatedAt: at,
          };
          await tx
            .insert(bodyMeasurements)
            .values({ userId, localDate: write.localDate, ...entry })
            .onConflictDoUpdate({
              target: [bodyMeasurements.userId, bodyMeasurements.localDate],
              set: entry,
              // The write recorded later on its device wins, whatever the order of arrival (AC20).
              setWhere: lte(bodyMeasurements.recordedAt, entry.recordedAt),
            });
        } else {
          await tx.delete(bodyMeasurements).where(day);
        }

        const previousTargets = await followLatestWeight(
          tx,
          userId,
          profile,
          { recentFrom: write.recentFrom, decide },
          at,
        );
        const [entry] = await tx.select().from(bodyMeasurements).where(day);
        return { entry: entry ? toWeight(entry) : null, previousTargets };
      });
    },

    async recordAiUsage(userId, usage, at, jobId) {
      await db.insert(aiUsage).values({
        userId,
        jobId: jobId ?? null,
        feature: usage.feature,
        model: usage.model,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costUsd: usage.costUsd,
        latencyMs: usage.latencyMs,
        status: usage.status,
        createdAt: at,
      });
    },

    async sumAiCost(since) {
      // `ai_usage_created_idx` keeps this cheap; rows of deleted accounts (no user id) count too.
      const [row] = await db
        .select({ total: sql<number>`coalesce(sum(${aiUsage.costUsd}), 0)`.mapWith(Number) })
        .from(aiUsage)
        .where(gte(aiUsage.createdAt, since));
      return row?.total ?? 0;
    },

    async countAiUsage(userId, feature, since, options = {}) {
      const [row] = await db
        .select({ n: count() })
        .from(aiUsage)
        .where(
          and(
            eq(aiUsage.userId, userId),
            eq(aiUsage.feature, feature),
            gte(aiUsage.createdAt, since),
            options.answeredOnly ? notInArray(aiUsage.status, [...FAILED_AI_STATUSES]) : undefined,
          ),
        );
      return row?.n ?? 0;
    },

    async updateSafety(userId, decide, at) {
      return db.transaction(async (tx) => {
        // The row lock serialises this with the user's other profile writes.
        const [profile] = await tx
          .select()
          .from(profiles)
          .where(eq(profiles.id, userId))
          .for('update');
        if (!profile) return false;
        const [profileRows, [targets], events] = await Promise.all([
          loadProfileRows(tx, userId),
          tx
            .select()
            .from(nutritionTargets)
            .where(and(eq(nutritionTargets.userId, userId), isNull(nutritionTargets.validTo)))
            .orderBy(desc(nutritionTargets.validFrom))
            .limit(1),
          loadSafetyEvents(tx, userId),
        ]);
        const change = decide({
          profile: toProfile(profile, profileRows),
          targets: targets ? toTargets(targets) : null,
          events,
        });
        if (!change) return false;
        if (change.profile) {
          const { goal, requestedGoal, safetyFlags, energyCalibrationKcal } = change.profile;
          await tx
            .update(profiles)
            .set({
              goal,
              ...(requestedGoal ? { requestedGoal } : {}),
              safetyFlags,
              ...(energyCalibrationKcal === undefined
                ? {}
                : { energyCalibrationKcal, energyCalibratedAt: at }),
              updatedAt: at,
            })
            .where(eq(profiles.id, userId));
        }
        await tx.insert(safetyEvents).values({
          userId,
          flag: 'ed_soft_stop',
          action: change.event.action,
          source: change.event.source,
          createdAt: at,
        });
        if (change.targets !== undefined) {
          await tx
            .update(nutritionTargets)
            .set({ validTo: at })
            .where(and(eq(nutritionTargets.userId, userId), isNull(nutritionTargets.validTo)));
          if (change.targets) {
            await tx.insert(nutritionTargets).values({ userId, ...change.targets, validFrom: at });
          }
        }
        return true;
      });
    },

    async saveWeek(userId, write, at) {
      return db.transaction(async (tx) => {
        // Serialises with the other profile writes of the user (weights, profile form).
        const [profile] = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.id, userId))
          .for('update');
        if (!profile) return false;
        const updated = await tx
          .update(lifestyleProfiles)
          .set({
            workPattern: write.week.workPattern,
            dayStartMinute: write.week.dayStartMinute,
            updatedAt: at,
          })
          .where(eq(lifestyleProfiles.userId, userId))
          .returning({ userId: lifestyleProfiles.userId });
        // An account from before spec 002 has no job yet: it fills in the profile form first.
        if (updated.length === 0) return false;

        await tx.delete(workBlocks).where(eq(workBlocks.userId, userId));
        if (write.week.workBlocks.length > 0) {
          await tx
            .insert(workBlocks)
            .values(write.week.workBlocks.map((block) => ({ userId, ...block })));
        }
        await replaceActivities(tx, userId, write.plannedActivities);

        if (write.evaluation) {
          await tx
            .update(profiles)
            .set({
              goal: write.evaluation.goal,
              safetyFlags: write.evaluation.safetyFlags,
              updatedAt: at,
            })
            .where(eq(profiles.id, userId));
          await tx
            .update(nutritionTargets)
            .set({ validTo: at })
            .where(and(eq(nutritionTargets.userId, userId), isNull(nutritionTargets.validTo)));
          if (write.evaluation.targets) {
            await tx
              .insert(nutritionTargets)
              .values({ userId, ...write.evaluation.targets, validFrom: at });
          }
        }
        return true;
      });
    },

    async saveTrainingProfile(userId, update, at) {
      const updated = await db
        .update(trainingProfiles)
        .set({
          experience: update.experience,
          equipment: update.equipment,
          // Spec 030 AC5: the areas of the injury screen; without them the stored ones stay.
          ...(update.injuryAreas === undefined ? {} : { injuryAreas: update.injuryAreas }),
          updatedAt: at,
        })
        .where(eq(trainingProfiles.userId, userId))
        .returning({ userId: trainingProfiles.userId });
      return updated.length > 0;
    },

    async exportUser(userId) {
      const [[profile], profileRows, [prefs], targets, consentRows, usageRows, weights] =
        await Promise.all([
          db.select().from(profiles).where(eq(profiles.id, userId)),
          loadProfileRows(db, userId),
          db.select().from(dietaryPrefs).where(eq(dietaryPrefs.userId, userId)),
          db
            .select()
            .from(nutritionTargets)
            .where(eq(nutritionTargets.userId, userId))
            .orderBy(desc(nutritionTargets.validFrom)),
          db
            .select()
            .from(consents)
            .where(eq(consents.userId, userId))
            .orderBy(desc(consents.grantedAt)),
          db
            .select()
            .from(aiUsage)
            .where(eq(aiUsage.userId, userId))
            .orderBy(desc(aiUsage.createdAt)),
          db
            .select()
            .from(bodyMeasurements)
            .where(eq(bodyMeasurements.userId, userId))
            .orderBy(asc(bodyMeasurements.localDate)),
        ]);
      return {
        profile: profile ? toProfile(profile, profileRows) : null,
        dietaryPrefs: prefs ? toPrefs(prefs) : null,
        targets: targets.map((t) => ({
          ...toTargets(t),
          validTo: t.validTo?.toISOString() ?? null,
        })),
        weights: weights.map(toWeight),
        ...(await exportFoodLog(db, userId)),
        ...(await exportTrainingLog(db, userId)),
        checkins: await exportCheckins(db, userId),
        healthMetrics: await readHealthMetrics(db, userId),
        ...(await exportWater(db, userId)),
        ...(await exportMealPhotos(db, userId)),
        strengthComparison: await exportStrengthComparison(db, userId),
        community: await exportCommunity(db, userId),
        plan: await exportPlan(db, userId),
        weeklyReviews: await exportWeeklyReviews(db, userId),
        trainingAdaptations: await exportTrainingAdaptations(db, userId),
        weeklyInsights: await exportWeeklyInsights(db, userId),
        ...(await exportChallenges(db, userId)),
        safetyEvents: await loadSafetyEvents(db, userId),
        professionals: await exportProfessionals(db, userId),
        consents: consentRows.map((c) => ({
          kind: c.kind,
          version: c.version,
          grantedAt: c.grantedAt.toISOString(),
          revokedAt: c.revokedAt?.toISOString() ?? null,
        })),
        ...(await exportMemories(createMemoryStore(db), userId)),
        pushDevices: await exportPushDevices(db, userId),
        aiJobs: await exportAiJobs(db, userId),
        aiUsage: usageRows.map((u) => ({
          feature: u.feature,
          model: u.model,
          inputTokens: u.inputTokens,
          outputTokens: u.outputTokens,
          createdAt: u.createdAt.toISOString(),
        })),
      };
    },
  };
}
