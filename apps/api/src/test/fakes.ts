import {
  AiUnavailableError,
  type AiFeature,
  type AiUsage,
  type AskAssistant,
  partialAssistantReading,
  type StreamAssistant,
  type AssistantAskInput,
  type FeedbackPromptInput,
  type MealInput,
  type ReadLabel,
  type ReadMeal,
  type ReadMealCorrection,
  type MealCorrectionInput,
  type WordFeedback,
  type ReadWorkout,
  type ReadVoiceCommand,
  type ChooseMealPlan,
  type ChooseWorkoutProgram,
  type ExplainTrainingAdaptation,
  type WordInsights,
  type TrainingAdaptationExplainInput,
  type FindMemories,
  type MealPlanChooseInput,
  type WorkoutProgramChooseInput,
  type VoiceCommandInput,
  type WorkoutReadInput,
  handleVoiceTool,
  COACH_TOOL_STEPS,
  type CoachAskInput,
  type StreamCoach,
} from '@pt/ai';
import { EMPTY_WEEK } from '@pt/contracts';
import type {
  AssistantReading,
  CoachReading,
  ConsentKind,
  DailyCheckin,
  CustomFoodUpsertRequest,
  RecipeIngredient,
  FeedbackReading,
  LabelReading,
  MealCorrectionReading,
  MealReading,
  VoiceReading,
  MealPlanAiOutput,
  MealPlanAiSlice,
  TrainingAdaptationAiOutput,
  TrainingAdaptationAiSlice,
  InsightsAiOutput,
  InsightsAiSlice,
  WorkoutProgramAiOutput,
  WorkoutProgramAiSlice,
  WorkoutReading,
  MealItem,
  MemoryProposeRequest,
  MemoryReading,
  ProfileInput,
  WeightEntry,
  CustomExerciseUpsertRequest,
  HealthMetricsDay,
  PlanDelete,
  PlannedMealItem,
  PlannedWorkout,
  Exercise,
  Workout,
  Program,
  TrainingProfileUpdate,
  WeeklyReview,
  SafetyEvent,
  PremiumAccess,
  PlanContainer,
  PlanContainerKind,
  PlannedOrigin,
} from '@pt/contracts';
import {
  areasAfterProfileSave,
  USER_FOOD_SOURCE,
  clearImportedSleep,
  customExercise,
  resolvePlannedOrigin,
  type ExerciseSetRow,
  type ReviewDraft,
  type StoredWorkoutMetrics,
} from '@pt/core';
import { randomUUID } from 'node:crypto';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { createApp } from '../app';
import {
  FAILED_AI_STATUSES,
  type AiUsageRecord,
  type AuthAdmin,
  type BarcodeMissReason,
  type CalibrationWrite,
  type CatalogFood,
  type CountAiUsageOptions,
  type Deps,
  type ProductWrite,
  type RecipeWrite,
  type ExportRecord,
  type KnowledgeSourceRecord,
  type LatestWeightFollow,
  type MeRecord,
  type PlanContainerWrites,
  type PlanWriteResult,
  type ReviewDecisionResult,
  type Store,
  type StoredDish,
  type WeekWrite,
} from '../deps';
import { createJwtVerifier } from '../middleware/auth';
import type { ExceptionContext, Monitor } from '../monitor';
import type { OffLookup } from '../off/client';
import { toFood } from '../services/foods';
import { exportMemories } from '../store/memory-store';
import { FakeProStore } from './fake-pro-store';
import { FakeCommunityStore } from './fake-community-store';
import { FakeStrengthStore } from './fake-strength-store';
import { FakeAiJobStore } from './fake-ai-job-store';
import { FakeAdaptationStore } from './fake-adaptation-store';
import { FakeChallengeStore } from './fake-challenge-store';
import { FakeInsightStore } from './fake-insight-store';
import { FakeMemoryStore } from './fake-memory-store';
import { FakePushStore } from './fake-push-store';
import type { PushMessage, PushTicket } from '../push/client';
import { FakeMealPhotoStore, FakePhotoFiles } from './fake-meal-photo-store';
import { FakeWaterStore } from './fake-water-store';

export const NOW = new Date('2026-11-11T10:00:00Z');
export const TODAY = '2026-11-11';
export const USER_ID = '6f1c1b1e-8f3a-4d2b-9a43-1e2f3a4b5c6d';
export const OTHER_USER_ID = '0b7a2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const ISSUER = 'https://test.supabase.co/auth/v1';

interface UserRows {
  consents: ExportRecord['consents'];
  profile: MeRecord['profile'];
  dietaryPrefs: MeRecord['dietaryPrefs'];
  targets: ExportRecord['targets'];
  aiUsage: (AiUsageRecord & { createdAt: string; jobId?: string })[];
  /** Kept sorted by day. */
  weights: WeightEntry[];
  /** The food log, with deleted items kept as tombstones (spec 005 AC20). */
  mealItems: (MealItem & { deleted: boolean; deletedAt?: string })[];
  favourites: { foodId: string; createdAt: string }[];
  /** The training log, with deleted workouts kept as tombstones (spec 009 AC23); `externalId`: the
   * store's id of an imported workout (spec 027). */
  workouts: (Workout & { deleted: boolean; externalId?: string | null })[];
  /** The nights, heart values and workout metrics of the health import (spec 040). */
  healthDays: HealthMetricsDay[];
  workoutMetrics: StoredWorkoutMetrics[];
  /** Routines, oldest first, with deleted ones kept as tombstones (spec 010 AC22). */
  programs: (Program & { deletedAt: string | null })[];
  /** Daily check-ins, with deleted ones kept as tombstones (spec 011 AC15). */
  checkins: (DailyCheckin & { deletedAt: string | null })[];
  /** The plan, with deleted rows kept as tombstones (spec 013 AC23). */
  plannedMealItems: (PlannedMealItem & { deletedAt: string | null })[];
  plannedWorkouts: (PlannedWorkout & { deletedAt: string | null })[];
  /** The plan containers, removed ones kept as tombstones (spec 028). */
  planContainers: (PlanContainer & { deletedAt: string | null })[];
  /** Weekly reviews, oldest week first (spec 014). */
  weeklyReviews: WeeklyReview[];
  /** When the calibration last changed (spec 014 AC5b). */
  calibratedAt: string | null;
  /** Raises and lifts of `ed_soft_stop`, oldest first (spec 017). */
  safetyEvents: SafetyEvent[];
}

/** A custom exercise as stored: its owner, write time and tombstone (spec 009). */
export interface StoredCustomExercise {
  exercise: Exercise;
  ownerId: string;
  recordedAt: string;
  deletedAt: string | null;
}

/** In-memory Store with the same semantics as the Drizzle one (targets history, sticky completion). */
export class FakeStore implements Store {
  readonly users = new Map<string, UserRows>();
  /** The food catalog (spec 005); tests fill it with `catalogFixture()`. */
  catalog: CatalogFood[] = [];
  sources: KnowledgeSourceRecord[] = [];
  /** Products read from Open Food Facts and the users' own foods (spec 006), most recent last. */
  extraFoods: CatalogFood[] = [];
  /** The ingredients of every recipe, by recipe id (spec 020). */
  recipeIngredients = new Map<string, RecipeIngredient[]>();
  /** When each recipe was last saved (spec 026 D7). */
  recipeSavedAt = new Map<string, Date>();
  /** The community recipe each copy was made from (spec 026 D6). */
  basedOnRecipe = new Map<string, string>();
  misses = new Map<string, { reason: BarcodeMissReason; checkedAt: Date }>();
  /** The dish catalog (spec 025); tests fill it and its foods with `dishFixture()`. */
  dishes: StoredDish[] = [];
  dishesVersion = 'test-1';
  /** The exercise catalog (spec 009); tests fill it with `exerciseCatalogFixture()`. */
  exerciseCatalog: Exercise[] = [];
  exerciseCatalogVersion = 'test-1';
  /** Custom exercises of every user, most recent last. */
  customExercises: StoredCustomExercise[] = [];
  /** The closed beta's invite list (spec 018), emails in lower case. */
  invites = new Set<string>();
  /** The invites with the lab mark (spec 028 AC8), lower case. */
  labInvites = new Set<string>();
  /** AI jobs (spec 028). */
  readonly aiJobs = new FakeAiJobStore();
  /** Professional accounts and links (spec 022). */
  readonly pro = new FakeProStore({
    hasProfile: (userId) => Boolean(this.users.get(userId)?.profile),
    lastMealDate: (userId) => {
      const rows = this.users.get(userId);
      return rows
        ? (this.live(rows)
            .map((i) => i.localDate)
            .sort()
            .at(-1) ?? null)
        : null;
    },
    lastWorkoutDate: (userId) => {
      const rows = this.users.get(userId);
      return rows
        ? (this.liveWorkouts(rows)
            .map((w) => w.localDate)
            .sort()
            .at(-1) ?? null)
        : null;
    },
    writePlan: (userId, { mealItems, workouts }) => {
      // The ids are checked first: a refused accept writes nothing, as the database's transaction.
      const ids = new Set([...mealItems.upserts, ...workouts.upserts].map((r) => r.id));
      for (const [owner, other] of this.users) {
        const taken = [...other.plannedMealItems, ...other.plannedWorkouts].some((r) =>
          ids.has(r.id),
        );
        if (owner !== userId && taken) return 'id_taken';
      }
      this.writePlanRows(userId, 'plannedMealItems', mealItems.upserts, mealItems.deletes);
      this.writePlanRows(userId, 'plannedWorkouts', workouts.upserts, workouts.deletes);
      return null;
    },
    liveProgram: (userId) => {
      const live = this.users.get(userId)?.programs.find((p) => p.deletedAt === null);
      return live ? { id: live.id, recordedAt: live.recordedAt } : null;
    },
    writeProgram: (userId, program) => this.upsertProgram(userId, program),
  });

  /** Alcoholic foods (spec 023): catalog drinks and scanned products marked so. */
  alcoholicFoodIds = new Set<string>();
  /** The photos of the meals (spec 043). */
  readonly photos = new FakeMealPhotoStore({
    hasProfile: (userId) => Boolean(this.users.get(userId)?.profile),
    mealItems: (userId) =>
      (this.users.get(userId)?.mealItems ?? []).map((i) => ({
        ...i,
        deletedAt: i.deleted ? (i.deletedAt ?? i.recordedAt) : null,
      })),
  });
  /** The water counter (spec 023). */
  readonly water = new FakeWaterStore({
    hasProfile: (userId) => Boolean(this.users.get(userId)?.profile),
    liveMealItems: (userId) => {
      const rows = this.users.get(userId);
      return rows ? this.live(rows) : [];
    },
    isAlcoholic: (foodId) =>
      foodId !== null &&
      (this.alcoholicFoodIds.has(foodId) ||
        (this.recipeIngredients.get(foodId) ?? []).some(
          (i) => i.foodId !== null && this.alcoholicFoodIds.has(i.foodId),
        )),
  });

  /** The weekly training proposals (spec 031). */
  readonly adaptations = new FakeAdaptationStore({
    getProgram: (userId) => this.getProgram(userId),
    upsertProgram: (userId, program) => this.upsertProgram(userId, program),
  });

  /** The weekly insights (spec 035). */
  readonly insights = new FakeInsightStore();
  /** Challenges and achievements (spec 036). */
  readonly challenges = new FakeChallengeStore();
  /** The day each user created their first recipe: `CatalogFood` has no date. */
  readonly firstRecipeOn = new Map<string, string>();

  /** The AI's memory (spec 032). */
  readonly memory = new FakeMemoryStore({
    hasProfile: (userId) => Boolean(this.users.get(userId)?.profile),
  });

  /** The push devices (spec 034). */
  readonly push = new FakePushStore({
    hasProfile: (userId) => Boolean(this.users.get(userId)?.profile),
  });

  /** The strength standing (spec 024). */
  readonly strength = new FakeStrengthStore({
    userIds: () => [...this.users.keys()],
    profile: (userId) => this.users.get(userId)?.profile ?? null,
    consentVersion: (userId) =>
      this.users.get(userId)?.consents.findLast((c) => c.kind === 'health_data' && !c.revokedAt)
        ?.version ?? null,
    liveWorkouts: (userId) => {
      const rows = this.users.get(userId);
      return rows ? this.liveWorkouts(rows) : [];
    },
    weights: (userId) => this.users.get(userId)?.weights ?? [],
    exercise: (userId, id) => {
      const catalog = this.exerciseCatalog.find((e) => e.id === id);
      if (catalog) return { nameEs: catalog.nameEs, nameEn: catalog.nameEn, ownerId: null };
      const own = this.customExercises.find((e) => e.exercise.id === id && e.ownerId === userId);
      return own
        ? { nameEs: own.exercise.nameEs, nameEn: own.exercise.nameEn, ownerId: own.ownerId }
        : null;
    },
  });

  /** Community recipes (spec 026). */
  readonly community = new FakeCommunityStore({
    hasProfile: (userId) => Boolean(this.users.get(userId)?.profile),
    recipe: (foodId) => {
      const food = this.extraFoods.find((f) => f.id === foodId && f.origin === 'recipe');
      return food
        ? {
            food,
            ingredients: [...(this.recipeIngredients.get(foodId) ?? [])],
            updatedAt: this.recipeSavedAt.get(foodId) ?? new Date(0),
          }
        : null;
    },
    favouriteCounts: (foodIds) => {
      const counts = new Map<string, number>();
      for (const rows of this.users.values()) {
        for (const f of rows.favourites) {
          if (foodIds.includes(f.foodId)) counts.set(f.foodId, (counts.get(f.foodId) ?? 0) + 1);
        }
      }
      return counts;
    },
    basedOn: (recipeId) => this.basedOnRecipe.get(recipeId) ?? null,
  });

  rows(userId: string): UserRows {
    let rows = this.users.get(userId);
    if (!rows) {
      rows = {
        consents: [],
        profile: null,
        dietaryPrefs: null,
        targets: [],
        aiUsage: [],
        weights: [],
        mealItems: [],
        favourites: [],
        workouts: [],
        programs: [],
        checkins: [],
        healthDays: [],
        workoutMetrics: [],
        plannedMealItems: [],
        plannedWorkouts: [],
        planContainers: [],
        weeklyReviews: [],
        calibratedAt: null,
        safetyEvents: [],
      };
      this.users.set(userId, rows);
    }
    return rows;
  }

  async getMe(userId: string): Promise<MeRecord> {
    const rows = this.rows(userId);
    const consent = rows.consents.findLast((c) => c.kind === 'health_data' && !c.revokedAt);
    const current = rows.targets.find((t) => t.validTo === null);
    return {
      consentVersion: consent?.version ?? null,
      profile: rows.profile,
      dietaryPrefs: rows.dietaryPrefs,
      targets: current ? (({ validTo: _, ...t }) => t)(current) : null,
      safetyEvents: structuredClone(rows.safetyEvents),
    };
  }

  async hasConsent(userId: string, kind: ConsentKind, version: string) {
    const latest = this.rows(userId).consents.findLast((c) => c.kind === kind && !c.revokedAt);
    return latest?.version === version;
  }

  async grantConsent(userId: string, kind: ConsentKind, version: string, at: Date) {
    this.rows(userId).consents.push({
      kind,
      version,
      grantedAt: at.toISOString(),
      revokedAt: null,
    });
  }

  async getSafetyContext(userId: string, weightsFrom: string) {
    const rows = this.rows(userId);
    return {
      flags: rows.profile?.safetyFlags ?? [],
      weightKg: rows.profile?.weightKg ?? null,
      weights: rows.weights.filter((w) => w.localDate >= weightsFrom),
      energyCalibrationKcal: rows.profile?.energyCalibrationKcal ?? 0,
    };
  }

  async saveProfile(userId: string, data: Parameters<Store['saveProfile']>[1], at: Date) {
    const rows = this.rows(userId);
    const iso = at.toISOString();
    if (rows.profile?.weightKg !== data.profile.weightKg) {
      this.putWeight(rows, {
        localDate: data.today,
        weightKg: data.profile.weightKg,
        source: 'manual',
        recordedAt: iso,
      });
    }
    rows.profile = {
      ...data.profile,
      onboardingCompletedAt: rows.profile?.onboardingCompletedAt ?? iso,
      week: rows.profile?.week ?? EMPTY_WEEK,
      trainingExperience: rows.profile?.trainingExperience ?? null,
      equipmentAccess: rows.profile?.equipmentAccess ?? null,
      injuryAreas: areasAfterProfileSave(rows.profile, data.profile.injuries),
      // A profile save never changes the calibration (spec 014): only the weekly review does.
      energyCalibrationKcal: rows.profile?.energyCalibrationKcal ?? 0,
    };
    rows.dietaryPrefs = data.dietaryPrefs;
    for (const t of rows.targets) if (t.validTo === null) t.validTo = iso;
    if (data.targets) rows.targets.push({ ...data.targets, validFrom: iso, validTo: null });
  }

  private putWeight(rows: UserRows, entry: WeightEntry) {
    rows.weights = [...rows.weights.filter((w) => w.localDate !== entry.localDate), entry].sort(
      (a, b) => (a.localDate < b.localDate ? -1 : 1),
    );
  }

  /** The profile follows the most recent weight (spec 003 AC10), as `followLatestWeight` of the store. */
  private followLatestWeight(rows: UserRows, follow: LatestWeightFollow, at: Date) {
    const iso = at.toISOString();
    const current = rows.targets.find((t) => t.validTo === null);
    const previousTargets = current ? (({ validTo: _, ...t }) => t)(current) : null;
    const decision = follow.decide({
      profile: rows.profile!,
      targets: previousTargets,
      latest: rows.weights.at(-1) ?? null,
      recent: rows.weights.filter((w) => w.localDate >= follow.recentFrom),
    });
    if (decision) {
      rows.profile = {
        ...rows.profile!,
        weightKg: decision.weightKg,
        goal: decision.goal,
        safetyFlags: decision.safetyFlags,
      };
      if (decision.newTargets !== undefined) {
        for (const t of rows.targets) if (t.validTo === null) t.validTo = iso;
        if (decision.newTargets) {
          rows.targets.push({ ...decision.newTargets, validFrom: iso, validTo: null });
        }
      }
    }
    return previousTargets;
  }

  // The health import (spec 027), same semantics as `store/health-store.ts`.

  async importHealth(
    userId: string,
    request: Parameters<Store['importHealth']>[1],
    plan: Parameters<Store['importHealth']>[2],
    follow: LatestWeightFollow,
    at: Date,
  ) {
    const rows = this.rows(userId);
    if (!rows.profile) return null;
    const metricDays = new Set(
      [...request.sleep, ...(request.heartDays ?? [])].map((d) => d.localDate),
    );
    const written = plan({
      birthDate: rows.profile.birthDate,
      days: rows.healthDays.filter((d) => metricDays.has(d.localDate)),
      metrics: rows.workoutMetrics,
      safetyFlags: rows.profile.safetyFlags,
      profileWeightKg: rows.profile.weightKg,
      checkins: rows.checkins
        .filter((c) => metricDays.has(c.localDate))
        .map((c) => ({ ...c, deleted: c.deletedAt !== null })),
      weights: rows.weights.map(({ localDate, weightKg, source }) => ({
        localDate,
        weightKg,
        source,
      })),
      workouts: rows.workouts.map((w) => ({
        id: w.id,
        localDate: w.localDate,
        startedAt: w.startedAt,
        minutes: w.minutes,
        inputMethod: w.inputMethod,
        importPlatform: w.importPlatform,
        externalId: w.externalId ?? null,
        deleted: w.deleted,
      })),
    });

    for (const day of written.sleep.insert) {
      if (rows.checkins.some((c) => c.localDate === day.localDate)) continue;
      rows.checkins.push({
        localDate: day.localDate,
        sleepMinutes: day.minutes,
        stress: null,
        workShift: null,
        shiftStartMinute: null,
        shiftEndMinute: null,
        source: 'health_import',
        recordedAt: new Date(day.recordedAt).toISOString(),
        deletedAt: null,
      });
    }
    for (const day of written.sleep.update) {
      const stored = rows.checkins.find((c) => c.localDate === day.localDate);
      if (stored && !stored.deletedAt && stored.source === 'health_import') {
        stored.sleepMinutes = day.minutes;
      }
    }
    for (const day of written.weights.upsert) {
      const stored = rows.weights.find((w) => w.localDate === day.localDate);
      if (stored && stored.source !== 'health_import') continue;
      this.putWeight(rows, {
        localDate: day.localDate,
        weightKg: day.weightKg,
        source: 'health_import',
        recordedAt: new Date(day.recordedAt).toISOString(),
      });
    }
    for (const w of written.workouts.insert) {
      const known = rows.workouts.some(
        (r) => r.importPlatform === request.platform && r.externalId === w.externalId,
      );
      if (known) continue;
      rows.workouts.push({
        id: randomUUID(),
        localDate: w.localDate,
        kind: w.kind,
        activity: w.activity,
        name: w.name,
        startedAt: new Date(w.startedAt).toISOString(),
        minutes: w.minutes,
        sessionRpe: null,
        inputMethod: 'health_import',
        programSessionId: null,
        plannedWorkoutId: null,
        importPlatform: request.platform,
        originName: w.originName,
        exercises: [],
        recordedAt: new Date(request.recordedAt).toISOString(),
        deleted: false,
        externalId: w.externalId,
      });
    }
    for (const { id } of written.workouts.delete) {
      const stored = rows.workouts.find((w) => w.id === id);
      if (stored && !stored.deleted && stored.inputMethod === 'health_import')
        stored.deleted = true;
    }
    for (const day of written.days) {
      rows.healthDays = [...rows.healthDays.filter((d) => d.localDate !== day.localDate), day];
    }
    for (const { workoutId } of written.metrics.delete) this.dropMetrics(rows, workoutId);
    for (const { workoutId, insertedFrom, ...metrics } of written.metrics.set) {
      const id =
        workoutId ??
        rows.workouts.find(
          (w) => w.importPlatform === request.platform && w.externalId === insertedFrom,
        )!.id;
      this.dropMetrics(rows, id);
      rows.workoutMetrics.push({ ...metrics, workoutId: id, platform: request.platform });
    }
    if (written.weights.upsert.length > 0) this.followLatestWeight(rows, follow, at);
    return { plan: written };
  }

  private dropMetrics(rows: UserRows, workoutId: string) {
    rows.workoutMetrics = rows.workoutMetrics.filter((m) => m.workoutId !== workoutId);
  }

  async listHealthMetrics(userId: string, from = '0000-01-01', to = '9999-12-31') {
    const rows = this.rows(userId);
    const inRange = (day: string) => day >= from && day <= to;
    return {
      days: rows.healthDays
        .filter((d) => inRange(d.localDate))
        .sort((a, b) => a.localDate.localeCompare(b.localDate)),
      workouts: rows.workouts
        .filter((w) => !w.deleted && inRange(w.localDate))
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
        .flatMap((w) =>
          rows.workoutMetrics
            .filter((m) => m.workoutId === w.id)
            .map(({ externalId: _, ...metrics }) => ({ ...metrics, localDate: w.localDate })),
        ),
    };
  }

  async deleteImportedHealth(userId: string, follow: LatestWeightFollow, at: Date) {
    const rows = this.rows(userId);
    if (!rows.profile) return null;
    const weights = rows.weights.filter((w) => w.source === 'health_import').length;
    rows.weights = rows.weights.filter((w) => w.source !== 'health_import');
    let sleepDays = 0;
    rows.checkins = rows.checkins.flatMap((c) => {
      const change = clearImportedSleep(c);
      if (change === 'keep') return [c];
      if (c.deletedAt === null) sleepDays += 1;
      return change === 'delete' ? [] : [{ ...c, ...change }];
    });
    const workouts = rows.workouts.filter(
      (w) => w.inputMethod === 'health_import' && !w.deleted,
    ).length;
    rows.workouts = rows.workouts.filter((w) => w.inputMethod !== 'health_import');
    rows.healthDays = [];
    rows.workoutMetrics = [];
    if (weights > 0) this.followLatestWeight(rows, follow, at);
    return { sleepDays, weights, workouts };
  }

  async listWeights(userId: string, from: string, to: string) {
    return this.rows(userId).weights.filter((w) => w.localDate >= from && w.localDate <= to);
  }

  async writeWeight(
    userId: string,
    write: Parameters<Store['writeWeight']>[1],
    decide: Parameters<Store['writeWeight']>[2],
    at: Date,
  ) {
    const rows = this.rows(userId);
    if (!rows.profile) return null;
    const stored = rows.weights.find((w) => w.localDate === write.localDate);
    if (!write.entry) {
      rows.weights = rows.weights.filter((w) => w.localDate !== write.localDate);
    } else if (!stored || Date.parse(stored.recordedAt) <= Date.parse(write.entry.recordedAt)) {
      this.putWeight(rows, {
        localDate: write.localDate,
        weightKg: write.entry.weightKg,
        source: write.entry.source,
        recordedAt: new Date(write.entry.recordedAt).toISOString(),
      });
    }
    const previousTargets = this.followLatestWeight(
      rows,
      { recentFrom: write.recentFrom, decide },
      at,
    );
    return {
      entry: rows.weights.find((w) => w.localDate === write.localDate) ?? null,
      previousTargets,
    };
  }

  // Food catalog and food log (spec 005), same semantics as `store/food-store.ts`.

  private live(rows: UserRows): MealItem[] {
    return rows.mealItems.filter((i) => !i.deleted).map(({ deleted: _, ...item }) => item);
  }

  async listCatalog() {
    return this.catalog;
  }

  async listKnowledgeSources() {
    return this.sources;
  }

  async listDishes() {
    return { dishes: this.dishes, version: this.dishesVersion };
  }

  async listMealItems(userId: string, from: string, to: string) {
    return this.live(this.rows(userId))
      .filter((i) => i.localDate >= from && i.localDate <= to)
      .sort(byDayThenTime);
  }

  async countMealItems(userId: string, localDate: string) {
    return this.live(this.rows(userId)).filter((i) => i.localDate === localDate).length;
  }

  async upsertMealItem(userId: string, item: MealItem) {
    for (const [owner, rows] of this.users) {
      if (owner !== userId && rows.mealItems.some((i) => i.id === item.id)) return null;
    }
    const rows = this.rows(userId);
    const stored = rows.mealItems.find((i) => i.id === item.id);
    const from = stored ? { ...stored } : null;
    if (!stored || Date.parse(stored.recordedAt) <= Date.parse(item.recordedAt)) {
      const next = { ...item, recordedAt: new Date(item.recordedAt).toISOString(), deleted: false };
      rows.mealItems = [...rows.mealItems.filter((i) => i.id !== item.id), next];
    }
    const current = rows.mealItems.find((i) => i.id === item.id);
    if (!current || current.deleted) return null;
    if (from && (from.localDate !== current.localDate || from.mealType !== current.mealType)) {
      this.photos.follow(userId, from, current);
    }
    return (({ deleted: _, deletedAt: _at, ...i }) => i)(current);
  }

  async deleteMealItem(userId: string, id: string, recordedAt: string) {
    const stored = this.rows(userId).mealItems.find((i) => i.id === id);
    if (stored && Date.parse(stored.recordedAt) <= Date.parse(recordedAt)) {
      stored.deleted = true;
      stored.recordedAt = new Date(recordedAt).toISOString();
      stored.deletedAt = stored.recordedAt;
    }
  }

  async listRecentFoodItems(userId: string, since: string, limit: number) {
    const latest = new Map<string, MealItem>();
    for (const item of this.live(this.rows(userId))) {
      if (item.foodId === null || item.localDate < since) continue;
      const seen = latest.get(item.foodId);
      if (!seen || seen.recordedAt < item.recordedAt) latest.set(item.foodId, item);
    }
    return [...latest.values()]
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
      .slice(0, limit);
  }

  async listFavouriteFoodIds(userId: string) {
    return [...this.rows(userId).favourites]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((f) => f.foodId);
  }

  async setFavouriteFood(userId: string, foodId: string, favourite: boolean, at: Date) {
    const rows = this.rows(userId);
    const has = rows.favourites.some((f) => f.foodId === foodId);
    if (favourite && !has) rows.favourites.push({ foodId, createdAt: at.toISOString() });
    if (!favourite) rows.favourites = rows.favourites.filter((f) => f.foodId !== foodId);
  }

  // Scanned products and custom foods (spec 006), same semantics as `store/food-store.ts`.

  private visible(userId: string): CatalogFood[] {
    return [...this.catalog, ...this.extraFoods].filter(
      (f) => f.ownerId === null || f.ownerId === userId || this.community.isVisible(f.id),
    );
  }

  async getFoods(userId: string, ids: readonly string[]) {
    return this.visible(userId).filter((f) => ids.includes(f.id));
  }

  async findFoodsByBarcode(userId: string, barcode: string) {
    const matches = this.extraFoods.filter((f) => f.barcode === barcode);
    return {
      own: matches.find((f) => f.ownerId === userId) ?? null,
      product: matches.find((f) => f.origin === 'off') ?? null,
    };
  }

  async saveProduct(product: ProductWrite, at: Date) {
    const key = `off-${product.barcode}`;
    const existing = this.extraFoods.find((f) => f.key === key);
    const food: CatalogFood = {
      id: existing?.id ?? randomUUID(),
      key,
      source: 'open-food-facts',
      nameEs: product.name,
      nameEn: product.name,
      synonymsEs: [],
      popularity: 0,
      per100g: product.per100g,
      servings: product.servings.map((s, i) => ({
        id: existing?.servings[i]?.id ?? randomUUID(),
        ...s,
      })),
      origin: 'off',
      unit: product.unit,
      brand: product.brand,
      barcode: product.barcode,
      ownerId: null,
      allergens: product.allergens,
      traces: product.traces,
      fetchedAt: at.toISOString(),
      density: null,
      recipe: null,
    };
    this.extraFoods = [...this.extraFoods.filter((f) => f.key !== key), food];
    if (product.containsAlcohol) this.alcoholicFoodIds.add(food.id);
    else this.alcoholicFoodIds.delete(food.id);
    this.misses.delete(product.barcode);
    return food;
  }

  async getBarcodeMiss(barcode: string, since: Date) {
    const miss = this.misses.get(barcode);
    return miss && miss.checkedAt > since ? miss.reason : null;
  }

  async recordBarcodeMiss(barcode: string, reason: BarcodeMissReason, at: Date) {
    this.misses.set(barcode, { reason, checkedAt: at });
  }

  async listCustomFoods(userId: string) {
    return this.extraFoods.filter((f) => f.ownerId === userId).reverse();
  }

  async upsertCustomFood(userId: string, id: string, food: CustomFoodUpsertRequest, _at: Date) {
    const existing = [...this.catalog, ...this.extraFoods].find((f) => f.id === id);
    if (existing && (existing.ownerId !== userId || existing.origin === 'recipe')) {
      return 'not_owner' as const;
    }
    const taken = this.extraFoods.some(
      (f) => f.ownerId === userId && f.id !== id && food.barcode && f.barcode === food.barcode,
    );
    if (taken) return 'barcode_taken' as const;
    if (food.unit === 'ml' && food.containsAlcohol) this.alcoholicFoodIds.add(id);
    else this.alcoholicFoodIds.delete(id);
    const saved: CatalogFood = {
      id,
      key: `user-${id}`,
      source: USER_FOOD_SOURCE,
      nameEs: food.name,
      nameEn: food.name,
      synonymsEs: [],
      popularity: 0,
      per100g: food.per100g,
      servings: food.serving
        ? [
            {
              id: food.serving.id,
              labelEs: food.serving.label,
              labelEn: food.serving.label,
              grams: food.serving.grams,
            },
          ]
        : [],
      origin: food.origin,
      unit: food.unit,
      brand: food.brand,
      barcode: food.barcode,
      ownerId: userId,
      allergens: [],
      traces: [],
      fetchedAt: null,
      density: null,
      recipe: null,
      containsAlcohol: food.unit === 'ml' && food.containsAlcohol === true,
    };
    this.extraFoods = [...this.extraFoods.filter((f) => f.id !== id), saved];
    return saved;
  }

  async getRecipe(userId: string, id: string) {
    const food = this.extraFoods.find(
      (f) => f.id === id && f.ownerId === userId && f.origin === 'recipe',
    );
    return food
      ? {
          food,
          ingredients: [...(this.recipeIngredients.get(id) ?? [])],
          updatedAt: this.recipeSavedAt.get(id) ?? new Date(0),
        }
      : null;
  }

  async upsertRecipe(userId: string, id: string, recipe: RecipeWrite, at: Date) {
    const existing = [...this.catalog, ...this.extraFoods].find((f) => f.id === id);
    if (existing && (existing.ownerId !== userId || existing.origin !== 'recipe')) {
      return 'not_owner' as const;
    }
    const saved: CatalogFood = {
      id,
      key: `user-${id}`,
      source: USER_FOOD_SOURCE,
      nameEs: recipe.name,
      nameEn: recipe.name,
      synonymsEs: [],
      popularity: 0,
      per100g: recipe.per100g,
      servings: recipe.servings,
      origin: 'recipe',
      unit: recipe.unit,
      brand: null,
      barcode: null,
      ownerId: userId,
      allergens: [],
      traces: [],
      fetchedAt: null,
      density: null,
      recipe: {
        servings: recipe.recipeServings,
        total: recipe.recipeTotal,
        ingredients: recipe.ingredients.length,
      },
    };
    this.extraFoods = [...this.extraFoods.filter((f) => f.id !== id), saved];
    this.recipeIngredients.set(id, recipe.ingredients);
    this.recipeSavedAt.set(id, at);
    if (!existing && recipe.basedOnRecipeId) this.basedOnRecipe.set(id, recipe.basedOnRecipeId);
    return saved;
  }

  async deleteCustomFood(userId: string, id: string) {
    const owned = this.extraFoods.some((f) => f.id === id && f.ownerId === userId);
    if (!owned) return;
    this.extraFoods = this.extraFoods.filter((f) => f.id !== id);
    this.community.deleteFood(id);
    // A recipe loses its ingredients; an ingredient of this food keeps its snapshot (spec 020 AC16).
    this.recipeIngredients.delete(id);
    for (const [recipeId, ingredients] of this.recipeIngredients) {
      this.recipeIngredients.set(
        recipeId,
        ingredients.map((i) => (i.foodId === id ? { ...i, foodId: null, servingId: null } : i)),
      );
    }
    // The database sets `food_id` to null on the logged items and drops the favourite.
    for (const rows of this.users.values()) {
      for (const item of rows.mealItems) {
        if (item.foodId === id) {
          item.foodId = null;
          item.servingId = null;
        }
      }
      for (const item of rows.plannedMealItems) {
        if (item.foodId === id) {
          item.foodId = null;
          item.servingId = null;
        }
      }
      rows.favourites = rows.favourites.filter((f) => f.foodId !== id);
    }
  }

  async listLoggedProducts(userId: string, limit: number) {
    const logged = new Set(this.live(this.rows(userId)).map((i) => i.foodId));
    return this.extraFoods.filter((f) => f.origin === 'off' && logged.has(f.id)).slice(0, limit);
  }

  async countAiUsage(
    userId: string,
    feature: AiFeature,
    since: Date,
    options: CountAiUsageOptions = {},
  ) {
    return this.rows(userId).aiUsage.filter(
      (u) =>
        u.feature === feature &&
        Date.parse(u.createdAt) >= since.getTime() &&
        !(options.answeredOnly && (FAILED_AI_STATUSES as readonly string[]).includes(u.status)),
    ).length;
  }

  async updateSafety(userId: string, decide: Parameters<Store['updateSafety']>[1], at: Date) {
    const rows = this.rows(userId);
    if (!rows.profile) return false;
    const current = rows.targets.find((t) => t.validTo === null);
    const change = decide({
      profile: rows.profile,
      targets: current ? (({ validTo: _, ...t }) => t)(current) : null,
      events: structuredClone(rows.safetyEvents),
    });
    if (!change) return false;
    if (change.profile) {
      const { goal, requestedGoal, safetyFlags, energyCalibrationKcal } = change.profile;
      rows.profile = {
        ...rows.profile,
        goal,
        requestedGoal: requestedGoal ?? rows.profile.requestedGoal,
        safetyFlags,
        energyCalibrationKcal: energyCalibrationKcal ?? rows.profile.energyCalibrationKcal,
      };
      if (energyCalibrationKcal !== undefined) rows.calibratedAt = at.toISOString();
    }
    rows.safetyEvents.push({ flag: 'ed_soft_stop', ...change.event, createdAt: at.toISOString() });
    if (change.targets !== undefined) {
      const iso = at.toISOString();
      for (const t of rows.targets) if (t.validTo === null) t.validTo = iso;
      if (change.targets) rows.targets.push({ ...change.targets, validFrom: iso, validTo: null });
    }
    return true;
  }

  async recordAiUsage(userId: string, usage: AiUsageRecord, at: Date, jobId?: string) {
    this.rows(userId).aiUsage.push({
      ...usage,
      createdAt: at.toISOString(),
      ...(jobId ? { jobId } : {}),
    });
  }

  /** Rows of deleted accounts (spec 001 AC24: kept without a user id); tests add to it. */
  orphanAiUsage: (AiUsageRecord & { createdAt: string })[] = [];

  async sumAiCost(since: Date) {
    const rows = [...[...this.users.values()].flatMap((r) => r.aiUsage), ...this.orphanAiUsage];
    return rows
      .filter((u) => u.createdAt >= since.toISOString())
      .reduce((sum, u) => sum + u.costUsd, 0);
  }

  // Exercise catalog and workout log (spec 009), same semantics as `store/training-store.ts`.

  private liveWorkouts(rows: UserRows): Workout[] {
    return rows.workouts
      .filter((w) => !w.deleted)
      .map(({ deleted: _, externalId: _id, ...w }) => w);
  }

  async listExerciseCatalog() {
    return { exercises: this.exerciseCatalog, version: this.exerciseCatalogVersion };
  }

  async listCustomExercises(userId: string) {
    return this.customExercises
      .filter((e) => e.ownerId === userId && e.deletedAt === null)
      .map((e) => e.exercise)
      .reverse();
  }

  async getLoggableExercises(userId: string, ids: readonly string[]) {
    const own = this.customExercises.filter((e) => e.ownerId === userId).map((e) => e.exercise);
    return [...this.exerciseCatalog, ...own].filter((e) => ids.includes(e.id));
  }

  async upsertCustomExercise(userId: string, id: string, request: CustomExerciseUpsertRequest) {
    if (this.exerciseCatalog.some((e) => e.id === id)) return 'id_taken' as const;
    const stored = this.customExercises.find((e) => e.exercise.id === id);
    if (stored && stored.ownerId !== userId) return 'id_taken' as const;
    if (!stored || Date.parse(stored.recordedAt) <= Date.parse(request.recordedAt)) {
      const next: StoredCustomExercise = {
        exercise: customExercise(id, request),
        ownerId: userId,
        recordedAt: new Date(request.recordedAt).toISOString(),
        deletedAt: null,
      };
      this.customExercises = [...this.customExercises.filter((e) => e.exercise.id !== id), next];
    }
    const current = this.customExercises.find((e) => e.exercise.id === id)!;
    return current.deletedAt === null ? current.exercise : null;
  }

  async deleteCustomExercise(userId: string, id: string, recordedAt: string) {
    const stored = this.customExercises.find((e) => e.exercise.id === id && e.ownerId === userId);
    if (stored && Date.parse(stored.recordedAt) <= Date.parse(recordedAt)) {
      stored.deletedAt = NOW.toISOString();
      stored.recordedAt = new Date(recordedAt).toISOString();
    }
  }

  async listWorkouts(userId: string, from: string, to: string) {
    return this.liveWorkouts(this.rows(userId))
      .filter((w) => w.localDate >= from && w.localDate <= to)
      .sort(newestWorkoutFirst);
  }

  async listWorkoutIdsOfDay(userId: string, localDate: string) {
    return this.liveWorkouts(this.rows(userId))
      .filter((w) => w.localDate === localDate && w.inputMethod !== 'health_import')
      .map((w) => w.id);
  }

  async upsertWorkout(userId: string, workout: Workout) {
    for (const [owner, rows] of this.users) {
      if (owner !== userId && rows.workouts.some((w) => w.id === workout.id)) return null;
    }
    const rows = this.rows(userId);
    const stored = rows.workouts.find((w) => w.id === workout.id);
    if (!stored || Date.parse(stored.recordedAt) <= Date.parse(workout.recordedAt)) {
      const next = {
        ...structuredClone(workout),
        startedAt: new Date(workout.startedAt).toISOString(),
        recordedAt: new Date(workout.recordedAt).toISOString(),
        importPlatform: stored?.importPlatform ?? null,
        originName: stored?.originName ?? null,
        externalId: stored?.externalId ?? null,
        deleted: false,
      };
      rows.workouts = [...rows.workouts.filter((w) => w.id !== workout.id), next];
    }
    const current = rows.workouts.find((w) => w.id === workout.id);
    return current && !current.deleted
      ? (({ deleted: _, externalId: _id, ...w }) => w)(current)
      : null;
  }

  async listCheckins(userId: string, from: string, to: string) {
    return this.rows(userId)
      .checkins.filter((c) => !c.deletedAt && c.localDate >= from && c.localDate <= to)
      .sort((a, b) => a.localDate.localeCompare(b.localDate))
      .map(({ deletedAt: _, ...c }) => c);
  }

  private liveCheckin(userId: string, localDate: string): DailyCheckin | null {
    const stored = this.rows(userId).checkins.find((c) => c.localDate === localDate);
    return stored && !stored.deletedAt ? (({ deletedAt: _, ...c }) => c)(stored) : null;
  }

  async upsertCheckin(userId: string, checkin: DailyCheckin) {
    const rows = this.rows(userId);
    const stored = rows.checkins.find((c) => c.localDate === checkin.localDate);
    const importOnly =
      stored?.source === 'health_import' &&
      stored.stress === null &&
      stored.workShift === null &&
      !stored.deletedAt;
    if (!stored || importOnly || Date.parse(stored.recordedAt) <= Date.parse(checkin.recordedAt)) {
      const next = {
        ...checkin,
        recordedAt: new Date(checkin.recordedAt).toISOString(),
        deletedAt: null,
      };
      rows.checkins = [...rows.checkins.filter((c) => c.localDate !== checkin.localDate), next];
    }
    return this.liveCheckin(userId, checkin.localDate);
  }

  async deleteCheckin(userId: string, localDate: string, recordedAt: string) {
    const rows = this.rows(userId);
    const stored = rows.checkins.find((c) => c.localDate === localDate);
    const iso = new Date(recordedAt).toISOString();
    if (!stored) {
      rows.checkins.push({
        localDate,
        sleepMinutes: null,
        stress: null,
        workShift: null,
        shiftStartMinute: null,
        shiftEndMinute: null,
        source: 'manual',
        recordedAt: iso,
        deletedAt: NOW.toISOString(),
      });
    } else if (Date.parse(stored.recordedAt) <= Date.parse(recordedAt)) {
      stored.deletedAt = NOW.toISOString();
      stored.recordedAt = iso;
    }
    if (!this.liveCheckin(userId, localDate)) {
      rows.healthDays = rows.healthDays.filter((d) => d.localDate !== localDate);
    }
    return this.liveCheckin(userId, localDate);
  }

  async deleteWorkout(userId: string, id: string, recordedAt: string) {
    const stored = this.rows(userId).workouts.find((w) => w.id === id);
    if (stored && Date.parse(stored.recordedAt) <= Date.parse(recordedAt)) {
      stored.deleted = true;
      stored.recordedAt = new Date(recordedAt).toISOString();
      this.dropMetrics(this.rows(userId), id);
    }
  }

  async listExerciseSetRows(userId: string, exerciseId?: string): Promise<ExerciseSetRow[]> {
    return this.liveWorkouts(this.rows(userId))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .flatMap((w) =>
        w.exercises.flatMap((e) =>
          e.exerciseId !== null && (!exerciseId || e.exerciseId === exerciseId)
            ? e.sets.map((set) => ({
                workoutId: w.id,
                localDate: w.localDate,
                startedAt: w.startedAt,
                exerciseId: e.exerciseId!,
                tracking: e.tracking,
                set,
              }))
            : [],
        ),
      );
  }

  // Typical week and routine (spec 010), same semantics as the Drizzle store.

  /** Accounts from before spec 002 (no job): `saveWeek` refuses them, as the missing lifestyle row. */
  async saveWeek(userId: string, write: WeekWrite, at: Date) {
    const rows = this.rows(userId);
    if (!rows.profile || rows.profile.jobActivity === null) return false;
    rows.profile = {
      ...rows.profile,
      week: structuredClone(write.week),
      plannedActivities: structuredClone(write.plannedActivities),
      ...(write.evaluation
        ? { goal: write.evaluation.goal, safetyFlags: write.evaluation.safetyFlags }
        : {}),
    };
    if (write.evaluation) {
      const iso = at.toISOString();
      for (const t of rows.targets) if (t.validTo === null) t.validTo = iso;
      if (write.evaluation.targets) {
        rows.targets.push({ ...write.evaluation.targets, validFrom: iso, validTo: null });
      }
    }
    return true;
  }

  async saveTrainingProfile(userId: string, update: TrainingProfileUpdate) {
    const rows = this.rows(userId);
    if (!rows.profile) return false;
    rows.profile = {
      ...rows.profile,
      trainingExperience: update.experience,
      equipmentAccess: update.equipment,
      injuryAreas: update.injuryAreas ?? rows.profile.injuryAreas,
    };
    return true;
  }

  async getProgram(userId: string) {
    const live = this.rows(userId).programs.find((p) => p.deletedAt === null);
    return live ? (({ deletedAt: _, ...p }) => structuredClone(p))(live) : null;
  }

  async upsertProgram(userId: string, program: Program) {
    const all = [...this.users].flatMap(([owner, r]) => r.programs.map((p) => ({ owner, p })));
    const existing = all.find(({ p }) => p.id === program.id);
    if (existing && existing.owner !== userId) return 'id_taken' as const;
    const rows = this.rows(userId);
    const read = () => {
      const current = rows.programs.find((p) => p.id === program.id && p.deletedAt === null);
      return current ? (({ deletedAt: _, ...p }) => structuredClone(p))(current) : null;
    };
    if (existing && Date.parse(existing.p.recordedAt) > Date.parse(program.recordedAt)) {
      return read();
    }
    const ids = new Set(program.sessions.map((s) => s.id));
    if (all.some(({ p }) => p.id !== program.id && p.sessions.some((s) => ids.has(s.id)))) {
      return 'id_taken' as const;
    }
    if (rows.programs.some((p) => p.id !== program.id && p.deletedAt === null)) {
      return 'program_exists' as const;
    }
    // Workouts of a session left out lose the link (on delete set null).
    for (const removed of existing?.p.sessions.filter((s) => !ids.has(s.id)) ?? []) {
      for (const w of rows.workouts) {
        if (w.programSessionId === removed.id) w.programSessionId = null;
      }
      for (const p of rows.plannedWorkouts) {
        if (p.programSessionId === removed.id) p.programSessionId = null;
      }
    }
    const next = {
      ...structuredClone(program),
      recordedAt: new Date(program.recordedAt).toISOString(),
      deletedAt: null,
    };
    rows.programs = existing
      ? rows.programs.map((p) => (p.id === program.id ? next : p))
      : [...rows.programs, next];
    return read();
  }

  async deleteProgram(userId: string, id: string, recordedAt: string) {
    const stored = this.rows(userId).programs.find((p) => p.id === id && p.deletedAt === null);
    if (stored && Date.parse(stored.recordedAt) <= Date.parse(recordedAt)) {
      stored.deletedAt = NOW.toISOString();
      stored.recordedAt = new Date(recordedAt).toISOString();
    }
  }

  async programSessionOwner(userId: string, sessionId: string) {
    for (const [owner, rows] of this.users) {
      if (rows.programs.some((p) => p.sessions.some((s) => s.id === sessionId))) {
        return owner === userId ? ('own' as const) : ('other' as const);
      }
    }
    return 'missing' as const;
  }

  // Weekly planner (spec 013), same semantics as the Drizzle store.

  async listPlan(userId: string, from: string, to: string) {
    const rows = this.rows(userId);
    const inRange = (r: { localDate: string; deletedAt: string | null }) =>
      r.deletedAt === null && r.localDate >= from && r.localDate <= to;
    const liveWorkout = (id: string | null) =>
      id !== null && rows.workouts.some((w) => w.id === id && !w.deleted);
    return {
      containers: rows.planContainers
        .filter((c) => c.deletedAt === null && c.fromDate <= to && c.toDate >= from)
        .sort((a, b) => a.fromDate.localeCompare(b.fromDate))
        .map(({ deletedAt: _, ...c }) => structuredClone(c)),
      mealItems: rows.plannedMealItems
        .filter(inRange)
        .sort(byDayThenTime)
        .map(({ deletedAt: _, ...i }) => structuredClone(i)),
      // A deleted workout to repeat leaves a free gym session with its name.
      workouts: rows.plannedWorkouts
        .filter(inRange)
        .sort(byDayThenStart)
        .map(({ deletedAt: _, ...w }) => ({
          ...structuredClone(w),
          repeatWorkoutId: liveWorkout(w.repeatWorkoutId) ? w.repeatWorkoutId : null,
        })),
    };
  }

  /**
   * The bulk write of one plan table: containers, deletes, then the rows; the later `recordedAt` wins.
   * Spec 028: a stored row keeps its container and origin; a new row of a proposal is
   * `professional`, else it takes its container's origin, or `manual`.
   */
  private writePlanRows<
    R extends {
      id: string;
      recordedAt: string;
      containerId?: string | null;
      origin?: PlannedOrigin;
      proposalId?: string | null;
    },
  >(
    userId: string,
    table: 'plannedMealItems' | 'plannedWorkouts',
    rows: readonly R[],
    deletes: readonly PlanDelete[],
    containers: PlanContainerWrites = { upserts: [], deletes: [] },
  ): PlanWriteResult<R> {
    const ids = new Set([...rows.map((r) => r.id), ...containers.upserts.map((c) => c.id)]);
    for (const [owner, other] of this.users) {
      if (owner === userId) continue;
      if (other[table].some((r) => ids.has(r.id))) return 'id_taken';
      if (other.planContainers.some((c) => ids.has(c.id))) return 'id_taken';
    }
    const own = this.rows(userId)[table] as unknown as (R & { deletedAt: string | null })[];
    const kind: PlanContainerKind = table === 'plannedMealItems' ? 'meal' : 'training';
    const ownContainers = this.rows(userId).planContainers;
    const liveOrigin = new Map<string, 'menu' | 'ai'>();
    for (const c of ownContainers) {
      if (c.kind === kind && c.deletedAt === null) liveOrigin.set(c.id, c.origin);
    }
    for (const c of containers.upserts) if (c.kind === kind) liveOrigin.set(c.id, c.origin);
    for (const d of containers.deletes) liveOrigin.delete(d.id);
    const origins: { containerId: string | null; origin: PlannedOrigin }[] = [];
    for (const [i, row] of rows.entries()) {
      const stored = own.find((r) => r.id === row.id);
      if (!stored && row.proposalId) {
        origins.push({ containerId: null, origin: 'professional' });
        continue;
      }
      const resolved = resolvePlannedOrigin({
        stored: stored
          ? { containerId: stored.containerId ?? null, origin: stored.origin ?? 'manual' }
          : null,
        containerId: row.containerId,
        containerOrigin: (id) => liveOrigin.get(id) ?? null,
      });
      if (resolved === 'unknown_container') return { unknownContainer: i };
      origins.push(resolved);
    }

    for (const c of containers.upserts) {
      const index = ownContainers.findIndex((o) => o.id === c.id);
      const stored = ownContainers[index];
      if (stored && Date.parse(stored.recordedAt) > Date.parse(c.recordedAt)) continue;
      const next = stored
        ? {
            ...stored,
            fromDate: c.fromDate,
            toDate: c.toDate,
            recordedAt: new Date(c.recordedAt).toISOString(),
            deletedAt: null,
          }
        : {
            ...structuredClone(c),
            recordedAt: new Date(c.recordedAt).toISOString(),
            deletedAt: null,
          };
      if (index >= 0) ownContainers[index] = next;
      else ownContainers.push(next);
    }
    for (const d of containers.deletes) {
      const stored = ownContainers.find((c) => c.id === d.id);
      if (stored && Date.parse(stored.recordedAt) <= Date.parse(d.recordedAt)) {
        stored.deletedAt ??= NOW.toISOString();
        stored.recordedAt = new Date(d.recordedAt).toISOString();
      }
    }
    for (const d of deletes) {
      const stored = own.find((r) => r.id === d.id);
      if (stored && Date.parse(stored.recordedAt) <= Date.parse(d.recordedAt)) {
        stored.deletedAt ??= NOW.toISOString();
        stored.recordedAt = new Date(d.recordedAt).toISOString();
      }
    }
    for (const [i, row] of rows.entries()) {
      const index = own.findIndex((r) => r.id === row.id);
      const stored = own[index];
      if (stored && Date.parse(stored.recordedAt) > Date.parse(row.recordedAt)) continue;
      // An update keeps the row's proposal ("Propuesto por", spec 022 D27), as the database.
      const proposalId = stored
        ? ((stored as { proposalId?: string | null }).proposalId ?? null)
        : ((row as { proposalId?: string | null }).proposalId ?? null);
      const next = {
        ...structuredClone(row),
        proposalId,
        ...origins[i]!,
        recordedAt: new Date(row.recordedAt).toISOString(),
        deletedAt: null,
      };
      if (index >= 0) own[index] = next;
      else own.push(next);
    }
    return rows.flatMap((row) => {
      const stored = own.find((r) => r.id === row.id && r.deletedAt === null);
      if (!stored) return [];
      return [(({ deletedAt: _, ...live }) => live as unknown as R)(structuredClone(stored))];
    });
  }

  async writePlannedMealItems(
    userId: string,
    rows: readonly PlannedMealItem[],
    deletes: readonly PlanDelete[],
    containers?: PlanContainerWrites,
  ) {
    return this.writePlanRows(userId, 'plannedMealItems', rows, deletes, containers);
  }

  async writePlannedWorkouts(
    userId: string,
    rows: readonly PlannedWorkout[],
    deletes: readonly PlanDelete[],
    containers?: PlanContainerWrites,
  ) {
    return this.writePlanRows(userId, 'plannedWorkouts', rows, deletes, containers);
  }

  private ownerOf(test: (rows: UserRows) => boolean, userId: string) {
    for (const [owner, rows] of this.users) {
      if (test(rows)) return owner === userId ? ('own' as const) : ('other' as const);
    }
    return 'missing' as const;
  }

  async plannedItemOwner(userId: string, id: string) {
    return this.ownerOf((rows) => rows.plannedMealItems.some((r) => r.id === id), userId);
  }

  async plannedWorkoutOwner(userId: string, id: string) {
    return this.ownerOf((rows) => rows.plannedWorkouts.some((r) => r.id === id), userId);
  }

  // Weekly review, streak and calibration (spec 014)

  async listTargetsHistory(userId: string) {
    return this.rows(userId).targets.map((t) => ({ kcal: t.kcal, validFrom: t.validFrom }));
  }

  async listLoggedDays(userId: string, from: string, to: string) {
    const rows = this.rows(userId);
    const days = [
      ...rows.mealItems.filter((i) => !i.deleted).map((i) => i.localDate),
      ...rows.workouts
        .filter((w) => !w.deleted && w.inputMethod !== 'health_import')
        .map((w) => w.localDate),
      ...rows.weights.filter((w) => w.source === 'manual').map((w) => w.localDate),
    ].filter((day) => day >= from && day <= to);
    return [...new Set(days)].sort();
  }

  async getCalibrationChange(userId: string) {
    const at = this.rows(userId).calibratedAt;
    return at ? new Date(at) : null;
  }

  async listWeeklyReviews(userId: string, limit: number) {
    return structuredClone(this.rows(userId).weeklyReviews)
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
      .slice(0, limit);
  }

  async insertWeeklyReview(userId: string, draft: ReviewDraft, at: Date) {
    const rows = this.rows(userId);
    let stored = rows.weeklyReviews.find((r) => r.weekStart === draft.weekStart);
    if (!stored) {
      stored = { ...structuredClone(draft), createdAt: at.toISOString(), decidedAt: null };
      rows.weeklyReviews.push(stored);
      rows.weeklyReviews.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
    }
    return structuredClone(stored);
  }

  async decideWeeklyReview(
    userId: string,
    weekStart: string,
    decision: 'accepted' | 'rejected',
    at: Date,
    calibration: CalibrationWrite | null,
  ): Promise<ReviewDecisionResult> {
    const rows = this.rows(userId);
    const review = rows.weeklyReviews.find((r) => r.weekStart === weekStart);
    if (!review) return 'not_found';
    if (review.status !== 'proposed') return 'decided';
    if (rows.weeklyReviews.some((r) => r.weekStart > weekStart)) return 'stale';
    review.status = decision;
    review.decidedAt = at.toISOString();
    if (calibration) this.writeCalibration(rows, calibration, at);
    return 'ok';
  }

  async setCalibration(userId: string, write: CalibrationWrite, at: Date) {
    const rows = this.rows(userId);
    if (!rows.profile) return false;
    this.writeCalibration(rows, write, at);
    return true;
  }

  private writeCalibration(rows: UserRows, write: CalibrationWrite, at: Date) {
    const iso = at.toISOString();
    if (rows.profile) {
      rows.profile = {
        ...rows.profile,
        energyCalibrationKcal: write.calibrationKcal,
        goal: write.evaluation.goal,
        safetyFlags: write.evaluation.safetyFlags,
      };
    }
    rows.calibratedAt = iso;
    for (const t of rows.targets) if (t.validTo === null) t.validTo = iso;
    if (write.evaluation.targets) {
      rows.targets.push({ ...write.evaluation.targets, validFrom: iso, validTo: null });
    }
  }

  async deleteAllCheckins(userId: string, at: Date) {
    const iso = at.toISOString();
    this.rows(userId).healthDays = [];
    for (const c of this.rows(userId).checkins) {
      if (c.deletedAt === null) {
        c.deletedAt = iso;
        c.recordedAt = iso;
      }
    }
  }

  async workoutOwner(userId: string, id: string) {
    return this.ownerOf((rows) => rows.workouts.some((w) => w.id === id), userId);
  }

  // Photos of the meals (spec 043).

  getMealPhotoSettings: Store['getMealPhotoSettings'] = (...args) =>
    this.photos.getMealPhotoSettings(...args);
  setKeepMealPhotos: Store['setKeepMealPhotos'] = (userId, enabled) =>
    this.photos.setKeepMealPhotos(userId, enabled);
  listMealPhotos: Store['listMealPhotos'] = (...args) => this.photos.listMealPhotos(...args);
  checkMealPhoto: Store['checkMealPhoto'] = (...args) => this.photos.checkMealPhoto(...args);
  addMealPhoto: Store['addMealPhoto'] = (...args) => this.photos.addMealPhoto(...args);
  deleteMealPhoto: Store['deleteMealPhoto'] = (...args) => this.photos.deleteMealPhoto(...args);
  deleteMealPhotos: Store['deleteMealPhotos'] = (...args) => this.photos.deleteMealPhotos(...args);
  listMealPhotoFiles: Store['listMealPhotoFiles'] = (...args) =>
    this.photos.listMealPhotoFiles(...args);
  deleteEmptyMealPhotos: Store['deleteEmptyMealPhotos'] = (...args) =>
    this.photos.deleteEmptyMealPhotos(...args);
  listOrphanMealPhotoFiles: Store['listOrphanMealPhotoFiles'] = (...args) =>
    this.photos.listOrphanMealPhotoFiles(...args);

  async exportUser(userId: string): Promise<ExportRecord> {
    const rows = this.rows(userId);
    return {
      programs: structuredClone(rows.programs),
      healthMetrics: await this.listHealthMetrics(userId),
      checkins: [...rows.checkins]
        .sort((a, b) => a.localDate.localeCompare(b.localDate))
        .map((c) => ({ ...c })),
      profile: rows.profile,
      dietaryPrefs: rows.dietaryPrefs,
      targets: rows.targets,
      weights: rows.weights,
      mealItems: this.live(rows).sort(byDayThenTime),
      customFoods: this.extraFoods.filter((f) => f.ownerId === userId).map((f) => toFood(f, 'es')),
      recipeIngredients: this.extraFoods
        .filter((f) => f.ownerId === userId && f.origin === 'recipe')
        .flatMap((f) =>
          (this.recipeIngredients.get(f.id) ?? []).map((i) => ({ recipeId: f.id, ...i })),
        ),
      workouts: rows.workouts
        .filter((w) => !w.deleted)
        .map(({ deleted: _, ...w }) => ({ ...w, externalId: w.externalId ?? null }))
        .sort(newestWorkoutFirst)
        .reverse(),
      customExercises: this.customExercises
        .filter((e) => e.ownerId === userId)
        .map((e) => ({ ...e.exercise, deletedAt: e.deletedAt })),
      favouriteFoods: rows.favourites.map((f) => ({
        foodId: f.foodId,
        key: [...this.catalog, ...this.extraFoods].find((c) => c.id === f.foodId)?.key ?? '',
        createdAt: f.createdAt,
      })),
      plan: {
        mealItems: structuredClone(rows.plannedMealItems).sort(byDayThenTime),
        workouts: structuredClone(rows.plannedWorkouts).sort(byDayThenStart),
        containers: structuredClone(rows.planContainers).sort((a, b) =>
          a.fromDate.localeCompare(b.fromDate),
        ),
      },
      weeklyReviews: structuredClone(rows.weeklyReviews),
      trainingAdaptations: this.adaptations.export(userId),
      weeklyInsights: this.insights.export(userId),
      ...this.challenges.export(userId),
      safetyEvents: structuredClone(rows.safetyEvents),
      ...this.water.export(userId),
      ...this.photos.export(userId),
      ...this.strength.export(userId),
      ...this.community.export(userId),
      professionals: await this.pro.export(userId),
      consents: rows.consents,
      ...(await exportMemories(this.memory, userId)),
      pushDevices: this.push.export(userId),
      aiJobs: this.aiJobs.export(userId),
      aiUsage: rows.aiUsage.map((u) => ({
        feature: u.feature,
        model: u.model,
        inputTokens: u.inputTokens,
        outputTokens: u.outputTokens,
        createdAt: u.createdAt,
      })),
    };
  }

  // Closed beta (spec 018), same semantics as `store/beta-store.ts`.

  async isInvited(email: string) {
    return this.invites.has(email);
  }

  async hasAccountData(userId: string) {
    const rows = this.users.get(userId);
    return rows !== undefined && (rows.profile !== null || rows.consents.length > 0);
  }

  async deleteInvite(email: string) {
    this.invites.delete(email);
    this.labInvites.delete(email);
  }

  async isLabAccount(email: string) {
    return this.invites.has(email) && this.labInvites.has(email);
  }

  getAiJob: Store['getAiJob'] = (...args) => this.aiJobs.getAiJob(...args);
  findAiJobByRequest: Store['findAiJobByRequest'] = (...args) =>
    this.aiJobs.findAiJobByRequest(...args);
  findRunningAiJob: Store['findRunningAiJob'] = (...args) => this.aiJobs.findRunningAiJob(...args);
  insertAiJob: Store['insertAiJob'] = (...args) => this.aiJobs.insertAiJob(...args);
  countAiJobs: Store['countAiJobs'] = (...args) => this.aiJobs.countAiJobs(...args);
  setAiJobStep: Store['setAiJobStep'] = (...args) => this.aiJobs.setAiJobStep(...args);
  finishAiJob: Store['finishAiJob'] = (...args) => this.aiJobs.finishAiJob(...args);
  markAiJobSeen: Store['markAiJobSeen'] = (...args) => this.aiJobs.markAiJobSeen(...args);
  listUnseenAiJobs: Store['listUnseenAiJobs'] = (...args) => this.aiJobs.listUnseenAiJobs(...args);
  deleteAiJobsBefore: Store['deleteAiJobsBefore'] = (...args) =>
    this.aiJobs.deleteAiJobsBefore(...args);

  /** Apple refresh tokens by account (spec 018 AC11); the fake auth admin cascades them. */
  appleTokens = new Map<string, string>();

  async saveAppleToken(userId: string, refreshToken: string) {
    this.appleTokens.set(userId, refreshToken);
  }

  async getAppleToken(userId: string) {
    return this.appleTokens.get(userId) ?? null;
  }

  // Professional accounts (spec 022), in `fake-pro-store.ts`.

  listTrainingAdaptations: Store['listTrainingAdaptations'] = (...args) =>
    this.adaptations.listTrainingAdaptations(...args);
  insertTrainingAdaptation: Store['insertTrainingAdaptation'] = (...args) =>
    this.adaptations.insertTrainingAdaptation(...args);
  setAdaptationJob: Store['setAdaptationJob'] = (...args) =>
    this.adaptations.setAdaptationJob(...args);
  setAdaptationTexts: Store['setAdaptationTexts'] = (...args) =>
    this.adaptations.setAdaptationTexts(...args);
  decideTrainingAdaptation: Store['decideTrainingAdaptation'] = (...args) =>
    this.adaptations.decideTrainingAdaptation(...args);
  reopenTrainingAdaptation: Store['reopenTrainingAdaptation'] = (...args) =>
    this.adaptations.reopenTrainingAdaptation(...args);
  listWeeklyInsights: Store['listWeeklyInsights'] = (...args) =>
    this.insights.listWeeklyInsights(...args);
  insertWeeklyInsights: Store['insertWeeklyInsights'] = (...args) =>
    this.insights.insertWeeklyInsights(...args);
  takeInsightCall: Store['takeInsightCall'] = (...args) => this.insights.takeInsightCall(...args);
  setInsightTexts: Store['setInsightTexts'] = (...args) => this.insights.setInsightTexts(...args);

  getChallengesEnabled: Store['getChallengesEnabled'] = async (id) =>
    this.users.get(id)?.profile ? this.challenges.getChallengesEnabled(id) : null;
  setChallengesEnabled: Store['setChallengesEnabled'] = async (...args) =>
    this.users.get(args[0])?.profile ? this.challenges.setChallengesEnabled(...args) : false;
  listChallengeWeeks: Store['listChallengeWeeks'] = (id) => this.challenges.listChallengeWeeks(id);
  insertChallengeWeek: Store['insertChallengeWeek'] = (...args) =>
    this.challenges.insertChallengeWeek(...args);
  chooseChallenge: Store['chooseChallenge'] = (...args) => this.challenges.chooseChallenge(...args);
  completeChallenge: Store['completeChallenge'] = (...args) =>
    this.challenges.completeChallenge(...args);
  listAchievements: Store['listAchievements'] = (id) => this.challenges.listAchievements(id);
  addAchievements: Store['addAchievements'] = (...args) => this.challenges.addAchievements(...args);
  markChallengesSeen: Store['markChallengesSeen'] = (...args) =>
    this.challenges.markChallengesSeen(...args);
  getAchievementHistory: Store['getAchievementHistory'] = async (userId) => {
    const rows = this.rows(userId);
    return {
      workoutDays: rows.workouts
        .filter((w) => !w.deleted && w.inputMethod !== 'health_import')
        .map((w) => w.localDate),
      firstRecipeOn: this.firstRecipeOn.get(userId) ?? null,
    };
  };
  listPlannedMealTimes: Store['listPlannedMealTimes'] = async (userId, from, to) =>
    this.rows(userId)
      .plannedMealItems.filter(
        (i) => i.deletedAt === null && i.localDate >= from && i.localDate <= to,
      )
      .map(({ localDate, recordedAt }) => ({ localDate, plannedAt: recordedAt }));
  listMemories: Store['listMemories'] = (...args) => this.memory.listMemories(...args);
  getMemoryEnabled: Store['getMemoryEnabled'] = (id) => this.memory.getMemoryEnabled(id);
  setMemoryEnabled: Store['setMemoryEnabled'] = (...[id, enabled]) =>
    this.memory.setMemoryEnabled(id, enabled);
  addMemoryProposals: Store['addMemoryProposals'] = (...args) =>
    this.memory.addMemoryProposals(...args);
  decideMemory: Store['decideMemory'] = (...args) => this.memory.decideMemory(...args);
  decideMemoryPattern: Store['decideMemoryPattern'] = (...args) =>
    this.memory.decideMemoryPattern(...args);
  updateMemoryText: Store['updateMemoryText'] = (...args) => this.memory.updateMemoryText(...args);
  deleteMemory: Store['deleteMemory'] = (...args) => this.memory.deleteMemory(...args);
  deleteMemories: Store['deleteMemories'] = (userId) => this.memory.deleteMemories(userId);
  deleteMemoryProposalsBefore: Store['deleteMemoryProposalsBefore'] = (before) =>
    this.memory.deleteMemoryProposalsBefore(before);
  savePushDevice: Store['savePushDevice'] = (...args) => this.push.savePushDevice(...args);
  deletePushDevice: Store['deletePushDevice'] = (...args) => this.push.deletePushDevice(...args);
  listPushDevices: Store['listPushDevices'] = (userId) => this.push.listPushDevices(userId);
  listTicketedPushDevices: Store['listTicketedPushDevices'] = () =>
    this.push.listTicketedPushDevices();
  claimProposalPush: Store['claimProposalPush'] = (...args) => this.push.claimProposalPush(...args);
  setPushTickets: Store['setPushTickets'] = (tickets) => this.push.setPushTickets(tickets);
  deletePushDevices: Store['deletePushDevices'] = (ids) => this.push.deletePushDevices(ids);
  deletePushDevicesBefore: Store['deletePushDevicesBefore'] = (before) =>
    this.push.deletePushDevicesBefore(before);
  listWaterEntries: Store['listWaterEntries'] = (...args) => this.water.listWaterEntries(...args);
  upsertWaterEntry: Store['upsertWaterEntry'] = (...args) => this.water.upsertWaterEntry(...args);
  deleteWaterEntry: Store['deleteWaterEntry'] = (...args) => this.water.deleteWaterEntry(...args);
  listWaterFoodDrinks: Store['listWaterFoodDrinks'] = (...args) =>
    this.water.listWaterFoodDrinks(...args);
  listWaterDays: Store['listWaterDays'] = (...args) => this.water.listWaterDays(...args);
  setWaterHotDay: Store['setWaterHotDay'] = (...args) => this.water.setWaterHotDay(...args);
  getWaterTarget: Store['getWaterTarget'] = (userId) => this.water.getWaterTarget(userId);
  setWaterTarget: Store['setWaterTarget'] = (userId, ml) => this.water.setWaterTarget(userId, ml);
  getAlias: Store['getAlias'] = (...args) => this.community.getAlias(...args);
  setAlias: Store['setAlias'] = (...args) => this.community.setAlias(...args);
  getPublication: Store['getPublication'] = (...args) => this.community.getPublication(...args);
  savePublication: Store['savePublication'] = (...args) => this.community.savePublication(...args);
  withdrawPublication: Store['withdrawPublication'] = (...args) =>
    this.community.withdrawPublication(...args);
  countPublicationsSince: Store['countPublicationsSince'] = (...args) =>
    this.community.countPublicationsSince(...args);
  listCommunityRecipes: Store['listCommunityRecipes'] = (...args) =>
    this.community.listCommunityRecipes(...args);
  listDishRatings: Store['listDishRatings'] = () => this.community.listDishRatings();
  countSaves: Store['countSaves'] = (...args) => this.community.countSaves(...args);
  getRatingTotals: Store['getRatingTotals'] = (...args) => this.community.getRatingTotals(...args);
  listUserRatings: Store['listUserRatings'] = (...args) => this.community.listUserRatings(...args);
  setRating: Store['setRating'] = (...args) => this.community.setRating(...args);
  countRatingsSince: Store['countRatingsSince'] = (...args) =>
    this.community.countRatingsSince(...args);
  listReportedFoodIds: Store['listReportedFoodIds'] = (...args) =>
    this.community.listReportedFoodIds(...args);
  countReportsSince: Store['countReportsSince'] = (...args) =>
    this.community.countReportsSince(...args);
  addReport: Store['addReport'] = (...args) => this.community.addReport(...args);
  getBasedOnAlias: Store['getBasedOnAlias'] = (...args) => this.community.getBasedOnAlias(...args);
  getStrengthComparison: Store['getStrengthComparison'] = (userId) =>
    this.strength.getStrengthComparison(userId);
  setStrengthComparison: Store['setStrengthComparison'] = (userId, comparison) =>
    this.strength.setStrengthComparison(userId, comparison);
  listStrengthLifts: Store['listStrengthLifts'] = (...args) =>
    this.strength.listStrengthLifts(...args);
  listStrengthReferences: Store['listStrengthReferences'] = (...args) =>
    this.strength.listStrengthReferences(...args);
  listStrengthCohorts: Store['listStrengthCohorts'] = (...args) =>
    this.strength.listStrengthCohorts(...args);
  listCohortUsers: Store['listCohortUsers'] = (...args) => this.strength.listCohortUsers(...args);
  saveStrengthCohort: Store['saveStrengthCohort'] = (...args) =>
    this.strength.saveStrengthCohort(...args);
  getProfessional: Store['getProfessional'] = (...args) => this.pro.getProfessional(...args);
  requestProfessional: Store['requestProfessional'] = (...args) =>
    this.pro.requestProfessional(...args);
  saveLinkCode: Store['saveLinkCode'] = (...args) => this.pro.saveLinkCode(...args);
  getLinkCodeExpiry: Store['getLinkCodeExpiry'] = (...args) => this.pro.getLinkCodeExpiry(...args);
  redeemLinkCode: Store['redeemLinkCode'] = (...args) => this.pro.redeemLinkCode(...args);
  listClientLinks: Store['listClientLinks'] = (...args) => this.pro.listClientLinks(...args);
  setLinkScopes: Store['setLinkScopes'] = (...args) => this.pro.setLinkScopes(...args);
  endLink: Store['endLink'] = (...args) => this.pro.endLink(...args);
  listProLinks: Store['listProLinks'] = (...args) => this.pro.listProLinks(...args);
  getActiveProLink: Store['getActiveProLink'] = (...args) => this.pro.getActiveProLink(...args);
  setLinkLabel: Store['setLinkLabel'] = (...args) => this.pro.setLinkLabel(...args);
  recordLinkView: Store['recordLinkView'] = (...args) => this.pro.recordLinkView(...args);
  createProposal: Store['createProposal'] = (...args) => this.pro.createProposal(...args);
  expireProposals: Store['expireProposals'] = (...args) => this.pro.expireProposals(...args);
  listClientProposals: Store['listClientProposals'] = (...args) =>
    this.pro.listClientProposals(...args);
  listProProposals: Store['listProProposals'] = (...args) => this.pro.listProProposals(...args);
  getClientProposal: Store['getClientProposal'] = (...args) => this.pro.getClientProposal(...args);
  getProProposal: Store['getProProposal'] = (...args) => this.pro.getProProposal(...args);
  acceptProposal: Store['acceptProposal'] = (...args) => this.pro.acceptProposal(...args);
  closeProposal: Store['closeProposal'] = (...args) => this.pro.closeProposal(...args);
  getTargetOverride: Store['getTargetOverride'] = (userId) => this.pro.getTargetOverride(userId);
  suspendTargetOverride: Store['suspendTargetOverride'] = (...args) =>
    this.pro.suspendTargetOverride(...args);
  removeTargetOverride: Store['removeTargetOverride'] = (...args) =>
    this.pro.removeTargetOverride(...args);
  deleteUnacceptedProposals: Store['deleteUnacceptedProposals'] = (proId) =>
    this.pro.deleteUnacceptedProposals(proId);
}

export async function createTestTokens() {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256' };
  const verifyToken = createJwtVerifier({
    jwks: createLocalJWKSet({ keys: [jwk] }),
    issuer: ISSUER,
  });

  async function sign(
    claims: { sub?: string; email?: string; aud?: string; iss?: string } = {},
    expiresAt: Date = new Date(Date.now() + 3600_000),
  ) {
    return new SignJWT({ email: claims.email ?? 'ana@example.com', role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test' })
      .setSubject(claims.sub ?? USER_ID)
      .setIssuer(claims.iss ?? ISSUER)
      .setAudience(claims.aud ?? 'authenticated')
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .sign(privateKey);
  }

  return { verifyToken, sign };
}

/** What the fake model answers to a label photo: a reading, or the failure of the call. */
export type FakeLabelAnswer = LabelReading | AiUnavailableError;

export function labelUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'label_scan',
    model: 'claude-haiku-5-5',
    inputTokens: status === 'error' ? 0 : 1200,
    outputTokens: status === 'error' ? 0 : 150,
    costUsd: status === 'error' ? 0 : 0.000195,
    latencyMs: 900,
    status,
  };
}

export function mealUsage(
  feature: 'meal_text' | 'meal_photo' | 'meal_correction',
  status: AiUsage['status'] = 'ok',
): AiUsage {
  return {
    feature,
    model: 'claude-haiku-5-5',
    inputTokens: status === 'error' ? 0 : 3000,
    outputTokens: status === 'error' ? 0 : 400,
    costUsd: status === 'error' ? 0 : 0.0005,
    latencyMs: 2500,
    status,
  };
}

/** One `search_foods` result as the tool sends it to the model (spec 007). */
export interface FakeToolResult {
  results: {
    query: string;
    foods: {
      ref: string;
      name: string;
      /** Synonyms, only for the meal drafts and foods that have them. */
      alsoCalled?: string[];
      unit: string;
      kcalPer100: number;
      servings: { ref: string; label: string; grams: number }[];
    }[];
  }[];
}

/**
 * The meal model: the searches it makes (one array of queries per round), then its answer, built from
 * what the tool returned. Records the inputs it received and the raw tool results.
 */
export interface FakeMealModel {
  searches: string[][];
  answer: ((results: FakeToolResult[]) => MealReading) | AiUnavailableError | null;
  calls: MealInput[];
  toolResults: string[];
}

/** The correction model (spec 038), as `FakeMealModel`. */
export interface FakeCorrectionModel {
  searches: string[][];
  answer: ((results: FakeToolResult[]) => MealCorrectionReading) | AiUnavailableError | null;
  calls: MealCorrectionInput[];
}

/** The feedback model (spec 008): its answer, built from the input, and the inputs it received. */
export interface FakeFeedbackModel {
  answer: ((input: FeedbackPromptInput) => FeedbackReading) | AiUnavailableError | null;
  calls: FeedbackPromptInput[];
}

export function feedbackUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'daily_feedback',
    model: 'claude-haiku-5-5',
    inputTokens: status === 'error' ? 0 : 1500,
    outputTokens: status === 'error' ? 0 : 150,
    costUsd: status === 'error' ? 0 : 0.000225,
    latencyMs: 1200,
    status,
  };
}

/** The workout model (spec 012): its answer, built from the input, and the inputs it received. */
export interface FakeWorkoutModel {
  answer: ((input: WorkoutReadInput) => WorkoutReading) | AiUnavailableError | null;
  calls: WorkoutReadInput[];
}

export function workoutUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'workout_text',
    model: 'claude-haiku-5-5',
    inputTokens: status === 'error' ? 0 : 5200,
    outputTokens: status === 'error' ? 0 : 300,
    costUsd: status === 'error' ? 0 : 0.00067,
    latencyMs: 1500,
    status,
  };
}

/**
 * The voice command model (spec 021): the tool calls it makes first, in order, then its answer, built
 * from the parsed tool results; and the inputs it received.
 */
export interface FakeVoiceModel {
  tools: [name: string, input: unknown][];
  toolResults: unknown[];
  answer: ((results: unknown[]) => VoiceReading) | AiUnavailableError | null;
  calls: VoiceCommandInput[];
}

export function voiceUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'voice_command',
    model: 'claude-haiku-5-5',
    inputTokens: status === 'error' ? 0 : 9000,
    outputTokens: status === 'error' ? 0 : 600,
    costUsd: status === 'error' ? 0 : 0.0012,
    latencyMs: 2500,
    status,
  };
}

/** The meal plan model (spec 025 part c): its answer, built from the slice, and the inputs it received. */
export interface FakeMealPlanModel {
  answer: ((slice: MealPlanAiSlice) => MealPlanAiOutput) | AiUnavailableError | null;
  calls: MealPlanChooseInput[];
}

export interface FakeWorkoutProgramModel {
  answer: ((slice: WorkoutProgramAiSlice) => WorkoutProgramAiOutput) | AiUnavailableError | null;
  calls: WorkoutProgramChooseInput[];
}

/** The adaptive training model (spec 031): its answer, built from the slice, and what it received. */
export interface FakeAdaptationModel {
  answer:
    ((slice: TrainingAdaptationAiSlice) => TrainingAdaptationAiOutput) | AiUnavailableError | null;
  calls: TrainingAdaptationExplainInput[];
}

export function adaptationUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return { ...workoutProgramUsage(status), feature: 'training_adaptation' };
}

/** Claude wording the weekly insights (spec 035). */
export interface FakeInsightModel {
  answer: ((slice: InsightsAiSlice) => InsightsAiOutput) | AiUnavailableError | null;
  calls: InsightsAiSlice[];
}

export function insightsUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'weekly_insights',
    model: 'claude-haiku-5-5',
    inputTokens: status === 'error' ? 0 : 3000,
    outputTokens: status === 'error' ? 0 : 1500,
    costUsd: status === 'error' ? 0 : 0.00105,
    latencyMs: 1200,
    status,
  };
}

export function workoutProgramUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'workout_program',
    model: 'claude-opus-5-5',
    inputTokens: status === 'error' ? 0 : 12000,
    outputTokens: status === 'error' ? 0 : 4000,
    costUsd: status === 'error' ? 0 : 0.128,
    latencyMs: 60000,
    status,
  };
}

export function mealPlanUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'meal_plan',
    model: 'claude-opus-5-5',
    inputTokens: status === 'error' ? 0 : 6000,
    outputTokens: status === 'error' ? 0 : 2500,
    costUsd: status === 'error' ? 0 : 0.074,
    latencyMs: 40000,
    status,
  };
}

/** The assistant model (spec 015): its answer, built from the input, and the inputs it received. */
export interface FakeAssistantModel {
  answer: ((input: AssistantAskInput) => AssistantReading) | AiUnavailableError | null;
  calls: AssistantAskInput[];
  /**
   * The streamed call (spec 019) fails as AI unavailable after this many characters of the answer's
   * text; null: it does not fail.
   */
  failAfterText: number | null;
  /** The streamed call was stopped by the API (a reply decided from the facts, a refused sentence). */
  stopped: boolean;
}

export function assistantUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return {
    feature: 'assistant',
    model: 'claude-haiku-5-5',
    inputTokens: status === 'error' ? 0 : 11_000,
    outputTokens: status === 'error' ? 0 : 400,
    costUsd: status === 'error' ? 0 : 0.0016,
    latencyMs: status === 'error' ? 20_000 : 4700,
    status,
  };
}

/** The coach model (spec 033): the tools it asks for, what they answered, and its reading. */
export interface FakeCoachModel {
  tools: [name: string, input: unknown][];
  toolResults: string[];
  answer: ((input: CoachAskInput) => CoachReading) | AiUnavailableError | null;
  calls: CoachAskInput[];
}

export function coachUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return { ...assistantUsage(status), feature: 'coach', model: 'claude-opus-5-6' };
}

/** The memory model (spec 032): what it finds next and the sentences it received. */
export interface FakeMemoryModel {
  answer: MemoryReading | AiUnavailableError | null;
  calls: MemoryProposeRequest[];
}

export function memoryUsage(status: AiUsage['status'] = 'ok'): AiUsage {
  return { ...assistantUsage(status), feature: 'memory' };
}

export interface TestAppOptions {
  /** The closed beta's invite list (spec 018 AC7). Off by default, as in dev. */
  betaInviteOnly?: boolean;
  /** The global AI budget per UTC day (spec 018 AC14). None by default, as in dev. */
  aiDailyBudgetUsd?: number;
  /** Whether the Sign in with Apple key is configured (spec 018 AC11). Yes by default. */
  apple?: boolean;
  /** `ASSISTANT_LAB_EMAILS` (spec 019 AC14). Nobody by default. */
  assistantLabEmails?: string[];
  /** `STRENGTH_COHORT_SYNTHETIC=include` (spec 024 AC16). Off by default. */
  strengthCohortSynthetic?: boolean;
  /** `PREMIUM_AI_ACCESS` (spec 028 AC8). `lab` by default, as in production. */
  premiumAiAccess?: PremiumAccess;
  /** `CRON_SECRET` (spec 028 AC7). Unset by default. */
  cronSecret?: string;
  /** False: no `EXPO_ACCESS_TOKEN` (spec 034). */
  push?: boolean;
}

/** Apple's token endpoints (spec 018 AC11): what they answer and what they were sent. */
export interface FakeApple {
  /** The refresh token the next exchange returns; null: Apple refuses the code. */
  refreshToken: string | null;
  revokeFails: boolean;
  exchanged: string[];
  /** Each revoked token, with the number of deleted accounts at that moment. */
  revoked: { token: string; deletedBefore: number }[];
}

export async function createTestApp(options: TestAppOptions = {}) {
  const store = new FakeStore();
  const deleted: string[] = [];
  const authAdmin: AuthAdmin = {
    async deleteUser(userId) {
      // Mirrors the DB: cascade on everything except ai_usage, which only loses its user id.
      deleted.push(userId);
      store.orphanAiUsage.push(
        ...(store.users.get(userId)?.aiUsage ?? []).map(({ jobId: _, ...usage }) => usage),
      );
      store.aiJobs.deleteUser(userId);
      store.users.delete(userId);
      store.appleTokens.delete(userId);
      store.pro.deleteUser(userId);
      store.water.deleteUser(userId);
      store.photos.deleteUser(userId);
      store.memory.deleteUser(userId);
      store.push.deleteUser(userId);
      store.adaptations.deleteUser(userId);
      store.insights.deleteUser(userId);
      store.challenges.deleteUser(userId);
      store.strength.deleteUser(userId);
      // The user's foods go; other users' logs and plans keep their snapshots (spec 026 AC16).
      const own = new Set(store.extraFoods.filter((f) => f.ownerId === userId).map((f) => f.id));
      store.community.deleteUser(userId, own);
      for (const rows of store.users.values()) {
        for (const item of [...rows.mealItems, ...rows.plannedMealItems]) {
          if (item.foodId && own.has(item.foodId)) {
            item.foodId = null;
            item.servingId = null;
          }
        }
        rows.favourites = rows.favourites.filter((f) => !own.has(f.foodId));
      }
      for (const f of store.extraFoods) {
        if (f.ownerId === userId) store.recipeIngredients.delete(f.id);
      }
      store.extraFoods = store.extraFoods.filter((f) => f.ownerId !== userId);
      store.customExercises = store.customExercises.filter((e) => e.ownerId !== userId);
    },
  };
  const tokens = await createTestTokens();
  /** Open Food Facts: answers by barcode (anything else is unknown) and the codes it was asked for. */
  const off = { answers: new Map<string, OffLookup>(), calls: [] as string[] };
  /** The label model: what it answers next and the images it received. */
  const label = { answer: null as FakeLabelAnswer | null, calls: [] as string[] };
  const readLabel: ReadLabel = async (image) => {
    label.calls.push(image.data);
    if (label.answer === null) throw new Error('no fake label answer set');
    if (label.answer instanceof AiUnavailableError) throw label.answer;
    return { reading: label.answer, usage: labelUsage() };
  };
  const meal: FakeMealModel = { searches: [], answer: null, calls: [], toolResults: [] };
  const readMeal: ReadMeal = async (input, searchFoods) => {
    meal.calls.push(input);
    const results: FakeToolResult[] = [];
    for (const queries of meal.searches) {
      const text = await searchFoods(queries);
      meal.toolResults.push(text);
      results.push(JSON.parse(text) as FakeToolResult);
    }
    if (meal.answer === null) throw new Error('no fake meal answer set');
    if (meal.answer instanceof AiUnavailableError) throw meal.answer;
    const feature = input.kind === 'photo' ? 'meal_photo' : 'meal_text';
    return { reading: meal.answer(results), usage: mealUsage(feature) };
  };
  const correction: FakeCorrectionModel = { searches: [], answer: null, calls: [] };
  const readMealCorrection: ReadMealCorrection = async (input, searchFoods) => {
    correction.calls.push(input);
    const results: FakeToolResult[] = [];
    for (const queries of correction.searches) {
      results.push(JSON.parse(await searchFoods(queries)) as FakeToolResult);
    }
    if (correction.answer === null) throw new Error('no fake correction answer set');
    if (correction.answer instanceof AiUnavailableError) throw correction.answer;
    return { reading: correction.answer(results), usage: mealUsage('meal_correction') };
  };
  /** The feedback model: what it answers next and the inputs it received (spec 008). */
  const feedback: FakeFeedbackModel = { answer: null, calls: [] };
  const wordFeedback: WordFeedback = async (input) => {
    feedback.calls.push(input);
    if (feedback.answer === null) throw new Error('no fake feedback answer set');
    if (feedback.answer instanceof AiUnavailableError) throw feedback.answer;
    return { reading: feedback.answer(input), usage: feedbackUsage() };
  };
  /** The workout model: what it answers next and the inputs it received (spec 012). */
  const workout: FakeWorkoutModel = { answer: null, calls: [] };
  const readWorkout: ReadWorkout = async (input) => {
    workout.calls.push(input);
    if (workout.answer === null) throw new Error('no fake workout answer set');
    if (workout.answer instanceof AiUnavailableError) throw workout.answer;
    return { reading: workout.answer(input), usage: workoutUsage() };
  };
  /** The assistant model: what it answers next and the inputs it received (spec 015). */
  const assistant: FakeAssistantModel = {
    answer: null,
    calls: [],
    failAfterText: null,
    stopped: false,
  };
  const askAssistant: AskAssistant = async (input) => {
    assistant.calls.push(input);
    if (assistant.answer === null) throw new Error('no fake assistant answer set');
    if (assistant.answer instanceof AiUnavailableError) throw assistant.answer;
    return { reading: assistant.answer(input), usage: assistantUsage() };
  };
  const memoryModel: FakeMemoryModel = { answer: null, calls: [] };
  const findMemories: FindMemories = async (input) => {
    memoryModel.calls.push(input);
    if (memoryModel.answer === null) throw new Error('no fake memory answer set');
    if (memoryModel.answer instanceof AiUnavailableError) throw memoryModel.answer;
    return { reading: memoryModel.answer, usage: memoryUsage() };
  };
  const voice: FakeVoiceModel = { tools: [], toolResults: [], answer: null, calls: [] };
  const readVoiceCommand: ReadVoiceCommand = async (input, handlers) => {
    voice.calls.push(input);
    const results: unknown[] = [];
    for (const [name, toolInput] of voice.tools) {
      const result: unknown = JSON.parse(await handleVoiceTool(handlers, name, toolInput));
      voice.toolResults.push(result);
      results.push(result);
    }
    if (voice.answer === null) throw new Error('no fake voice answer set');
    if (voice.answer instanceof AiUnavailableError) throw voice.answer;
    return { reading: voice.answer(results), usage: voiceUsage() };
  };
  const mealPlan: FakeMealPlanModel = { answer: null, calls: [] };
  const chooseMealPlan: ChooseMealPlan = async (input) => {
    mealPlan.calls.push(input);
    if (mealPlan.answer === null) throw new Error('no fake meal plan answer set');
    if (mealPlan.answer instanceof AiUnavailableError) throw mealPlan.answer;
    return { output: mealPlan.answer(input.slice), usage: mealPlanUsage() };
  };
  const workoutProgram: FakeWorkoutProgramModel = { answer: null, calls: [] };
  const chooseWorkoutProgram: ChooseWorkoutProgram = async (input) => {
    workoutProgram.calls.push(input);
    if (workoutProgram.answer === null) throw new Error('no fake workout program answer set');
    if (workoutProgram.answer instanceof AiUnavailableError) throw workoutProgram.answer;
    return { output: workoutProgram.answer(input.slice), usage: workoutProgramUsage() };
  };
  const adaptationModel: FakeAdaptationModel = { answer: null, calls: [] };
  const explainTrainingAdaptation: ExplainTrainingAdaptation = async (input) => {
    adaptationModel.calls.push(input);
    if (adaptationModel.answer === null) throw new Error('no fake adaptation answer set');
    if (adaptationModel.answer instanceof AiUnavailableError) throw adaptationModel.answer;
    return { output: adaptationModel.answer(input.slice), usage: adaptationUsage() };
  };
  const insightModel: FakeInsightModel = { answer: null, calls: [] };
  const wordInsights: WordInsights = async (slice) => {
    insightModel.calls.push(slice);
    if (insightModel.answer === null) throw new Error('no fake insights answer set');
    if (insightModel.answer instanceof AiUnavailableError) throw insightModel.answer;
    return { output: insightModel.answer(slice), usage: insightsUsage() };
  };
  /**
   * The same model, streamed (spec 019): its reading as JSON in the schema's order (the facts first),
   * reported in chunks of 8 characters.
   */
  const streamAssistant: StreamAssistant = async (input, { onPartial, signal }) => {
    assistant.calls.push(input);
    if (assistant.answer === null) throw new Error('no fake assistant answer set');
    if (assistant.answer instanceof AiUnavailableError) throw assistant.answer;
    const reading = assistant.answer(input);
    const { text, ...facts } = reading;
    const json = JSON.stringify({
      kind: facts.kind,
      signals: facts.signals,
      dataEntry: facts.dataEntry,
      passageIds: facts.passageIds,
      contextRefs: facts.contextRefs,
      text,
      language: facts.language,
    });
    const textStart = json.indexOf('"text":"') + '"text":"'.length;
    for (let end = 8; end < json.length + 8; end += 8) {
      if (signal?.aborted) {
        assistant.stopped = true;
        return { reading: null, usage: assistantUsage() };
      }
      if (assistant.failAfterText !== null && end > textStart + assistant.failAfterText) {
        throw new AiUnavailableError('error', assistantUsage('error'), 'assistant: time-out');
      }
      onPartial(partialAssistantReading(json.slice(0, Math.min(end, json.length))));
    }
    return { reading, usage: assistantUsage() };
  };
  const coach: FakeCoachModel = { tools: [], toolResults: [], answer: null, calls: [] };
  /** Runs its tools, then writes the facts and the text sentence by sentence (spec 033). */
  const streamCoach: StreamCoach = async (input, toolbox, { onStep, onPartial, signal }) => {
    coach.calls.push(input);
    onStep?.('reading');
    for (const [name, toolInput] of coach.tools) {
      const step = COACH_TOOL_STEPS[name];
      if (step) onStep?.(step);
      coach.toolResults.push(await toolbox.run(name, toolInput));
    }
    if (coach.answer === null) throw new Error('no fake coach answer set');
    if (coach.answer instanceof AiUnavailableError) throw coach.answer;
    const reading = coach.answer(input);
    onStep?.('writing');
    onPartial({ header: reading, text: '', textDone: false });
    let text = '';
    for (const piece of reading.text.split(/(?<=\. )/)) {
      if (signal?.aborted) return { reading: null, usage: coachUsage() };
      text += piece;
      onPartial({ header: reading, text, textDone: false });
    }
    return { reading: signal?.aborted ? null : reading, usage: coachUsage() };
  };
  const clock = { now: NOW };
  const monitor = createRecordingMonitor();
  const apple: FakeApple = {
    refreshToken: 'apple-refresh-token',
    revokeFails: false,
    exchanged: [],
    revoked: [],
  };
  /** The work started after a response (spec 028); `settle()` waits for all of it. */
  const background: Promise<void>[] = [];
  async function settle() {
    while (background.length > 0) await Promise.all(background.splice(0));
  }
  /** Expo's push service (spec 034): what it was sent and what it answers. */
  const push = {
    sent: [] as PushMessage[],
    /** By token; a ticket when missing. */
    answers: new Map<string, PushTicket>(),
    /** By ticket id; no receipt yet when missing. */
    receipts: new Map<string, string | null>(),
    asked: [] as string[],
    down: false,
  };
  const photoFiles = new FakePhotoFiles(() => clock.now);
  store.photos.files = photoFiles;
  const deps: Deps = {
    push:
      options.push === false
        ? null
        : {
            async send(messages) {
              if (push.down) throw new Error('Expo push send failed with HTTP 503');
              push.sent.push(...messages);
              return messages.map(
                (m) => push.answers.get(m.to) ?? { ticketId: `ticket-${push.sent.indexOf(m)}` },
              );
            },
            async receipts(ids) {
              if (push.down) throw new Error('Expo push getReceipts failed with HTTP 503');
              push.asked.push(...ids);
              return new Map([...push.receipts].filter(([id]) => ids.includes(id)));
            },
          },
    verifyToken: tokens.verifyToken,
    store,
    authAdmin,
    photoFiles,
    lookupProduct: async (barcode) => {
      off.calls.push(barcode);
      return off.answers.get(barcode) ?? { status: 'not_found' };
    },
    readLabel,
    readMeal,
    readMealCorrection,
    wordFeedback,
    readWorkout,
    askAssistant,
    readVoiceCommand,
    chooseMealPlan,
    chooseWorkoutProgram,
    explainTrainingAdaptation,
    wordInsights,
    findMemories,
    streamAssistant,
    streamCoach,
    monitor,
    betaInviteOnly: options.betaInviteOnly ?? false,
    aiDailyBudgetUsd: options.aiDailyBudgetUsd ?? null,
    apple:
      options.apple === false
        ? null
        : {
            async exchange(code) {
              apple.exchanged.push(code);
              return apple.refreshToken;
            },
            async revoke(token) {
              apple.revoked.push({ token, deletedBefore: deleted.length });
              if (apple.revokeFails) throw new Error('Apple token revoke failed with HTTP 500');
            },
          },
    assistantLabEmails: options.assistantLabEmails ?? [],
    strengthCohortSynthetic: options.strengthCohortSynthetic ?? false,
    premiumAiAccess: options.premiumAiAccess ?? 'lab',
    cronSecret: options.cronSecret ?? null,
    background: (task) => {
      background.push(task);
    },
    now: () => clock.now,
  };
  const app = createApp({ webOrigins: ['http://localhost:8081'], version: 'test', deps, monitor });
  const token = await tokens.sign();

  async function call(method: string, path: string, body?: unknown, bearer: string | null = token) {
    const headers: Record<string, string> = {};
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    return app.request(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  return {
    app,
    store,
    deleted,
    tokens,
    token,
    call,
    off,
    label,
    meal,
    correction,
    feedback,
    workout,
    assistant,
    coach,
    memoryModel,
    voice,
    mealPlan,
    workoutProgram,
    adaptationModel,
    insightModel,
    clock,
    monitor,
    apple,
    push,
    photoFiles,
    deps,
    settle,
  };
}

/** A monitor that keeps what would go to Sentry (spec 018). */
export function createRecordingMonitor() {
  const exceptions: { error: unknown; context: ExceptionContext }[] = [];
  const warnings: { message: string; fingerprint: string[] }[] = [];
  const monitor: Monitor & { exceptions: typeof exceptions; warnings: typeof warnings } = {
    exceptions,
    warnings,
    exception: (error, context) => {
      exceptions.push({ error, context });
    },
    warning: (message, fingerprint) => {
      warnings.push({ message, fingerprint });
    },
    flush: async () => undefined,
  };
  return monitor;
}

/** A valid adult profile (35-year-old woman, 165 cm, 70 kg, seated, no training, lose). */
export function profileInput(overrides: Partial<ProfileInput> = {}): ProfileInput {
  return {
    sex: 'female',
    birthDate: '1991-05-20',
    heightCm: 165,
    weightKg: 70,
    targetWeightKg: 62,
    jobActivity: 'sedentary',
    plannedActivities: [],
    goal: 'lose',
    trainingFocus: 'general_fitness',
    injuries: null,
    healthFlags: [],
    units: 'metric',
    locale: 'es',
    dietaryPrefs: { dietType: 'omnivore', allergies: [], dislikes: [], restrictions: [] },
    today: TODAY,
    ...overrides,
  };
}

const newestWorkoutFirst = (a: Workout, b: Workout) =>
  b.localDate.localeCompare(a.localDate) || b.startedAt.localeCompare(a.startedAt);

const byDayThenTime = (
  a: { localDate: string; recordedAt: string },
  b: { localDate: string; recordedAt: string },
) => a.localDate.localeCompare(b.localDate) || a.recordedAt.localeCompare(b.recordedAt);

/** Planned sessions by day and start time, untimed last (as Postgres sorts nulls ascending). */
const byDayThenStart = (a: PlannedWorkout, b: PlannedWorkout) =>
  a.localDate.localeCompare(b.localDate) ||
  (a.startMinute ?? 1440) - (b.startMinute ?? 1440) ||
  a.recordedAt.localeCompare(b.recordedAt);

/** Ids of the catalog fixture, so tests can refer to its foods and servings. */
export const FOOD = {
  egg: 'f1000000-0000-4000-8000-000000000001',
  eggMedium: 'f1000000-0000-4000-8000-0000000000a1',
  eggLarge: 'f1000000-0000-4000-8000-0000000000a2',
  milk: 'f1000000-0000-4000-8000-000000000002',
  milkGlass: 'f1000000-0000-4000-8000-0000000000b1',
  goatMilk: 'f1000000-0000-4000-8000-000000000003',
  bread: 'f1000000-0000-4000-8000-000000000004',
  /** A drink in ml (spec 020): values per 100 ml, its can in ml, density 1.04. */
  cola: 'f1000000-0000-4000-8000-000000000005',
  colaCan: 'f1000000-0000-4000-8000-0000000000c1',
} as const;

/** A small catalog: egg, two milks, bread and a cola in ml, with real-looking values per 100 g or ml. */
export function catalogFixture(): CatalogFood[] {
  const food = (
    id: string,
    key: string,
    nameEs: string,
    nameEn: string,
    popularity: number,
    per100g: CatalogFood['per100g'],
    servings: CatalogFood['servings'] = [],
    synonymsEs: string[] = [],
  ): CatalogFood => ({
    id,
    key,
    source: 'ciqual-2025',
    nameEs,
    nameEn,
    synonymsEs,
    popularity,
    per100g,
    servings,
    origin: 'catalog',
    unit: 'g',
    brand: null,
    barcode: null,
    ownerId: null,
    allergens: [],
    traces: [],
    fetchedAt: null,
    density: null,
    recipe: null,
  });
  return [
    food(
      FOOD.egg,
      'd-huevo',
      'Huevo',
      'Egg',
      9,
      { kcal: 140, proteinG: 12.7, carbsG: 0.3, fatG: 9.83, fiberG: 0 },
      [
        { id: FOOD.eggMedium, labelEs: '1 huevo mediano', labelEn: '1 medium egg', grams: 55 },
        { id: FOOD.eggLarge, labelEs: '1 huevo grande', labelEn: '1 large egg', grams: 65 },
      ],
      ['huevos'],
    ),
    food(
      FOOD.milk,
      'c-leche-semidesnatada',
      'Leche semidesnatada',
      'Semi-skimmed milk',
      9,
      { kcal: 46, proteinG: 3.3, carbsG: 4.8, fatG: 1.6, fiberG: null },
      [{ id: FOOD.milkGlass, labelEs: '1 vaso', labelEn: '1 glass', grams: 200 }],
    ),
    food(FOOD.goatMilk, 'c-leche-cabra', 'Leche de cabra', 'Goat milk', 3, {
      kcal: 66,
      proteinG: 3.2,
      carbsG: 4.4,
      fatG: 3.9,
      fiberG: null,
    }),
    food(FOOD.bread, 'c-pan-blanco', 'Pan blanco (barra)', 'White bread (baguette)', 9, {
      kcal: 266,
      proteinG: 8.9,
      carbsG: 53.5,
      fatG: 1.4,
      fiberG: 3.2,
    }),
    {
      ...food(
        FOOD.cola,
        'e-refresco-cola',
        'Refresco de cola',
        'Cola',
        8,
        { kcal: 41.7, proteinG: 0, carbsG: 10.92, fatG: 0, fiberG: 0 },
        [{ id: FOOD.colaCan, labelEs: '1 lata', labelEn: '1 can', grams: 330 }],
      ),
      unit: 'ml',
      density: 1.04,
    },
  ];
}

/** Ids of the dish fixture (spec 025). */
export const DISH = {
  toast: 'd2000000-0000-4000-8000-000000000001',
  toastBalanced: 'd2000000-0000-4000-8000-0000000000a1',
  toastBalancedServing: 'd2000000-0000-4000-8000-0000000000a2',
  toastProtein: 'd2000000-0000-4000-8000-0000000000b1',
  toastProteinServing: 'd2000000-0000-4000-8000-0000000000b2',
} as const;

/**
 * One dish of the catalog fixture's egg and bread: "Tostada con huevo", `balanced` and `high_protein`,
 * each a `dish` food of one serving with its values computed from its ingredients. Add `foods` to the
 * catalog and `dishes` to the store.
 */
export function dishFixture(): { foods: CatalogFood[]; dishes: StoredDish[] } {
  const catalog = new Map(catalogFixture().map((f) => [f.id, f]));
  const ingredient = (id: string, foodId: string, grams: number): RecipeIngredient => {
    const food = catalog.get(foodId)!;
    const per = (value: number | null) => (value === null ? null : (value * grams) / 100);
    return {
      id,
      foodId,
      servingId: null,
      servings: null,
      servingLabel: null,
      quantity: grams,
      unit: 'g',
      label: food.nameEs,
      nutrients: {
        kcal: per(food.per100g.kcal)!,
        proteinG: per(food.per100g.proteinG)!,
        carbsG: per(food.per100g.carbsG)!,
        fatG: per(food.per100g.fatG)!,
        fiberG: per(food.per100g.fiberG),
      },
    };
  };
  const variant = (
    id: string,
    servingId: string,
    variantName: 'balanced' | 'high_protein',
    ingredients: RecipeIngredient[],
  ) => {
    const grams = ingredients.reduce((n, i) => n + i.quantity, 0);
    const sum = (pick: (i: RecipeIngredient) => number | null) =>
      (ingredients.reduce((n, i) => n + (pick(i) ?? 0), 0) * 100) / grams;
    const suffix = variantName === 'high_protein' ? ' · alto en proteína' : '';
    const suffixEn = variantName === 'high_protein' ? ' · high protein' : '';
    const food: CatalogFood = {
      ...catalog.get(FOOD.bread)!,
      id,
      key: `dish-tostada-huevo-${variantName}`,
      source: 'pt-dishes',
      nameEs: `Tostada con huevo${suffix}`,
      nameEn: `Egg on toast${suffixEn}`,
      synonymsEs: [],
      popularity: 5,
      per100g: {
        kcal: sum((i) => i.nutrients.kcal),
        proteinG: sum((i) => i.nutrients.proteinG),
        carbsG: sum((i) => i.nutrients.carbsG),
        fatG: sum((i) => i.nutrients.fatG),
        fiberG: sum((i) => i.nutrients.fiberG),
      },
      servings: [{ id: servingId, labelEs: '1 ración', labelEn: '1 serving', grams }],
      origin: 'dish',
      allergens: ['en:gluten', 'en:eggs'],
      recipe: { servings: 1, total: null, ingredients: ingredients.length },
    };
    return { food, stored: { variant: variantName, foodId: id, ingredients } };
  };
  const protein = variant(DISH.toastProtein, DISH.toastProteinServing, 'high_protein', [
    ingredient('d2000000-0000-4000-8000-0000000000b3', FOOD.bread, 60),
    ingredient('d2000000-0000-4000-8000-0000000000b4', FOOD.egg, 110),
  ]);
  const balanced = variant(DISH.toastBalanced, DISH.toastBalancedServing, 'balanced', [
    ingredient('d2000000-0000-4000-8000-0000000000a3', FOOD.bread, 60),
    ingredient('d2000000-0000-4000-8000-0000000000a4', FOOD.egg, 55),
  ]);
  return {
    foods: [balanced.food, protein.food],
    dishes: [
      {
        id: DISH.toast,
        key: 'tostada-huevo',
        nameEs: 'Tostada con huevo',
        nameEn: 'Egg on toast',
        stepsEs: ['Tuesta el pan.', 'Cuaja el huevo a la plancha y sírvelo encima.'],
        stepsEn: ['Toast the bread.', 'Fry the egg on a griddle and serve it on top.'],
        mealTypes: ['breakfast', 'afternoon_snack'],
        diets: ['omnivore', 'pescatarian', 'vegetarian'],
        allergens: ['en:gluten', 'en:eggs'],
        prepMinutes: 10,
        pregnancyAvoid: false,
        // Stored out of order: the API sorts the variants.
        variants: [protein.stored, balanced.stored],
      },
    ],
  };
}

/** Ids of the exercise catalog fixture (spec 009). */
export const EXERCISE = {
  bench: 'e1000000-0000-4000-8000-000000000001',
  pullUp: 'e1000000-0000-4000-8000-000000000002',
  plank: 'e1000000-0000-4000-8000-000000000003',
  rowing: 'e1000000-0000-4000-8000-000000000004',
} as const;

/** One exercise of each tracking type. */
export function exerciseCatalogFixture(): Exercise[] {
  const exercise = (
    id: string,
    key: string,
    nameEs: string,
    nameEn: string,
    tracking: Exercise['tracking'],
    category: Exercise['category'],
    primaryMuscles: Exercise['primaryMuscles'],
    equipment: Exercise['equipment'],
    popularity: number,
  ): Exercise => ({
    id,
    key,
    origin: 'catalog',
    nameEs,
    nameEn,
    synonymsEs: [],
    synonymsEn: [],
    tracking,
    category,
    primaryMuscles,
    secondaryMuscles: [],
    equipment,
    loadAreas: [],
    popularity,
    source: 'free-exercise-db',
  });
  return [
    exercise(
      EXERCISE.bench,
      'press-banca',
      'Press de banca',
      'Bench press',
      'weight_reps',
      'strength',
      ['chest'],
      ['barbell'],
      10,
    ),
    exercise(
      EXERCISE.pullUp,
      'dominadas',
      'Dominadas',
      'Pull-up',
      'reps',
      'strength',
      ['back'],
      ['bodyweight'],
      9,
    ),
    exercise(
      EXERCISE.plank,
      'plancha',
      'Plancha',
      'Plank',
      'duration',
      'strength',
      ['core'],
      ['bodyweight'],
      8,
    ),
    exercise(
      EXERCISE.rowing,
      'remo-ergometro',
      'Remo ergómetro',
      'Rowing machine',
      'distance_duration',
      'cardio',
      ['back'],
      ['machine'],
      6,
    ),
  ];
}
