import type {
  AiCallStatus,
  AiFeature,
  AiUsage,
  AskAssistant,
  ChooseMealPlan,
  ChooseWorkoutProgram,
  ExplainTrainingAdaptation,
  FindMemories,
  ReadLabel,
  ReadMeal,
  ReadMealCorrection,
  ReadVoiceCommand,
  ReadWorkout,
  StreamAssistant,
  StreamCoach,
  WordFeedback,
  WordInsights,
} from '@pt/ai';
import type {
  ConsentKind,
  DailyCheckin,
  DietaryPrefs,
  ExportResponse,
  Goal,
  JobActivity,
  Profile,
  SafetyEvent,
  SafetyFlag,
  StoredTargets,
  Targets,
  TrainingFocus,
  WeightEntry,
  WaterDay,
  WaterEntry,
  WaterFoodDrink,
  MealItem,
  MealPhoto,
  MealPhotoSettings,
  Nutrients,
  CustomFoodUpsertRequest,
  FoodOrigin,
  QuantityUnit,
  RecipeIngredient,
  ReportRequest,
  CustomExerciseUpsertRequest,
  Exercise,
  Workout,
  PlannedActivity,
  PlanDelete,
  PlannedMealItem,
  PlannedWorkout,
  PlanResponse,
  Program,
  TrainingProfileUpdate,
  Week,
  WeeklyReview,
  DeloadWeek,
  ProgramSession,
  TrainingAdaptation,
  InsightTexts,
  WeeklyInsights,
  ChallengeKind,
  ChallengeOffer,
  ChallengesSeenRequest,
  UserAchievement,
  WorkPattern,
  LinkedProfessional,
  Profession,
  ProfessionalProfile,
  ProfessionalRequest,
  ProLinkEndedBy,
  ProLinkEvent,
  ProLinkStatus,
  ProposalContent,
  ProposalStatus,
  ProposedTargets,
  ProScope,
  PushDevicePut,
  ProStatus,
  RoutineBase,
  CommunityStatus,
  DeclaredDiet,
  DietOrigin,
  DishDiet,
  DishVariant,
  EuAllergen,
  MealType,
  StrengthCohort,
  StrengthComparison,
  StrengthGroup,
  StrengthReference,
  HealthImportRequest,
  HealthMetricsResponse,
  RecordSource,
  MemoryCategory,
  MemorySource,
  MemoryStatus,
  AiJob,
  AiJobFailure,
  AiJobKind,
  AiJobStep,
  PremiumAccess,
  PlanContainer,
} from '@pt/contracts';
import type {
  AnswerRefusal,
  CohortCandidate,
  ExerciseSetRow,
  AdaptationDraft,
  InsightsDraft,
  PlannedMealTime,
  StoredAchievement,
  StoredChallengeWeekRow,
  HealthImportPlan,
  HealthImportState,
  LoggableExercise,
  PlanChanges,
  RatioSession,
  ReviewDraft,
  WeightPoint,
  WrongCodes,
} from '@pt/core';
import type { AppleAuth } from './apple/client';
import type { Monitor } from './monitor';
import type { LookupProduct } from './off/client';
import type { PushSender } from './push/client';

/** The signed-in user, taken from a verified Supabase access token. */
export interface AuthUser {
  userId: string;
  email: string | null;
}

/** Returns the user for a valid access token, or null (expired, bad signature, wrong audience…). */
export type VerifyToken = (token: string) => Promise<AuthUser | null>;

export interface MeRecord {
  consentVersion: string | null;
  profile: Profile | null;
  dietaryPrefs: DietaryPrefs | null;
  targets: StoredTargets | null;
  /** The raises and lifts of `ed_soft_stop`, oldest first (spec 017 AC2). */
  safetyEvents: SafetyEvent[];
}

export interface ProfileWrite {
  profile: Omit<
    Profile,
    | 'onboardingCompletedAt'
    | 'jobActivity'
    | 'trainingFocus'
    | 'week'
    | 'trainingExperience'
    | 'equipmentAccess'
    | 'injuryAreas'
    | 'energyCalibrationKcal'
  > & {
    jobActivity: JobActivity;
    trainingFocus: TrainingFocus;
  };
  dietaryPrefs: DietaryPrefs;
  /** Null when safety rules do not allow numeric targets: the current row is closed, nothing is inserted. */
  targets: Targets | null;
  /**
   * The user's day. When the profile is new or its weight changed, the weight is also stored as the
   * entry of this day (spec 003 AC13).
   */
  today: string;
}

export interface SafetyContext {
  /** Empty when there is no profile yet. */
  flags: SafetyFlag[];
  /** Null when there is no profile yet. */
  weightKg: number | null;
  weights: WeightEntry[];
  /** The weekly reviews' calibration (spec 014): a profile save keeps it. 0 without a profile. */
  energyCalibrationKcal: number;
}

/** A weight write: the entry to store for that day, or null to delete it. */
export interface WeightWrite {
  localDate: string;
  /** First day of `WeightState.recent`. */
  recentFrom: string;
  /** `source`: `health_import` for a held imported weight the user added (spec 027 AC11). */
  entry: { weightKg: number; source: RecordSource; recordedAt: string } | null;
}

/**
 * How a write that may change the most recent weight lets the profile follow it (spec 003 AC10, spec
 * 027 AC12): the first day of `WeightState.recent`, and what the profile becomes.
 */
export interface LatestWeightFollow {
  recentFrom: string;
  decide: (state: WeightState) => WeightDecision | null;
}

/** What a health import reads (spec 027): the state of `planHealthImport`, and the profile's flags. */
export interface HealthImportRead extends Omit<
  HealthImportState,
  'weightsIgnored' | 'holdAllWeights'
> {
  safetyFlags: SafetyFlag[];
  /** Heart data is not taken under 18 (spec 040 AC20). */
  birthDate: string;
}

export interface HealthImportWriteResult {
  /** The plan as written. A row another write took first meanwhile is left as that write made it. */
  plan: HealthImportPlan;
}

/** What "Borrar los datos importados" removed (spec 027 AC6). */
export interface ImportedDeleteResult {
  sleepDays: number;
  weights: number;
  workouts: number;
}

/** What `writeWeight` shows its `decide` callback, read inside the transaction after the write. */
export interface WeightState {
  profile: Profile;
  targets: StoredTargets | null;
  /** The user's most recent entry by day, after the write. */
  latest: WeightEntry | null;
  /** The entries from `WeightWrite.recentFrom` on, after the write, oldest first. */
  recent: WeightEntry[];
}

/** The profile after the most recent weight changed (spec 003 AC10). */
export interface WeightDecision {
  weightKg: number;
  goal: Profile['goal'];
  safetyFlags: SafetyFlag[];
  /** Set when the targets differ: the current row is closed and this one is inserted (null = none). */
  newTargets?: Targets | null;
}

export interface WeightWriteResult {
  /** The entry stored for that day after the write. */
  entry: WeightEntry | null;
  /** The targets before the write. */
  previousTargets: StoredTargets | null;
}

/** A photo of a meal as stored (spec 043); the API adds its link. */
export type StoredMealPhoto = Omit<MealPhoto, 'url' | 'urlExpiresAt'>;

/** A photo to store, with the size of its file. */
export type MealPhotoWrite = StoredMealPhoto & { bytes: number };

/** What the database gives of the export; the route adds the links of the photos. */
export type ExportRecord = Omit<
  ExportResponse,
  'exportedAt' | 'userId' | 'email' | 'mealPhotos'
> & { mealPhotos: StoredMealPhoto[] };

/**
 * One `ai_usage` row: the call's own status, or, for an assistant answer that `@pt/core` refused,
 * `ungrounded:<reason>` (spec 015 AC7: the reason is stored, never the text), or, for a streamed answer
 * that stopped after some sentences, `incomplete:<reason>` (spec 019 AC5).
 */
export type AiUsageRecord = Omit<AiUsage, 'status'> & {
  status:
    | AiCallStatus
    | `ungrounded:${AnswerRefusal}`
    | `incomplete:${AnswerRefusal}`
    | `screened:${number}`;
};

/** A memory as stored (spec 032): a dismissed one keeps its hash and no text. */
export interface StoredMemory {
  id: string;
  category: MemoryCategory;
  text: string | null;
  source: MemorySource;
  /** Only for a pattern of the logs. */
  patternKey: string | null;
  textHash: string;
  status: MemoryStatus;
  edited: boolean;
  createdAt: string;
  decidedAt: string | null;
}

/** A phone that gets the pushed notices (spec 034). Its token is a credential. */
export interface PushDevice extends PushDevicePut {
  id: string;
  /** Expo's ticket of the last push, until its receipt is read. */
  lastTicketId: string | null;
}

/** The plan containers a bulk write of the planner stores and removes (spec 028 AC14, AC16). */
export interface PlanContainerWrites {
  upserts: readonly PlanContainer[];
  deletes: readonly PlanDelete[];
}

/**
 * A bulk write of the planner: the live rows written, `id_taken` (an id of another user), or the index
 * of a row that points at a container that is not one of the user's live ones of its kind (AC17).
 */
export type PlanWriteResult<R> = R[] | 'id_taken' | { unknownContainer: number };

/** A job as a feature's route starts it (spec 028 AC1): validated input and the snapshot it used. */
export interface NewAiJob {
  id: string;
  kind: AiJobKind;
  clientRequestId: string;
  input: unknown;
  snapshot: unknown;
  startedAt: Date;
}

/** How a running job ends (spec 028 AC3, AC5, AC6). */
export type AiJobOutcome =
  | { status: 'succeeded'; result: unknown }
  | { status: 'failed'; failure: AiJobFailure }
  | { status: 'cancelled' };

/** The statuses of a call that gave no answer (`AiUnavailableError`). */
export const FAILED_AI_STATUSES: readonly AiCallStatus[] = [
  'error',
  'refusal',
  'max_tokens',
  'invalid_output',
];

export interface CountAiUsageOptions {
  /**
   * Only the calls that gave the user an answer: the failed ones (`error`, `refusal`, `max_tokens`,
   * `invalid_output`) are left out (spec 015 AC15, AC16). By default every call counts.
   */
  answeredOnly?: boolean;
}

/** What `updateSafety` shows its `decide` callback, read inside the transaction. */
export interface SafetyState {
  profile: Profile;
  /** The current targets, or null. */
  targets: Targets | null;
  /** The raises and lifts of `ed_soft_stop`, oldest first (spec 017): the windows read them. */
  events: SafetyEvent[];
}

/** What `updateSafety` writes: the profile's goals, flags and targets, and the event that caused it. */
export interface SafetyChange {
  /**
   * The profile's new goals and flags; null when only the event is recorded (a new signal while the
   * flag is already set still restarts the windows, spec 017 AC1).
   */
  profile: {
    /** The goal applied after the safety rules. */
    goal: Goal;
    /** Absent: the requested goal stays (a raise); a lift turns a requested loss into maintenance. */
    requestedGoal?: Goal;
    safetyFlags: SafetyFlag[];
    /** Absent: the calibration stays; a lift resets a negative one to 0 (spec 017, domain review). */
    energyCalibrationKcal?: number;
  } | null;
  /** Absent: the targets row stays. Otherwise it is closed and these are inserted (null = none). */
  targets?: Targets | null;
  /** Recorded in the same transaction (spec 017 AC1, AC6). */
  event: Pick<SafetyEvent, 'action' | 'source'>;
}

/**
 * A food in both languages, as stored: of the curated catalog (spec 005), a product read from Open Food
 * Facts, or a food its owner created (spec 006).
 */
export interface CatalogFood {
  id: string;
  key: string;
  source: string;
  nameEs: string;
  nameEn: string;
  synonymsEs: string[];
  popularity: number;
  per100g: Nutrients;
  /** Most common first. */
  servings: { id: string; labelEs: string; labelEn: string; grams: number }[];
  origin: FoodOrigin;
  unit: QuantityUnit;
  brand: string | null;
  barcode: string | null;
  /** Set for a custom food: only this user may read it. */
  ownerId: string | null;
  allergens: string[];
  traces: string[];
  /** When Open Food Facts was read (products only). */
  fetchedAt: string | null;
  /** Grams per millilitre of a catalog drink (spec 020 AC1); null elsewhere. */
  density: number | null;
  /** A recipe's servings, its final quantity as typed and its number of ingredients (spec 020). */
  recipe: { servings: number; total: number | null; ingredients: number } | null;
  /** An alcoholic drink (spec 023); read from the database, absent in test fixtures. */
  containsAlcohol?: boolean;
  /** Curated origin of a dish ingredient (spec 025), for the community's diets (spec 026). */
  dietOrigin?: DietOrigin | null;
  /** `allergens` holds the curated EU-14 tags, traces included (spec 025 AC1). */
  allergensCurated?: boolean;
}

/** A recipe as written by `PUT /me/recipes/:id` (spec 020 AC13): values computed by `@pt/core`. */
export interface RecipeWrite {
  name: string;
  unit: QuantityUnit;
  per100g: Nutrients;
  /** "1 ración" and, when it applies, "Receta entera", with the ids the device chose. */
  servings: { id: string; labelEs: string; labelEn: string; grams: number }[];
  recipeServings: number;
  /** The final quantity as typed; null means the sum of the ingredients. */
  recipeTotal: number | null;
  /** In order, with their snapshots. */
  ingredients: RecipeIngredient[];
  /** The community recipe it copies (spec 026 D6), set when it is created. */
  basedOnRecipeId?: string;
}

/** A stored recipe: the food and its ingredients in order. */
export interface StoredRecipe {
  food: CatalogFood;
  ingredients: RecipeIngredient[];
  /** The last save of the recipe (spec 026 D7). */
  updatedAt: Date;
}

/** A recipe's publication in the community (spec 026), as stored. */
export interface StoredPublication {
  foodId: string;
  description: string | null;
  steps: string | null;
  mealTypes: MealType[];
  declaredDiet: DeclaredDiet | null;
  prepMinutes: number | null;
  status: CommunityStatus;
  removedReason: string | null;
  removedAt: Date | null;
  /** Withdrawn by its author (D14): hidden, its state kept. */
  withdrawnAt: Date | null;
  publishedAt: Date;
  updatedAt: Date;
}

/** What `savePublication` writes: every field but the ids (the service decides each one). */
export type PublicationWrite = Omit<StoredPublication, 'foodId' | 'updatedAt'>;

/** Ratings as a sum and a count (D4: counted when read). */
export interface RatingTotals {
  sum: number;
  count: number;
}

/**
 * A published recipe as the community reads it (spec 026): its publication, its author's alias (never
 * the author's id beyond the store), the recipe and its counts.
 */
export interface CommunityRecord {
  publication: StoredPublication;
  authorId: string;
  alias: string | null;
  recipe: StoredRecipe;
  rating: RatingTotals;
  saveCount: number;
}

/** A rating's subject: a community recipe or a dish of the app. */
export type RatingTarget = { foodId: string } | { dishId: string };

/**
 * A dish of the catalog in both languages, as stored (spec 025): each variant is a `dish` food of the
 * catalog, made of catalog foods.
 */
export interface StoredDish {
  id: string;
  key: string;
  nameEs: string;
  nameEn: string;
  stepsEs: string[];
  stepsEn: string[];
  mealTypes: MealType[];
  diets: DishDiet[];
  allergens: EuAllergen[];
  prepMinutes: number;
  pregnancyAvoid: boolean;
  /** Any order; the API sorts them. Ingredients in the order of the recipe. */
  variants: { variant: DishVariant; foodId: string; ingredients: RecipeIngredient[] }[];
}

/** A product read from Open Food Facts, to store under its barcode (spec 006 AC3, AC4). */
export interface ProductWrite {
  barcode: string;
  name: string;
  brand: string | null;
  unit: QuantityUnit;
  per100g: Nutrients;
  servings: { labelEs: string; labelEn: string; grams: number }[];
  allergens: string[];
  traces: string[];
  /** An alcoholic drink: it does not count as water (spec 023 D4). */
  containsAlcohol: boolean;
}

export type BarcodeMissReason = 'not_found' | 'incomplete';

export interface KnowledgeSourceRecord {
  id: string;
  name: string;
  url: string;
  license: string;
  version: string;
  attributionEs: string;
  attributionEn: string;
}

/** Persistence port. Real implementation: `store/drizzle-store.ts`; tests use an in-memory fake. */
export interface Store {
  getMe(userId: string): Promise<MeRecord>;
  /** Whether the latest active (not revoked) consent of this kind is for this version of the text. */
  hasConsent(userId: string, kind: ConsentKind, version: string): Promise<boolean>;
  grantConsent(userId: string, kind: ConsentKind, version: string, at: Date): Promise<void>;
  /**
   * What the safety rules need besides the form: the stored flags (`ed_soft_stop` is sticky), the stored
   * weight and the weight entries from `weightsFrom` on (the low-BMI recovery rule, spec 003 AC12).
   */
  getSafetyContext(userId: string, weightsFrom: string): Promise<SafetyContext>;
  /**
   * In one transaction: upserts profile, job and prefs, replaces the training list, closes the current
   * targets row and inserts the new one (spec 001 AC16, spec 002 AC5).
   */
  saveProfile(userId: string, data: ProfileWrite, at: Date): Promise<void>;
  /** Entries dated from `from` to `to` (inclusive), oldest first. */
  listWeights(userId: string, from: string, to: string): Promise<WeightEntry[]>;
  /**
   * In one transaction (spec 003 AC8–AC10, AC20): stores the entry unless the stored one was recorded
   * later, or deletes it; then asks `decide` what the profile becomes and applies it. Returns null when
   * the user has no profile (nothing is written).
   */
  writeWeight(
    userId: string,
    write: WeightWrite,
    decide: (state: WeightState) => WeightDecision | null,
    at: Date,
  ): Promise<WeightWriteResult | null>;
  /**
   * In one transaction (spec 027 AC17): locks the profile; reads the check-ins of the request's sleep
   * days, the weight log from 7 days before its first weight day, its workouts (a day around each)
   * and every row with one of its store ids; asks `plan` what to write and writes it (new workouts
   * get a random id), with the nights, heart values and workout metrics of spec 040; when a weight was written, the profile follows the most recent one as in
   * `writeWeight`. Returns null when the user has no profile (nothing is written).
   */
  importHealth(
    userId: string,
    request: HealthImportRequest,
    plan: (read: HealthImportRead) => HealthImportPlan,
    follow: LatestWeightFollow,
    at: Date,
  ): Promise<HealthImportWriteResult | null>;
  /**
   * The nights and heart values of the days from `from` to `to`, and the metrics of their live
   * workouts, as stored: the caller hides what the profile's flags do not allow (spec 040).
   */
  listHealthMetrics(userId: string, from: string, to: string): Promise<HealthMetricsResponse>;
  /**
   * "Borrar los datos importados" in one transaction (spec 027 AC6, D7): deletes the imported weights
   * (the profile follows the log as after a weight delete), clears imported sleep (`clearImportedSleep`
   * of @pt/core: a check-in left with nothing is deleted for good) and deletes for good the imported
   * workouts the user never edited, tombstones included, and every night, heart value and workout
   * metric, also of workouts the user edited or logged (spec 040 AC19). Null when the user has no profile.
   */
  deleteImportedHealth(
    userId: string,
    follow: LatestWeightFollow,
    at: Date,
  ): Promise<ImportedDeleteResult | null>;
  /**
   * In one transaction (spec 015 AC11, spec 017 AC1, AC6): locks the profile, asks `decide` what its
   * goal, flags and targets become, applies it and records its safety event. Returns true when something
   * was written; false when the user has no profile or `decide` returned null.
   */
  updateSafety(
    userId: string,
    decide: (state: SafetyState) => SafetyChange | null,
    at: Date,
  ): Promise<boolean>;
  /** `jobId`: the AI job the call belongs to (spec 028 AC6), so a job's cost is the sum of its rows. */
  recordAiUsage(userId: string, usage: AiUsageRecord, at: Date, jobId?: string): Promise<void>;
  /** The cost in USD of every model call of every user from `since` on (spec 018 AC14). */
  sumAiCost(since: Date): Promise<number>;
  exportUser(userId: string): Promise<ExportRecord>;

  // Food catalog and food log (spec 005)
  /**
   * The whole catalog with its servings (about 800 foods and the dishes' variants, spec 025): the API
   * searches it in memory.
   */
  listCatalog(): Promise<CatalogFood[]>;
  listKnowledgeSources(): Promise<KnowledgeSourceRecord[]>;
  /** Live items dated from `from` to `to` (inclusive), by day and then by `recordedAt`. */
  listMealItems(userId: string, from: string, to: string): Promise<MealItem[]>;
  /** Live items of one day (the 150-items guard). */
  countMealItems(userId: string, localDate: string): Promise<number>;
  /**
   * Stores the item unless the stored row of that id (live or deleted) was recorded later (AC20). Returns
   * the live item stored after the write, or null when that id is deleted or belongs to another user.
   * When it was the last food of another meal, that meal's photos go with it (spec 043 AC9).
   */
  upsertMealItem(userId: string, item: MealItem): Promise<MealItem | null>;
  /** Marks the item deleted (a tombstone) unless it was recorded after `recordedAt` (AC20). */
  deleteMealItem(userId: string, id: string, recordedAt: string): Promise<void>;

  // Photos of the meals (spec 043). The files are in `PhotoFiles`; these are their rows.
  getMealPhotoSettings(userId: string): Promise<MealPhotoSettings>;
  /** False without a profile. */
  setKeepMealPhotos(userId: string, enabled: boolean, at: Date): Promise<boolean>;
  /** The photos dated from `from` to `to` (inclusive), oldest first. */
  listMealPhotos(userId: string, from: string, to: string): Promise<StoredMealPhoto[]>;
  /**
   * What `addMealPhoto` would find, without writing: null when there is room. It spares the upload of a
   * file that would be refused.
   */
  checkMealPhoto(
    userId: string,
    photo: Pick<StoredMealPhoto, 'id' | 'localDate' | 'mealType'>,
    since: Date,
  ): Promise<StoredMealPhoto | 'meal_full' | 'daily_limit' | 'taken' | null>;
  /**
   * Stores a photo within the limits of its meal and of the photos created from `since` on (AC4, AC17).
   * The same id of the same user returns the stored one; `taken`: it is another user's.
   */
  addMealPhoto(
    userId: string,
    photo: MealPhotoWrite,
    since: Date,
  ): Promise<StoredMealPhoto | 'meal_full' | 'daily_limit' | 'taken'>;
  /** True when it existed. */
  deleteMealPhoto(userId: string, id: string): Promise<boolean>;
  deleteMealPhotos(userId: string): Promise<void>;
  /** Every file in the user's folder, with or without its row. */
  listMealPhotoFiles(userId: string): Promise<string[]>;
  /**
   * Deletes the rows of the photos created before `before` whose meal has had no food since then (AC8),
   * and returns their files.
   */
  deleteEmptyMealPhotos(before: Date): Promise<string[]>;
  /** Files created before `before` that no row names, oldest first. */
  listOrphanMealPhotoFiles(before: Date, limit: number): Promise<string[]>;

  /** The latest live item of each catalog food logged from `since` on, newest first (AC7). */
  listRecentFoodItems(userId: string, since: string, limit: number): Promise<MealItem[]>;
  /** Starred food ids, most recently starred first (AC14). */
  listFavouriteFoodIds(userId: string): Promise<string[]>;
  setFavouriteFood(userId: string, foodId: string, favourite: boolean, at: Date): Promise<void>;

  // Scanned products and custom foods (spec 006)
  /** The foods with these ids that the user may read: the catalog, products and their own foods. */
  getFoods(userId: string, ids: readonly string[]): Promise<CatalogFood[]>;
  /** The user's own food with that barcode and the cached product, each or null (AC3). */
  findFoodsByBarcode(
    userId: string,
    barcode: string,
  ): Promise<{ own: CatalogFood | null; product: CatalogFood | null }>;
  /** Stores or refreshes the product of a barcode, keeps the ids of its servings, forgets its miss. */
  saveProduct(product: ProductWrite, at: Date): Promise<CatalogFood>;
  /** Why the barcode gave no product, when that was recorded after `since` (AC6). */
  getBarcodeMiss(barcode: string, since: Date): Promise<BarcodeMissReason | null>;
  recordBarcodeMiss(barcode: string, reason: BarcodeMissReason, at: Date): Promise<void>;
  /** The user's own foods, most recently changed first (AC12). */
  listCustomFoods(userId: string): Promise<CatalogFood[]>;
  /**
   * Stores a food of the user's own under a client id (idempotent). `not_owner`: the id is another
   * user's food, or not a custom food, or a recipe (AC13). `barcode_taken`: another of their foods
   * has that barcode.
   */
  upsertCustomFood(
    userId: string,
    id: string,
    food: CustomFoodUpsertRequest,
    at: Date,
  ): Promise<CatalogFood | 'not_owner' | 'barcode_taken'>;
  /** Deletes the user's own food (a recipe with its ingredients); logged items keep their snapshot (AC12). */
  deleteCustomFood(userId: string, id: string): Promise<void>;

  // Recipes (spec 020)
  /** The user's recipe with its ingredients, or null when the id is not one of their recipes. */
  getRecipe(userId: string, id: string): Promise<StoredRecipe | null>;
  /**
   * Stores a recipe under a client id (idempotent), replacing its servings and ingredients. `not_owner`:
   * the id is a food that is not one of the user's recipes (AC14).
   */
  upsertRecipe(
    userId: string,
    id: string,
    recipe: RecipeWrite,
    at: Date,
  ): Promise<CatalogFood | 'not_owner'>;
  /** The products the user has logged, for their own search (AC11). */
  listLoggedProducts(userId: string, limit: number): Promise<CatalogFood[]>;

  // Dishes (spec 025)
  /**
   * The dish catalog with the foods of its variants and their ingredients, and a version that changes
   * with every import (AC1). The variants' foods are catalog foods (`listCatalog`).
   */
  listDishes(): Promise<{ dishes: StoredDish[]; version: string }>;

  // Community recipes (spec 026)
  /** The user's alias and when it last changed. */
  getAlias(userId: string): Promise<{ alias: string | null; changedAt: Date | null }>;
  /** Sets the alias and its normalised key; false when another user holds the key (AC2). */
  setAlias(userId: string, alias: string, key: string, at: Date): Promise<boolean>;
  /** The user's own publication of a recipe of theirs, withdrawn or not; null if never published. */
  getPublication(userId: string, foodId: string): Promise<StoredPublication | null>;
  /** Writes the publication of one of the user's recipes; null when it is not theirs. */
  savePublication(
    userId: string,
    foodId: string,
    write: PublicationWrite,
    at: Date,
  ): Promise<StoredPublication | null>;
  /** Marks the user's publication withdrawn (AC3); false when there is none to withdraw. */
  withdrawPublication(userId: string, foodId: string, at: Date): Promise<boolean>;
  /** Publications the user made (published again included) from `since` on: the daily limit. */
  countPublicationsSince(userId: string, since: Date): Promise<number>;
  /**
   * Community recipes with their recipe, alias and counts: every visible one (published, not
   * withdrawn), or these ids whatever their state (a user's saved list, one recipe's screen).
   */
  listCommunityRecipes(
    query: { visible: true } | { foodIds: readonly string[] },
  ): Promise<CommunityRecord[]>;
  /** The ratings of every dish, by dish id (D4). */
  listDishRatings(): Promise<Map<string, RatingTotals>>;
  /** How many users saved each of these foods (favourites, D4). */
  countSaves(foodIds: readonly string[]): Promise<Map<string, number>>;
  /** The ratings of one recipe or dish. */
  getRatingTotals(target: RatingTarget): Promise<RatingTotals>;
  /** The user's own stars: recipe ratings by food id, dish ratings by dish id. */
  listUserRatings(
    userId: string,
  ): Promise<{ foodId: string | null; dishId: string | null; stars: number }[]>;
  /** Sets the user's stars (replacing earlier ones) or removes them (`null`) (AC9). */
  setRating(userId: string, target: RatingTarget, stars: number | null, at: Date): Promise<void>;
  /** Ratings the user gave or changed from `since` on: the daily limit. */
  countRatingsSince(userId: string, since: Date): Promise<number>;
  /** The recipes the user reported (AC11): hidden for them. */
  listReportedFoodIds(userId: string): Promise<string[]>;
  /** Reports the user made from `since` on: the daily limit. */
  countReportsSince(userId: string, since: Date): Promise<number>;
  /**
   * Adds a report and, in the same transaction, sets the recipe's state from its open reports with
   * `decide` (AC12); `duplicate` when the user already reported it.
   */
  addReport(
    userId: string,
    foodId: string,
    report: ReportRequest,
    at: Date,
    decide: (current: CommunityStatus, openReports: number) => CommunityStatus,
  ): Promise<'added' | 'duplicate'>;
  /** The alias of the author of the recipe this one copies, while both exist (D6). */
  getBasedOnAlias(userId: string, recipeId: string): Promise<string | null>;
  /** Calls of a feature by the user from `since` on, whatever their outcome (AC18). */
  countAiUsage(
    userId: string,
    feature: AiFeature,
    since: Date,
    options?: CountAiUsageOptions,
  ): Promise<number>;

  // Exercise catalog and workout log (spec 009)
  /** The curated catalog (about 200 rows) and its version, which changes with every import (AC1). */
  listExerciseCatalog(): Promise<{ exercises: Exercise[]; version: string }>;
  /** The user's live custom exercises, most recently changed first. */
  listCustomExercises(userId: string): Promise<Exercise[]>;
  /**
   * The exercises with these ids the user may log: the catalog and their own, deleted ones included (a
   * session edited after its custom exercise was deleted keeps it).
   */
  getLoggableExercises(userId: string, ids: readonly string[]): Promise<LoggableExercise[]>;
  /**
   * Stores a custom exercise under a client id unless the stored row (live or deleted) was recorded
   * later. Returns the live exercise after the write, null when a later delete won, or `id_taken` when
   * the id is a catalog exercise or another user's.
   */
  upsertCustomExercise(
    userId: string,
    id: string,
    exercise: CustomExerciseUpsertRequest,
  ): Promise<Exercise | null | 'id_taken'>;
  /** Marks the user's custom exercise deleted unless it was recorded after `recordedAt`. */
  deleteCustomExercise(userId: string, id: string, recordedAt: string): Promise<void>;
  /** Live workouts dated from `from` to `to` (inclusive), newest first. */
  listWorkouts(userId: string, from: string, to: string): Promise<Workout[]>;
  /** Ids of the user's own live workouts of one day (the 10-workouts guard; imported copies do not
   * count, so they never block the user's own logging, spec 027 D21). */
  listWorkoutIdsOfDay(userId: string, localDate: string): Promise<string[]>;
  /**
   * Replaces the workout and its sets unless the stored row of that id (live or deleted) was recorded
   * later (AC23). Returns the live workout after the write, or null when that id is deleted or belongs to
   * another user.
   */
  upsertWorkout(userId: string, workout: Workout): Promise<Workout | null>;
  /** Marks the workout deleted (a tombstone) unless it was recorded after `recordedAt` (AC23). */
  deleteWorkout(userId: string, id: string, recordedAt: string): Promise<void>;
  /** Every set of the user's live workouts that points to an exercise, or only of one (AC14, AC15). */
  listExerciseSetRows(userId: string, exerciseId?: string): Promise<ExerciseSetRow[]>;

  // Typical week and routine (spec 010)
  /**
   * In one transaction (AC4): the work pattern, work blocks and day start, the activities with their
   * days, and, when the training load changed, the profile evaluated again. Returns false when the
   * user has no profile, or one from before spec 002 without a job (nothing is written).
   */
  saveWeek(userId: string, write: WeekWrite, at: Date): Promise<boolean>;
  /** The routine wizard's answers (AC14). Returns false when the user has no profile. */
  saveTrainingProfile(userId: string, update: TrainingProfileUpdate, at: Date): Promise<boolean>;
  /** The user's active routine with its sessions in rotation order, or null. */
  getProgram(userId: string): Promise<Program | null>;
  /**
   * Replaces the routine unless the stored row of that id (live or deleted) was recorded later (AC22):
   * sessions are kept by id and the missing ones deleted (their workouts lose the link), exercises are
   * replaced. Returns the live routine of that id after the write, or null when a later delete won.
   * `id_taken`: the routine or one of its session ids belongs to another user or another routine.
   * `program_exists`: another routine of the user is active (AC20: the client deletes it first).
   */
  upsertProgram(userId: string, program: Program): Promise<Program | null | ProgramWriteConflict>;
  /** Marks the routine deleted (a tombstone) unless it was recorded after `recordedAt` (AC20, AC22). */
  deleteProgram(userId: string, id: string, recordedAt: string): Promise<void>;

  // Daily check-in (spec 011)
  /** Live check-ins dated from `from` to `to` (inclusive), oldest first. */
  listCheckins(userId: string, from: string, to: string): Promise<DailyCheckin[]>;
  /**
   * Stores the check-in of its day unless the stored row (live or deleted) was recorded later (AC15).
   * Returns the live check-in of that day after the write, or null when a later delete won.
   */
  upsertCheckin(userId: string, checkin: DailyCheckin): Promise<DailyCheckin | null>;
  /**
   * Marks the day's check-in deleted unless it was recorded after `recordedAt` (AC15). With no row yet,
   * stores a tombstone, so an older write arriving later cannot create it. Returns the live check-in
   * after the write (a newer one that won), or null.
   */
  deleteCheckin(
    userId: string,
    localDate: string,
    recordedAt: string,
  ): Promise<DailyCheckin | null>;

  // Water (spec 023)
  /** The live entries dated from `from` to `to` (inclusive), by `drankAt`. */
  listWaterEntries(userId: string, from: string, to: string): Promise<WaterEntry[]>;
  /**
   * Stores the entry unless the stored row (live or deleted) was recorded later (AC8); another user's
   * id is never touched. Purges the user's tombstones older than 30 days (D8). Returns the live entry
   * after the write, or null.
   */
  upsertWaterEntry(userId: string, entry: WaterEntry, at: Date): Promise<WaterEntry | null>;
  /**
   * Marks the entry deleted (a tombstone) unless it was recorded after `recordedAt` (AC8). Returns the
   * live entry after the write (a newer one that won), or null.
   */
  deleteWaterEntry(userId: string, id: string, recordedAt: string): Promise<WaterEntry | null>;
  /**
   * The drinks in ml of the range's food log that count as water (AC6): not alcoholic, and not a
   * recipe with an alcoholic ingredient (D7). By day and `recordedAt`.
   */
  listWaterFoodDrinks(
    userId: string,
    from: string,
    to: string,
  ): Promise<(WaterFoodDrink & { localDate: string })[]>;
  /** The days of the range with a stored chip, on or off (D10). */
  listWaterDays(userId: string, from: string, to: string): Promise<WaterDay[]>;
  /** Stores the chip unless the stored day was recorded later (D10). Returns the stored value. */
  setWaterHotDay(userId: string, day: WaterDay): Promise<boolean>;
  /** The user's own target in ml (AC3), or null. */
  getWaterTarget(userId: string): Promise<number | null>;
  /** Sets or removes the own target; false without a profile. */
  setWaterTarget(userId: string, ml: number | null, at: Date): Promise<boolean>;
  /** Who owns a routine session (AC18): the user (live or deleted routine), someone else, or nobody. */
  programSessionOwner(userId: string, sessionId: string): Promise<Ownership>;

  // Strength standing (spec 024)
  /** "Comparaciones con otros usuarios" and the group of sex `other` (AC13, D5); null without a profile. */
  getStrengthComparison(userId: string): Promise<StrengthComparison | null>;
  /** Stores the setting; false without a profile. */
  setStrengthComparison(userId: string, comparison: StrengthComparison, at: Date): Promise<boolean>;
  /**
   * The user's weight lifts (AC6): every `weight_reps` set of a live workout dated from `from` to `to`
   * that points to an exercise, by exercise, with its names and whether it is the user's own.
   */
  listStrengthLifts(userId: string, from: string, to: string): Promise<StoredStrengthLift[]>;
  /** The reference rows of a group for these exercises, every age band (AC7). */
  listStrengthReferences(
    group: StrengthGroup,
    exerciseIds: readonly string[],
  ): Promise<StrengthReference[]>;
  /** The stored cohorts of a group for these exercises (AC14). */
  listStrengthCohorts(
    group: StrengthGroup,
    exerciseIds: readonly string[],
  ): Promise<StrengthCohort[]>;
  /**
   * The cohort job's input (AC8): every user compared in `group` (their sex, or the group chosen with
   * sex `other`) with a `weight_reps` set of these exercises from `from` to `to`, with what
   * `cohortEligible` reads and their weight log around the window. Server side only: never returned.
   */
  listCohortUsers(
    group: StrengthGroup,
    exerciseIds: readonly string[],
    from: string,
    to: string,
  ): Promise<CohortUserRecord[]>;
  /**
   * Stores a recomputed cohort (D9): with `publish`, its n, table and `includesSynthetic`; without,
   * only `computedAt` moves (a missing row is inserted either way).
   */
  saveStrengthCohort(cohort: StrengthCohort, publish: boolean): Promise<void>;

  // Weekly planner (spec 013)
  /**
   * Live planned items and sessions dated from `from` to `to` (inclusive): items by day and then by
   * `recordedAt`, sessions by day and start time. A repeat link to a deleted workout reads as null; a
   * routine link is returned as stored (a session of a deleted routine is stale for `@pt/core`).
   */
  listPlan(userId: string, from: string, to: string): Promise<PlanResponse>;
  /**
   * In one transaction (AC23): marks each delete's row deleted unless it was recorded after the delete,
   * and stores each row unless the stored row of that id (live or deleted) was recorded later. Returns
   * the live rows of the stored ids after the write (the newer ones where another write won).
   * `id_taken`: an id of `rows` or of a container belongs to another user, and nothing is written.
   * Spec 028: the containers are written first; the store sets each row's container and origin
   * (AC17), and writes nothing when a row points at a container that is not the user's.
   */
  writePlannedMealItems(
    userId: string,
    rows: readonly PlannedMealItem[],
    deletes: readonly PlanDelete[],
    containers?: PlanContainerWrites,
  ): Promise<PlanWriteResult<PlannedMealItem>>;
  /** The same for planned sessions (AC23). */
  writePlannedWorkouts(
    userId: string,
    rows: readonly PlannedWorkout[],
    deletes: readonly PlanDelete[],
    containers?: PlanContainerWrites,
  ): Promise<PlanWriteResult<PlannedWorkout>>;
  /** Who owns a planned item or session, deleted or not (a log's link, AC23). */
  plannedItemOwner(userId: string, id: string): Promise<Ownership>;
  plannedWorkoutOwner(userId: string, id: string): Promise<Ownership>;
  /** Who owns a workout, deleted or not (the "Repetir" link of a planned session). */
  workoutOwner(userId: string, id: string): Promise<Ownership>;

  // Weekly review, streak and calibration (spec 014)
  /** The kcal targets history, oldest first (`validFrom` as an ISO time). */
  listTargetsHistory(userId: string): Promise<{ kcal: number; validFrom: string }[]>;
  /**
   * The local dates from `from` to `to` with a live meal item, a live workout or a weight entry,
   * imported ones left out until the user edits them (spec 027 D18).
   */
  listLoggedDays(userId: string, from: string, to: string): Promise<string[]>;
  /** When the calibration last changed, or null (AC5b). */
  getCalibrationChange(userId: string): Promise<Date | null>;
  /** The user's reviews, newest week first. */
  listWeeklyReviews(userId: string, limit: number): Promise<WeeklyReview[]>;
  /** Stores the review of its week unless one is stored already; returns the stored one. */
  insertWeeklyReview(userId: string, draft: ReviewDraft, at: Date): Promise<WeeklyReview>;
  /**
   * In one transaction (AC6): decides the review of `weekStart` once, and only when it is the latest;
   * an acceptance also writes the calibration. Nothing is written unless the result is `ok`.
   */
  decideWeeklyReview(
    userId: string,
    weekStart: string,
    decision: 'accepted' | 'rejected',
    at: Date,
    calibration: CalibrationWrite | null,
  ): Promise<ReviewDecisionResult>;
  // The weekly training proposal (spec 031)
  /** The user's proposals, newest week first. */
  listTrainingAdaptations(userId: string, limit: number): Promise<StoredTrainingAdaptation[]>;
  /** Stores the proposal of its week unless one is stored already; returns the stored one. */
  insertTrainingAdaptation(
    userId: string,
    draft: AdaptationDraft,
    at: Date,
  ): Promise<StoredTrainingAdaptation>;
  /** The week's explanation job, once (AC7). */
  setAdaptationJob(userId: string, weekStart: string, jobId: string): Promise<void>;
  /** The AI's texts and picks, only while the proposal is open. */
  setAdaptationTexts(
    userId: string,
    weekStart: string,
    write: Pick<TrainingAdaptation, 'texts' | 'changes'>,
  ): Promise<void>;
  /**
   * In one transaction (AC10, AC14): decides the proposal once, only when it is the latest and the
   * routine is still the one read (`stale` otherwise). Nothing is written unless the result is `ok`.
   */
  decideTrainingAdaptation(
    userId: string,
    weekStart: string,
    at: Date,
    decision: AdaptationDecisionWrite,
  ): Promise<ReviewDecisionResult>;
  /** "Deshacer" (AC13), in one transaction: the proposal open again, and the routine as it was. */
  reopenTrainingAdaptation(
    userId: string,
    weekStart: string,
    program: AdaptationProgramWrite | null,
  ): Promise<'ok' | 'not_found' | 'stale'>;

  // The weekly insights (spec 035)
  /** The user's insights, newest week first. */
  listWeeklyInsights(userId: string, limit: number): Promise<StoredWeeklyInsights[]>;
  /** Stores the insights of their week unless some are stored already; returns the stored ones. */
  insertWeeklyInsights(
    userId: string,
    draft: InsightsDraft,
    at: Date,
  ): Promise<StoredWeeklyInsights>;
  /** Counts one more AI call of the week; false when none is left (AC8). */
  takeInsightCall(userId: string, weekStart: string): Promise<boolean>;
  setInsightTexts(userId: string, weekStart: string, texts: InsightTexts): Promise<void>;

  // Weekly challenges and achievements (spec 036)
  /** "Retos y logros" (AC17); null without a profile. */
  getChallengesEnabled(userId: string): Promise<boolean | null>;
  /** False without a profile. */
  setChallengesEnabled(userId: string, enabled: boolean, at: Date): Promise<boolean>;
  /** Every stored week, newest first. */
  listChallengeWeeks(userId: string): Promise<StoredChallenges[]>;
  /** Stores the week's offers unless some are stored already; returns the stored ones (AC2). */
  insertChallengeWeek(
    userId: string,
    week: { weekStart: string; offers: ChallengeOffer[]; rulesVersion: string },
    at: Date,
  ): Promise<StoredChallenges>;
  /** Sets or drops the choice; false when the week is completed or does not exist. */
  chooseChallenge(userId: string, weekStart: string, kind: ChallengeKind | null): Promise<boolean>;
  /** Final (AC7): false when it was completed already or the choice is another one now. */
  completeChallenge(
    userId: string,
    write: { weekStart: string; kind: ChallengeKind; completedOn: string; points: number },
  ): Promise<boolean>;
  listAchievements(userId: string): Promise<StoredAchievement[]>;
  /** Stores the ones not stored yet; none is ever removed or changed (AC9). */
  addAchievements(userId: string, achievements: UserAchievement[], at: Date): Promise<void>;
  /**
   * The live planned meals dated from `from` to `to` with when each was first planned: the earlier of the
   * server's insert and the device's write, so an edit or a late sync does not move it.
   */
  listPlannedMealTimes(userId: string, from: string, to: string): Promise<PlannedMealTime[]>;
  /** The whole history the achievements read, besides the sets, the plan and the logged days. */
  getAchievementHistory(userId: string): Promise<AchievementHistory>;
  markChallengesSeen(userId: string, seen: ChallengesSeenRequest, at: Date): Promise<void>;

  /** "Volver al cálculo inicial" (AC12). Returns false when the user has no profile. */
  setCalibration(userId: string, write: CalibrationWrite, at: Date): Promise<boolean>;
  /** "Borrar mis check-ins" (AC12): every live check-in becomes a tombstone. */
  deleteAllCheckins(userId: string, at: Date): Promise<void>;

  // Closed beta (spec 018)
  /** Whether this email (lower case) is on the invite list (AC7). */
  isInvited(email: string): Promise<boolean>;
  /** Whether the account ever used the app: a profile or a consent row (AC7). */
  hasAccountData(userId: string): Promise<boolean>;
  /** Removes the invite of a deleted account (AC9). */
  deleteInvite(email: string): Promise<void>;
  /** Whether this email (lower case) is on the invite list with the lab mark (spec 028 AC8). */
  isLabAccount(email: string): Promise<boolean>;

  // AI jobs (spec 028, ADR 009)
  /** The user's job, or null (another user's job too, AC3). */
  getAiJob(userId: string, id: string): Promise<AiJob | null>;
  /** The job a start with this request id stored, or null (a retry, AC2). */
  findAiJobByRequest(userId: string, clientRequestId: string): Promise<AiJob | null>;
  /** The user's running job of a kind, or null (AC2). */
  findRunningAiJob(userId: string, kind: AiJobKind): Promise<AiJob | null>;
  /**
   * Stores a running job at step `reading` (AC1). `conflict`: the request id or a running job of the
   * kind is already stored (two starts at once); nothing is written and the caller reads again.
   */
  insertAiJob(userId: string, job: NewAiJob): Promise<'inserted' | 'conflict'>;
  /** The user's jobs of a kind created from `since` on that use the cap: all but `budget` failures. */
  countAiJobs(userId: string, kind: AiJobKind, since: Date): Promise<number>;
  /** The step of a running job; nothing once it finished. */
  setAiJobStep(userId: string, id: string, step: AiJobStep): Promise<void>;
  /**
   * Ends a job that is still running (AC3, AC5, AC6); false when it had already finished, so the result
   * of a cancelled job is discarded.
   */
  finishAiJob(userId: string, id: string, outcome: AiJobOutcome, at: Date): Promise<boolean>;
  /** Marks a job seen (AC4); false when the user has no such job. */
  markAiJobSeen(userId: string, id: string, at: Date): Promise<boolean>;
  /** The jobs not seen yet that finished from `since` on, and the running ones (AC4). */
  listUnseenAiJobs(userId: string, since: Date): Promise<AiJob[]>;
  /** Deletes every job of every user created before `before` (AC7); returns how many. */
  deleteAiJobsBefore(before: Date): Promise<number>;

  // The AI's memory (spec 032)
  /** Every memory in any state, the latest decided or proposed first. */
  listMemories(userId: string): Promise<StoredMemory[]>;
  /** "Usar lo que recuerdo" (AC12); null without a profile. */
  getMemoryEnabled(userId: string): Promise<boolean | null>;
  /** False without a profile. */
  setMemoryEnabled(userId: string, enabled: boolean, at: Date): Promise<boolean>;
  /** Stores the proposals whose hash the user does not have yet, in any state (AC6). */
  addMemoryProposals(
    userId: string,
    proposals: readonly (Pick<StoredMemory, 'category' | 'source' | 'textHash'> & {
      text: string;
    })[],
    at: Date,
  ): Promise<StoredMemory[]>;
  /** Confirms or dismisses a proposal (AC8); `limit` with 30 active (AC11). Repeating it is fine. */
  decideMemory(
    userId: string,
    id: string,
    decision: { status: 'active'; text?: string } | { status: 'dismissed' },
    at: Date,
  ): Promise<StoredMemory | 'not_found' | 'limit'>;
  /** Stores a decided pattern of the logs; `not_found` when it was already decided. */
  decideMemoryPattern(
    userId: string,
    pattern: { category: MemoryCategory; patternKey: string; textHash: string } & (
      { status: 'active'; text: string } | { status: 'dismissed'; text: null }
    ),
    at: Date,
  ): Promise<StoredMemory | 'not_found' | 'limit'>;
  /** Changes an active memory (AC9); null when the user has none with that id. */
  updateMemoryText(userId: string, id: string, text: string): Promise<StoredMemory | null>;
  /** Deletes a memory (AC9); one from the logs stays as dismissed, without its text. */
  deleteMemory(userId: string, id: string, at: Date): Promise<void>;
  /** "Borrar todo lo que recuerdo": the dismissed hashes too (AC9). */
  deleteMemories(userId: string): Promise<void>;
  /** Deletes the proposals of every user made before `before`; returns how many. */
  deleteMemoryProposalsBefore(before: Date): Promise<number>;

  // Push devices (spec 034)
  /**
   * Creates or refreshes a device by its token, which moves from another account (AC9); the user's oldest
   * one goes past the limit. False without a profile.
   */
  savePushDevice(userId: string, device: PushDevicePut, at: Date): Promise<boolean>;
  deletePushDevice(userId: string, token: string): Promise<void>;
  listPushDevices(userId: string): Promise<PushDevice[]>;
  /** The devices of every user with a receipt to read (the cron). */
  listTicketedPushDevices(): Promise<PushDevice[]>;
  /**
   * The client's devices with `proposal` on, marked as pushed at `at`; none when any of the client's got a
   * proposal push after `since` (AC10).
   */
  claimProposalPush(userId: string, at: Date, since: Date): Promise<PushDevice[]>;
  setPushTickets(tickets: readonly { id: string; ticketId: string | null }[]): Promise<void>;
  /** Returns how many. */
  deletePushDevices(ids: readonly string[]): Promise<number>;
  /** Deletes the devices of every user not refreshed since `before`; returns how many. */
  deletePushDevicesBefore(before: Date): Promise<number>;

  /** Stores (or replaces) the account's Apple refresh token (AC11). Never returned to the app. */
  saveAppleToken(userId: string, refreshToken: string, at: Date): Promise<void>;
  /** The account's Apple refresh token, read only to revoke it (AC11). */
  getAppleToken(userId: string): Promise<string | null>;

  // Professional accounts (spec 022 part a)
  /** The user's professional side with its wrong-codes window, or null. */
  getProfessional(userId: string): Promise<ProfessionalRecord | null>;
  /**
   * Stores the request `pending` (AC1): a new row, or in place of a rejected one. `exists`: a request
   * is pending, approved or suspended, and nothing is written. `no_profile`: the user has no profile.
   */
  requestProfessional(
    userId: string,
    request: ProfessionalRequest,
    at: Date,
  ): Promise<'ok' | 'exists' | 'no_profile'>;
  /**
   * The client's one live code (AC3): replaces the previous one. `collision`: another client's code has
   * the same hash (the caller draws again). `no_profile`: the user has no profile.
   */
  saveLinkCode(
    clientId: string,
    codeHash: string,
    expiresAt: Date,
    at: Date,
  ): Promise<'ok' | 'collision' | 'no_profile'>;
  /** When the client's code expires, or null without one (expired or not). */
  getLinkCodeExpiry(clientId: string): Promise<Date | null>;
  /**
   * In one transaction (AC4, AC7, D2): the professional's wrong codes first (429 after 10 in an
   * hour); an unknown, expired or own code counts as wrong; then the professional's open links (15 at
   * most, the live code kept); then the code is used once and the link stored `pending`. An open link
   * of the same pair is returned as it is.
   */
  redeemLinkCode(
    proId: string,
    codeHash: string,
    clientLabel: string,
    at: Date,
  ): Promise<RedeemResult>;
  /** The client's links that are not ended, with who asked and the history, oldest first (AC5). */
  listClientLinks(clientId: string): Promise<ClientLinkRecord[]>;
  /**
   * In one transaction (AC5–AC7): locks the client's link, asks `decide` the scopes and applies them:
   * a pending link becomes active with the consent version and the time (`accepted`), an active one
   * changes its scopes (`scope_changed`). The other active links are read inside the transaction; a
   * race on a scope also answers `scope_taken`.
   */
  setLinkScopes(
    clientId: string,
    linkId: string,
    decide: (state: LinkScopeState) => LinkScopeDecision,
    at: Date,
  ): Promise<StoredProLink | LinkScopeRefusal>;
  /**
   * Ends a link by one of its sides (AC5, AC6): a pending one is deleted (refused or withdrawn), an
   * active one is `ended` with who ended it. False when that side has no open link of that id.
   */
  endLink(side: 'client' | 'pro', userId: string, linkId: string, at: Date): Promise<boolean>;
  /** The professional's links that are not ended, with the client's last log day in scope (AC8). */
  listProLinks(proId: string): Promise<ProLinkRecord[]>;
  /** The active link between this professional and this client, or null (AC21). */
  getActiveProLink(proId: string, clientId: string): Promise<StoredProLink | null>;
  /** The professional's private label of an open link; null when it is not theirs or is ended. */
  setLinkLabel(proId: string, linkId: string, clientLabel: string): Promise<StoredProLink | null>;
  /** `last_viewed_at` of a link (AC9). */
  recordLinkView(linkId: string, at: Date): Promise<void>;

  // Proposals (spec 022 part b)
  /**
   * In one transaction (AC11–AC13, AC18): locks the link, which must be active, of this professional
   * and client and hold the scopes; expires its pending proposals past their days or time; refuses a
   * sixth pending one (`proposals_limit`); stores the proposal `pending` and records `proposal_sent`.
   */
  createProposal(
    write: ProposalWrite,
    at: Date,
  ): Promise<StoredProposal | 'not_found' | 'proposals_limit'>;
  /**
   * Marks the client's pending proposals past their days (a plan, D34, from the client's `today`) or
   * time (`expiresAt`) `expired`, each with its event (AC18, D3: expiries are checked when read).
   */
  expireProposals(clientId: string, today: string, at: Date): Promise<void>;
  /** The client's proposals sent from `since` on and every pending one, newest first, with who sent them. */
  listClientProposals(clientId: string, since: Date): Promise<ClientProposalRecord[]>;
  /** The proposals this professional sent this client, the same ones, newest first. */
  listProProposals(proId: string, clientId: string, since: Date): Promise<StoredProposal[]>;
  /** One of the client's proposals with who sent it, or null. */
  getClientProposal(clientId: string, id: string): Promise<ClientProposalRecord | null>;
  /** One of the proposals this professional sent, or null. */
  getProProposal(proId: string, id: string): Promise<StoredProposal | null>;
  /**
   * In one transaction (AC15–AC17): locks the proposal, which must still be pending, applies it (the
   * plan's writes with the proposal id; the routine, unless it changed since its base: `stale`; the
   * targets as the override), marks it `accepted` and records the event.
   */
  acceptProposal(
    clientId: string,
    id: string,
    application: ProposalApplication,
    at: Date,
  ): Promise<StoredProposal | ProposalAcceptRefusal>;
  /** The client's override with who proposed it, removed or not; null when they never had one. */
  getTargetOverride(userId: string): Promise<StoredTargetOverride | null>;
  /** Marks the override suspended, once (D29): a later read never brings it back. */
  suspendTargetOverride(userId: string, at: Date): Promise<void>;
  /** "Volver a mis objetivos calculados" (AC17): false when no override is in place. */
  removeTargetOverride(userId: string, at: Date): Promise<boolean>;
  /**
   * Before a professional's account is deleted (AC20, D30): the proposals they sent that no client
   * accepted are deleted; the accepted ones stay in their clients' data.
   */
  deleteUnacceptedProposals(proId: string): Promise<void>;
  /** A pending proposal decided by its client (`rejected`, AC18) or withdrawn by its professional. */
  closeProposal(
    side: 'client' | 'pro',
    userId: string,
    id: string,
    reason: string | null,
    at: Date,
  ): Promise<StoredProposal | 'not_found' | 'proposal_decided'>;
}

/** A weight lift of the user's (spec 024), with its sessions oldest first. */
export interface StoredStrengthLift {
  exerciseId: string;
  nameEs: string;
  nameEn: string;
  /** An exercise of the user's own (deleted ones included): never compared. */
  custom: boolean;
  sessions: RatioSession[];
}

/** One user of a cohort's group (spec 024 AC8): the user id never leaves the API. */
export interface CohortUserRecord {
  userId: string;
  candidate: Omit<CohortCandidate, 'sessions'>;
  profileWeightKg: number;
  /** The weight log within 30 days of the window. */
  weights: WeightPoint[];
  /** The sessions of each lift in the window, oldest first, by exercise id. */
  lifts: Record<string, RatioSession[]>;
}

/** A proposal as stored (spec 022 part b). */
export interface StoredProposal {
  id: string;
  /** Null once the professional's account is gone (D30). */
  linkId: string | null;
  clientId: string;
  proId: string | null;
  status: ProposalStatus;
  note: string | null;
  content: ProposalContent;
  /** A plan's last day (D34); null for the other kinds. */
  lastDate: string | null;
  sentAt: string;
  expiresAt: string | null;
  decidedAt: string | null;
  reason: string | null;
}

/** A client's override as stored (AC17), with who proposed it. */
export interface StoredTargetOverride extends ProposedTargets {
  proposalId: string | null;
  setAt: string;
  suspendedAt: string | null;
  removedAt: string | null;
  /** Null once the professional's account is gone. */
  proId: string | null;
  professionalName: string | null;
  /** The professional's link with the client is still active. */
  linkActive: boolean;
}

/** A proposal with who sent it, as its client reads it (AC14). */
export interface ClientProposalRecord {
  proposal: StoredProposal;
  /** Null once the professional's account is gone (AC20). */
  professional: { fullName: string; professions: Profession[]; status: ProStatus } | null;
}

/** A new proposal (AC11–AC13). */
export interface ProposalWrite {
  linkId: string;
  proId: string;
  clientId: string;
  /** The scopes the link must hold (AC21). */
  scopes: ProScope[];
  content: ProposalContent;
  note: string | null;
  /** A plan's first and last day; null for the other kinds. */
  firstDate: string | null;
  lastDate: string | null;
  /** A routine or targets proposal's expiry; null for a plan. */
  expiresAt: Date | null;
  /** The client's today: pending plans whose days have passed expire first (D34). */
  today: string;
}

/** What accepting a proposal writes, in the same transaction as the decision (AC15–AC17). */
export type ProposalApplication =
  | { kind: 'plan'; changes: PlanChanges }
  | { kind: 'routine'; program: Program; base: RoutineBase }
  | { kind: 'targets'; targets: ProposedTargets };

export type ProposalAcceptRefusal =
  'not_found' | 'proposal_decided' | 'stale' | ProgramWriteConflict;

/** The professional side of an account as stored (spec 022). */
export interface ProfessionalRecord extends ProfessionalProfile {
  wrongCodes: WrongCodes;
}

/** A link as stored (spec 022). `requestedAt` is when the professional entered the code. */
export interface StoredProLink {
  id: string;
  clientId: string;
  proId: string;
  status: ProLinkStatus;
  /** Nutrition first, then training. Empty while pending. */
  scopes: ProScope[];
  clientLabel: string;
  consentVersion: string | null;
  requestedAt: string;
  acceptedAt: string | null;
  lastViewedAt: string | null;
  endedAt: string | null;
  endedBy: ProLinkEndedBy | null;
}

/** A stored weekly training proposal (spec 031) with its lighter week and what "Deshacer" needs. */
export interface StoredTrainingAdaptation extends TrainingAdaptation {
  deload: DeloadWeek | null;
  before: { sessions: ProgramSession[]; appliedAt: string } | null;
}

/** Stored weekly insights (spec 035) with the AI calls made for them. */
export interface StoredWeeklyInsights extends WeeklyInsights {
  aiCalls: number;
}

/** A stored week of challenges (spec 036): the offers, the choice and its completion. */
export type StoredChallenges = StoredChallengeWeekRow;

export interface AchievementHistory {
  /** The days with a live workout the user logged (imported copies do not count). */
  workoutDays: string[];
  /** The UTC day the first own recipe was created; copies from the community do not count. */
  firstRecipeOn: string | null;
}

/** The routine to write, only while the stored one is still the one read. */
export interface AdaptationProgramWrite {
  next: Program;
  expectedRecordedAt: string;
}

export interface AdaptationDecisionWrite extends Pick<
  StoredTrainingAdaptation,
  'appliedIds' | 'before' | 'deload'
> {
  status: 'accepted' | 'rejected';
  program: AdaptationProgramWrite | null;
}

/** A client's link with who asked (AC5) and its history (AC9). */
export interface ClientLinkRecord {
  link: StoredProLink;
  professional: Omit<LinkedProfessional, 'verified'> & { status: ProStatus };
  history: ProLinkEvent[];
}

/** A professional's link with the client's last day logged within the scopes (AC8). */
export interface ProLinkRecord {
  link: StoredProLink;
  lastLogDate: string | null;
}

export type RedeemResult =
  { kind: 'linked'; link: StoredProLink } | 'not_found' | 'rate_limited' | 'client_limit';

/** What `setLinkScopes` shows its `decide` callback, read inside the transaction. */
export interface LinkScopeState {
  link: StoredProLink;
  professional: { professions: Profession[]; status: ProStatus };
  /** The client's other active links. */
  otherActive: { id: string; scopes: ProScope[] }[];
}

export type LinkScopeRefusal = 'not_found' | 'scope_taken' | 'not_allowed';

/** The scopes to store; for a pending link also the consent it is accepted with. */
export type LinkScopeDecision =
  { scopes: ProScope[]; consentVersion: string | null } | LinkScopeRefusal;

/** A calibration change (spec 014): the value and the profile evaluated again with it. */
export interface CalibrationWrite {
  calibrationKcal: number;
  /** The targets row is closed and `targets` inserted (null = none). */
  evaluation: { goal: Profile['goal']; safetyFlags: SafetyFlag[]; targets: Targets | null };
}

export type ReviewDecisionResult = 'ok' | 'not_found' | 'decided' | 'stale';

/** Whose row an id is: the user's, another user's, or nobody's. */
export type Ownership = 'own' | 'other' | 'missing';

export type ProgramWriteConflict = 'id_taken' | 'program_exists';

/** A `PUT /me/week` write (AC4). */
export interface WeekWrite {
  week: Omit<Week, 'workPattern'> & { workPattern: WorkPattern };
  plannedActivities: PlannedActivity[];
  /**
   * Set when the training load changed: the profile evaluated again with the new activities (the
   * targets row is closed and `targets` inserted, null = none). Absent: goal, flags and targets stay.
   */
  evaluation?: { goal: Profile['goal']; safetyFlags: SafetyFlag[]; targets: Targets | null };
}

/** Supabase Auth admin (service key, server only). Deleting the auth user cascades to every user row. */
export interface AuthAdmin {
  deleteUser(userId: string): Promise<void>;
}

/** The photo files in the private bucket (spec 043). A path is `<user id>/<photo id>.jpg`. */
export interface PhotoFiles {
  put(path: string, bytes: Uint8Array): Promise<void>;
  /** A link per path that works for `seconds`; a missing file has none. */
  sign(paths: string[], seconds: number): Promise<ReadonlyMap<string, string>>;
  /** Succeeds for the files that do not exist. */
  remove(paths: string[]): Promise<void>;
}

export interface Deps {
  verifyToken: VerifyToken;
  store: Store;
  authAdmin: AuthAdmin;
  /** The photos kept with the meals (spec 043). */
  photoFiles: PhotoFiles;
  /** Open Food Facts, one product per call (spec 006 AC3). */
  lookupProduct: LookupProduct;
  /** Claude reading a nutrition label (spec 006 AC15). */
  readLabel: ReadLabel;
  /** Claude turning a sentence or a plate photo into catalog foods (spec 007). */
  readMeal: ReadMeal;
  /** Claude turning "eran dos huevos, sin pan" into changes of a draft (spec 038). */
  readMealCorrection: ReadMealCorrection;
  /** Claude wording the daily feedback (spec 008). */
  wordFeedback: WordFeedback;
  /** Claude turning a sentence into exercises with sets or an activity (spec 012). */
  readWorkout: ReadWorkout;
  /** Claude answering a question about the user's targets, session and review (spec 015). */
  askAssistant: AskAssistant;
  /** Claude reading a voice or typed command with its tools (spec 021). */
  readVoiceCommand: ReadVoiceCommand;
  /** Claude choosing the dish versions of an AI menu (spec 025 part c), run inside an AI job. */
  chooseMealPlan: ChooseMealPlan;
  /** Claude designing an AI workout program (spec 030), run inside an AI job. */
  chooseWorkoutProgram: ChooseWorkoutProgram;
  /** Claude explaining the weekly training proposal (spec 031), run inside an AI job. */
  explainTrainingAdaptation: ExplainTrainingAdaptation;
  /** Claude wording the weekly insights (spec 035). */
  wordInsights: WordInsights;
  /** Claude finding lasting facts in the user's own sentence (spec 032). */
  findMemories: FindMemories;
  /** The same call streamed, read as the model writes it (spec 019). */
  streamAssistant: StreamAssistant;
  /** Claude answering as the premium coach, streamed, with its read-only tools (spec 033). */
  streamCoach: StreamCoach;
  /** Expo's push service (spec 034). Null without `EXPO_ACCESS_TOKEN`: nothing is pushed. */
  push: PushSender | null;
  /** Error reports and warnings (spec 018: Sentry in production). */
  monitor: Monitor;
  /** The closed beta's invite list is on (spec 018 AC7, `BETA_INVITE_ONLY=true`). */
  betaInviteOnly: boolean;
  /** The global AI budget per UTC day in USD (spec 018 AC14). Null: none (dev). */
  aiDailyBudgetUsd: number | null;
  /** Apple's token endpoints (spec 018 AC11). Null without the Sign in with Apple key. */
  apple: AppleAuth | null;
  /**
   * The accounts that see the assistant's thinking switch (spec 019 AC14, `ASSISTANT_LAB_EMAILS`),
   * emails in lower case. Empty: nobody.
   */
  assistantLabEmails: readonly string[];
  /** `STRENGTH_COHORT_SYNTHETIC=include` (spec 024 AC16): the dev seed's users count in the cohorts. */
  strengthCohortSynthetic: boolean;
  /** `PREMIUM_AI_ACCESS` (spec 028 AC8): who gets the premium AI in the beta. */
  premiumAiAccess: PremiumAccess;
  /** `CRON_SECRET` (spec 028 AC7). Null: the cron route answers 401. */
  cronSecret: string | null;
  /**
   * Runs work after the response (spec 028, ADR 009): `waitUntil` on Vercel, so the function lives
   * until the work ends; the local server just lets the promise run. The task never rejects.
   */
  background: (task: Promise<void>) => void;
  now: () => Date;
}
