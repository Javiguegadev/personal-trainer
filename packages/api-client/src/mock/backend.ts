/**
 * In-memory implementation of `ApiClient` for development and E2E tests (no Supabase, no cost).
 * It applies the same rules as apps/api: auth (401), consent (403), Zod validation (400 with `fields`),
 * and @pt/core safety and targets (422 `age_blocked`).
 * Never use it in production builds: the app enables it only with `__DEV__` and an explicit flag.
 */
import {
  AssistantAskRequestSchema,
  type AssistantAskRequest,
  type AssistantAskRequestBody,
  type AssistantAskResponse,
  type AssistantContext,
  type CoachReply,
  type CoachStep,
  type CoachUnavailable,
  type AssistantReading,
  BarcodeParamSchema,
  CHECKIN_LIMITS,
  CONSENT_VERSION,
  CheckinDateParamSchema,
  CheckinDeleteQuerySchema,
  CheckinListQuerySchema,
  CheckinUpsertRequestSchema,
  CUSTOM_FOOD_LIMITS,
  AppleAuthorizationRequestSchema,
  ConsentRequestSchema,
  InviteEmailSchema,
  CustomFoodUpsertRequestSchema,
  EMPTY_WEEK,
  DailyFeedbackRequestSchema,
  DishIdParamSchema,
  DishListQuerySchema,
  FEEDBACK_LIMITS,
  FOOD_LOG_LIMITS,
  FoodIdParamSchema,
  RecipeIdParamSchema,
  RecipeUpsertRequestSchema,
  FoodLocaleQuerySchema,
  FoodLogQuerySchema,
  FoodSearchQuerySchema,
  LABEL_SCAN_LIMITS,
  LabelScanRequestSchema,
  MEAL_DRAFT_LIMITS,
  MealCorrectionRequestSchema,
  MealPhotoDraftRequestSchema,
  MealTextDraftRequestSchema,
  MealItemDeleteQuerySchema,
  MealItemIdParamSchema,
  MealItemUpsertRequestSchema,
  ProfileInputSchema,
  WEIGHT_LIMITS,
  WORKOUT_LIMITS,
  WORKOUT_DRAFT_LIMITS,
  WorkoutTextDraftRequestSchema,
  CustomExerciseDeleteQuerySchema,
  CustomExerciseUpsertRequestSchema,
  ExerciseHistoryQuerySchema,
  ExerciseIdParamSchema,
  WeightDateParamSchema,
  WeightDeleteQuerySchema,
  WeightListQuerySchema,
  WeightUpsertRequestSchema,
  NOTIFICATION_RULES,
  PushDeviceDeleteSchema,
  PushDevicePutSchema,
  HealthImportRequestSchema,
  HealthImportedDeleteQuerySchema,
  HealthMetricsQuerySchema,
  WorkoutDeleteQuerySchema,
  WorkoutIdParamSchema,
  WorkoutLogQuerySchema,
  WorkoutUpsertRequestSchema,
  ProgramDeleteQuerySchema,
  ProgramIdParamSchema,
  ProgramUpsertRequestSchema,
  TrainingProfileUpdateSchema,
  WeekRequestSchema,
  VoiceCommandRequestSchema,
  MealPlanAiRequestSchema,
  PROGRAM_AI_LIMITS,
  WorkoutProgramAiRequestSchema,
  AdaptationDecisionRequestSchema,
  AdaptationExplainRequestSchema,
  AdaptationWeekParamSchema,
  TrainingAdaptationAiResultSchema,
  TrainingAdaptationQuerySchema,
  ADAPTATION_RULES,
  VOICE_COMMAND_LIMITS,
  PLAN_LIMITS,
  PlanMealChangesRequestSchema,
  PlanQuerySchema,
  PlanWorkoutChangesRequestSchema,
  ReviewDecisionRequestSchema,
  ReviewQuerySchema,
  ReviewWeekParamSchema,
  SoftStopLiftRequestSchema,
  type PlanDelete,
  type PlanContainer,
  type PlanContainerKind,
  type PlannedOrigin,
  AiJobParamsSchema,
  type PlannedMealItem,
  type PlannedWorkout,
  type Program,
  type ApiErrorCode,
  type DietaryPrefs,
  type Exercise,
  type HealthMetricsDay,
  type HealthMetricsResponse,
  type Workout,
  type FeedbackNote,
  type ExportResponse,
  type PushDevicePut,
  type Food,
  type LabelReading,
  type Locale,
  type TargetLimits,
  type MealItem,
  type MeResponse,
  type PlanResponse,
  type Portion,
  type Recipe,
  type RecipeIngredient,
  type RecipeUpsertRequest,
  type Profile,
  type RecentFood,
  type DailyCheckin,
  type SafetyEvent,
  type WeeklyReview,
  type WeightEntry,
  type VoiceCommandResponse,
  type VoiceOperation,
  type VoiceWeek,
  type WeightSaveResponse,
  MEMORY_LIMITS,
  MemoryDecisionSchema,
  MemoryListQuerySchema,
  MemoryPatternDecisionSchema,
  MemoryProposeRequestSchema,
  MemorySettingsSchema,
  MemoryUpdateSchema,
  type MemoryListQuery,
  WaterDateParamSchema,
  WaterDayQuerySchema,
  WaterEntryDeleteQuerySchema,
  WaterEntryIdParamSchema,
  WaterEntryUpsertRequestSchema,
  WaterHotDayRequestSchema,
  WaterOwnTargetRequestSchema,
  STRENGTH_LIMITS,
  StrengthComparisonRequestSchema,
  StrengthStandingQuerySchema,
  type StrengthComparison,
  type StrengthStandingResponse,
  type WaterDay,
  type WaterDayResponse,
  type WaterEntry,
  INSIGHT_AI_LIMITS,
  INSIGHT_RULES,
  InsightTextsRequestSchema,
  InsightWeekParamSchema,
  WeeklyInsightsQuerySchema,
  ChallengesQuerySchema,
  ChallengesSeenRequestSchema,
  ChallengesSettingsSchema,
  ChallengeWeekParamSchema,
  ChooseChallengeRequestSchema,
  type ChallengesResponse,
  MealPhotoIdParamSchema,
  MealPhotoSettingsUpdateSchema,
  MealPhotosQuerySchema,
  MealPhotoUploadSchema,
} from '@pt/contracts';
import {
  areasAfterProfileSave,
  USUAL_SLEEP,
  WEIGHT_TREND_RULES,
  addDays,
  resolvePlannedOrigin,
  buildStrengthStanding,
  cohortGroup,
  labelFor,
  standingStatus,
  type RatioSession,
  type StandingLiftInput,
  applyLatestWeight,
  allowedHealthImport,
  checkHealthImport,
  clearImportedSleep,
  healthImportResponse,
  isImportOnlyCheckin,
  planHealthImport,
  visibleHealthMetrics,
  type StoredWorkoutMetrics,
  assistantBreakdown,
  clientToday,
  effectiveTargets,
  targetLimits,
  targetsChangedOn,
  targetsHistoryInUse,
  assistantContext,
  coachExerciseSearch,
  coachFoodSearch,
  coachOffered,
  coachStats,
  assistantReply,
  assistantSafetySignals,
  canUse,
  latestPerDay,
  canLiftSoftStop,
  profileWithEdSoftStop,
  profileWithoutEdSoftStop,
  softStopStatus,
  skipsModel,
  splitSentences,
  todayTraining,
  usualSleep,
  dailyObservations,
  feedbackAvailable,
  feedbackCandidates,
  feedbackCitations,
  feedbackFingerprint,
  isPlausibleClientDate,
  minuteOfDay,
  referenceWeightKg,
  sportCarbsMinimum,
  templateNotes,
  trainingMinutesPerWeek,
  validateFeedback,
  buildFoodSearchIndex,
  checkCustomFood,
  checkFoodLogRange,
  checkFoodLogWrite,
  checkWeightWrite,
  checkCheckinWrite,
  customFoodAsFood,
  buildRecipe,
  checkRecipe,
  recipeAsFood,
  recipeInLocale,
  recipeIsStale,
  daysBetween,
  evaluateProfileInput,
  isInStoreBarcode,
  labelDraft,
  mealCorrection,
  portionPreview,
  mealDraft,
  mealItemFromRequest,
  normalizeBarcode,
  searchFoods,
  searchableBrandedFood,
  targetsOnly,
  writeWins,
  buildExerciseStats,
  checkClientDates,
  checkWorkoutRange,
  searchExercises,
  workoutDraft,
  validateVoiceOperations,
  voiceSafetyKind,
  canPlan,
  frequentFoodNames,
  mealPlanAiSlice,
  memoryCandidates,
  memoryPatterns,
  memoryScreen,
  frequentExerciseKeys,
  adaptationOffered,
  adaptationSlice,
  adaptationTextsFromAi,
  adaptationWeek,
  applyAdaptation,
  trainingAdaptation,
  undoAdaptation,
  withAiResult,
  workoutProgramAiOffered,
  workoutProgramAiSlice,
  workoutProgramFromAi,
  mealPlanAvailability,
  mealPlanFromAi,
  mealPlanInputFrom,
  planCacheRange,
  readMealPlanPreference,
  withPreferenceRules,
  voiceSafetyRaisesSoftStop,
  checkWorkoutWrite,
  customExercise,
  exerciseHistory,
  workoutFromRequest,
  evaluateStoredProfile,
  programFromRequest,
  sameTrainingLoad,
  checkPlanRange,
  checkPlanWrite,
  plannedMealItemFromUpsert,
  plannedWorkoutFromUpsert,
  applyCalibration,
  blocksDecrease,
  loggingStreak,
  reviewWeekToShow,
  weekStartOf,
  weeklyReview,
  type ExerciseSetRow,
  type LoggableExercise,
  checkWaterDay,
  checkWaterDayLimit,
  checkWaterWrite,
  foodLogDrinks,
  waterDay,
  waterTotals,
  waterWeekStart,
  type WaterDayDrink,
  insightTextsFromAi,
  insightWords,
  insightsFrom,
  insightsOffered,
  insightsSlice,
  weeklyInsights,
  challengesFrom,
  challengesStatus,
  daysPlannedAhead,
  noChallenges,
  waterCaution,
  mealPhotosAllowed,
} from '@pt/core';
import type { z } from 'zod';
import { ApiError, isCapRefusal, type ApiClient, type BetaRefusal } from '../client';
import { MOCK_EXERCISE_CATALOG_VERSION, MOCK_EXERCISES } from './exercises';
import { MOCK_DISH_FOODS, MOCK_DISH_SEARCHABLE, mockDishById, mockDishList } from './dishes';
import { MOCK_CATALOG, MOCK_SOURCE, toMockFood } from './foods';
import { mockCorrectionReading, mockPhotoReading, mockTextReading } from './drafts';
import { mockWorkoutReading } from './workout-drafts';
import { mockFeedbackReading } from './feedback';
import {
  MOCK_STREAM_SENTENCE_MS,
  isMockAssistantLab,
  mockAssistantDelayMs,
  mockAssistantReading,
  mockStreamScript,
} from './assistant';
import {
  isMockCoachBudgetSpent,
  mockCoachFoodEntry,
  mockCoachReply,
  mockCoachStepMs,
  type MockCoachPerson,
} from './coach';
import { mockVoiceReading } from './voice';
import { mockStrengthCohorts, mockStrengthReferences } from './strength';
import { mockProduct, mockProductById, mockProductContainsAlcohol } from './products';
import { parseMockToken, type MockUser } from './identity';
import {
  createMockCommunity,
  emptyCommunityRecord,
  type MockCommunityRecord,
  type StoreRecipeOptions,
} from './community';
import { createMockProfessional, type MockProRecord } from './professional';
import { createMockProposals } from './proposals';
import {
  MOCK_PLAN_KEY,
  cancelMockJob,
  exportMockJobs,
  mockEntitlements,
  readMockJob,
  readMockPlan,
  unseenMockJobs,
  type MockAiJob,
  type MockAiJobOutcome,
} from './ai-jobs';
import { MOCK_MEAL_PLAN_KEY, mockMealPlanAnswer, readMockMealPlanSettings } from './meal-plan-ai';
import {
  MOCK_WORKOUT_PROGRAM_KEY,
  mockWorkoutProgramAnswer,
  readMockWorkoutProgramSettings,
} from './workout-program-ai';
import {
  MOCK_ADAPTATION_KEY,
  mockAdaptationAnswer,
  readMockAdaptationSettings,
  type MockTrainingAdaptation,
} from './training-adaptation';
import {
  MOCK_INSIGHTS_KEY,
  mockInsightsAnswer,
  readMockInsightSettings,
  type MockWeeklyInsights,
} from './insights';
import {
  emptyChallengeRecord,
  exportMockChallenges,
  readMockChallenges,
  type MockChallengeRecord,
} from './challenges';
import {
  addMockPhoto,
  emptyMealPhotoRecord,
  followMockMeal,
  mockPhotoView,
  type MockMealPhotoRecord,
} from './meal-photos';
import {
  addMockProposals,
  emptyMemoryRecord,
  exportMockMemories,
  memoryLimitReached,
  mockMemoryNotes,
  mockMemoryReading,
  newMockMemory,
  newestMemories,
  toMockMemory,
  type MockMemoryRecord,
} from './memory';
import { FOOD_LOG_DAYS } from '../foods';
import { ownRecipeOf, recipeIdsOf } from '../meal-plan';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MockApiClientOptions {
  getAccessToken: () => Promise<string | null>;
  onUnauthorized?: () => void;
  /** Called on every 403 `not_invited` or `invite_removed`, as the real client (spec 018). */
  onAccessRefused?: (code: BetaRefusal) => void;
  /** Called on every 403 `not_entitled` and 429 `ai_cap_reached`, as the real client (spec 028). */
  onCapRefusal?: () => void;
  /** Persists the mock database between reloads (e.g. localStorage). In memory when omitted. */
  storage?: KeyValueStorage;
  now?: () => Date;
  /** Artificial delay per call, so loading states are visible. */
  latencyMs?: number;
  /** The time between two streamed sentences of the assistant (spec 019 AC13); 0 in unit tests. */
  sentenceMs?: number;
}

interface UserRecord
  extends
    MockMealPhotoRecord,
    MockProRecord,
    MockCommunityRecord,
    MockMemoryRecord,
    MockChallengeRecord {
  email: string | null;
  consents: ExportResponse['consents'];
  profile: Profile | null;
  dietaryPrefs: DietaryPrefs | null;
  /** Full history; the current row has `validTo: null`. */
  targets: ExportResponse['targets'];
  aiUsage: ExportResponse['aiUsage'];
  /** The weight log, sorted by day. */
  weights: WeightEntry[];
  /** The food log, deletes included as tombstones (`deleted`, spec 005 AC20). */
  mealItems: StoredMealItem[];
  favourites: { foodId: string; createdAt: string }[];
  /**
   * The user's own foods, most recently changed first (spec 006). One name for every locale; a recipe's
   * servings are stored in Spanish and named in the request's locale (spec 020).
   */
  customFoods: Food[];
  /** The ingredients of each recipe, by recipe id, in order (spec 020). */
  recipeIngredients: Record<string, RecipeIngredient[]>;
  /** The training log, deletes included as tombstones (spec 009 AC23). */
  workouts: StoredWorkout[];
  /** The user's own exercises, most recently changed first, deletes kept as tombstones (spec 009). */
  customExercises: StoredCustomExercise[];
  /** Routines, oldest first, deletes kept as tombstones (spec 010 AC22). */
  programs: StoredProgram[];
  /** Daily check-ins, deletes kept as tombstones (spec 011 AC15). */
  checkins: StoredCheckin[];
  /** The nights, heart values and workout metrics of the health import (spec 040). */
  healthDays: HealthMetricsDay[];
  workoutMetrics: StoredWorkoutMetrics[];
  /** The plan, deletes kept as tombstones (spec 013 AC23). */
  plannedMealItems: (PlannedMealItem & { deletedAt: string | null })[];
  plannedWorkouts: (PlannedWorkout & { deletedAt: string | null })[];
  /** The plan containers, removed ones kept as tombstones (spec 028). */
  planContainers: (PlanContainer & { deletedAt: string | null })[];
  /** The AI jobs (spec 028); seeded by tests until a feature starts them (specs 025c, 030). */
  aiJobs: MockAiJob[];
  /** The weekly reviews, oldest week first (spec 014). */
  weeklyReviews: WeeklyReview[];
  /** The weekly training proposals, oldest week first (spec 031). */
  trainingAdaptations: MockTrainingAdaptation[];
  /** The weekly insights, oldest week first (spec 035). */
  weeklyInsights: MockWeeklyInsights[];
  /** When the energy calibration last changed (spec 014 AC5b). */
  calibratedAt: string | null;
  /** Each raise and lift of `ed_soft_stop`, oldest first, never with any text (spec 017 AC1, AC10). */
  safetyEvents: SafetyEvent[];
  /** The water counter, deletes kept as tombstones (spec 023 AC8). */
  waterEntries: StoredWaterEntry[];
  /** The hot-day chip by day, an "off" kept as a row (D10). */
  waterDays: WaterDay[];
  /** The user's own water target (AC3). */
  waterTargetMl: number | null;
  /** "Comparaciones con otros usuarios" and the group of sex `other` (spec 024 AC13, D5). */
  strengthComparison: StrengthComparison;
  /** The phones that get notices (spec 034); the mock pushes nothing. */
  pushDevices: (PushDevicePut & { createdAt: string; updatedAt: string })[];
  // Spec 022: `professional`, `linkCode` and `proLinks` (links where the user is the client).
  // Spec 026: `alias`, `publications`, `ratings`, `reports` and `copiedFrom`.
}

type PlanTable = 'plannedMealItems' | 'plannedWorkouts';

type StoredCheckin = DailyCheckin & { deletedAt: string | null };

type StoredWaterEntry = WaterEntry & { deletedAt: string | null };

type StoredProgram = Program & { deletedAt: string | null };

type StoredMealItem = MealItem & { deleted: boolean };
/** `externalId`: the store's id of an imported workout (spec 027), never listed, only exported. */
type StoredWorkout = Workout & { deleted: boolean; externalId?: string | null };
interface StoredCustomExercise {
  exercise: Exercise;
  recordedAt: string;
  deletedAt: string | null;
}

type MockDb = Record<string, UserRecord>;

/** The catalog drinks the importer marks alcoholic (\`alcohol = yes\` in foods.csv, spec 023). */
const ALCOHOLIC_CATALOG_KEYS: ReadonlySet<string> = new Set([
  'e-cerveza',
  'e-cerveza-especial',
  'e-clara',
  'e-vino-tinto',
  'e-vino-blanco',
  'e-vino-rosado',
  'e-cava',
  'e-vermut',
  'e-sangria',
  'e-sidra',
  'e-ginebra',
  'e-ron',
  'e-whisky',
  'e-vodka',
  'e-brandy',
  'e-licor',
]);

/** Storage key of the mock database. The suffix changes with the shape of the stored rows (v25: spec 035). */
export const MOCK_DB_KEY = 'pt.mock-db.v28';

/**
 * Storage key of the mock's invite list, `{ "invites": ["ana@example.com"] }` (spec 018 AC7). While it
 * holds a list the mock acts as `BETA_INVITE_ONLY=true`; without it, as dev (no list). An E2E sets it.
 */
export const MOCK_BETA_KEY = 'pt.mock-beta.v1';

/** How a call meets the invite list, as the API's `requireAuth` (`apps/api/src/middleware/auth.ts`). */
type InviteMode = 'required' | 'or-removed' | 'off';

const exerciseById = new Map(MOCK_EXERCISES.map((e) => [e.id, e]));

/** Newest first, as the API lists workouts: by day, then by start time. */
const newestWorkoutFirst = (a: Workout, b: Workout) =>
  b.localDate.localeCompare(a.localDate) || Date.parse(b.startedAt) - Date.parse(a.startedAt);

const withoutDeleted = ({ deleted: _, externalId: _id, ...workout }: StoredWorkout): Workout =>
  workout;

/** The typical week a voice command changes; null before "Mi semana" is set (spec 021). */
function voiceWeekOf(profile: Profile): VoiceWeek | null {
  const { workPattern } = profile.week;
  if (workPattern === null) return null;
  return {
    workPattern,
    workBlocks: profile.week.workBlocks,
    dayStartMinute: profile.week.dayStartMinute,
    plannedActivities: profile.plannedActivities.map((a) => ({ ...a, days: a.days ?? [] })),
  };
}

const liveWorkouts = (record: UserRecord): Workout[] =>
  record.workouts.filter((w) => !w.deleted).map(withoutDeleted);

/** Every set of the live workouts, oldest workout first (the rows of the stats, spec 009 AC14). */
function exerciseSetRows(record: UserRecord, exerciseId?: string): ExerciseSetRow[] {
  return liveWorkouts(record)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    .flatMap((w) =>
      w.exercises.flatMap((e) => {
        const id = e.exerciseId;
        if (id === null || (exerciseId && id !== exerciseId)) return [];
        return e.sets.map((set) => ({
          workoutId: w.id,
          localDate: w.localDate,
          startedAt: w.startedAt,
          exerciseId: id,
          tracking: e.tracking,
          set,
        }));
      }),
    );
}

/** What the mock "reads" from every label photo (spec 006 AC15): a pack of biscuits. */
const MOCK_LABEL_READING: LabelReading = {
  status: 'ok',
  basis: 'per_100g',
  servingSize: 30,
  servingUnit: 'g',
  energyKcal: 436,
  energyKj: 1836,
  fatG: 10.5,
  carbsG: 76,
  proteinG: 7.1,
  fiberG: null,
  productName: 'Galletas María',
  brand: null,
};

/** An image this small (a few pixels, in base64 characters) is "not a label" for the mock (AC17). */
const MOCK_UNREADABLE_BELOW = 2000;

/** Weeks of logs the streak reads back, and reviews shown before the latest one (as the API). */
const REVIEW_STREAK_WEEKS = 52;
const REVIEW_HISTORY = 4;

/** Recently logged foods the feedback candidates come from (spec 008 AC12). */
const FEEDBACK_RECENTS_MAX = 60;

const catalogById = new Map(MOCK_CATALOG.map((f) => [f.id, f]));
/** Foods without the dishes: what the AI drafts of a meal search (spec 025 D20). */
const searchIndex = buildFoodSearchIndex(MOCK_CATALOG);
/** Foods and the dishes' variants: the user's search (spec 025 AC2). */
const userSearchIndex = buildFoodSearchIndex([...MOCK_CATALOG, ...MOCK_DISH_SEARCHABLE]);
/** A catalog food or a dish variant: no user writes over its id. */
const isCatalogId = (id: string) => catalogById.has(id) || MOCK_DISH_FOODS.has(id);

/** The portion of a logged item, to preselect it in the portion sheet (same rule as the API). */
function lastPortion(item: MealItem, food: Food): Portion | null {
  if (item.servingId !== null && item.servings !== null) {
    if (food.servings.some((s) => s.id === item.servingId)) {
      return { kind: 'serving', servingId: item.servingId, servings: item.servings };
    }
  }
  // The unit says whether these grams can be reused: a drink logged in g before it moved to ml (spec 020).
  return item.grams !== null ? { kind: 'grams', grams: item.grams, unit: item.unit } : null;
}

const withoutFlag = ({ deleted: _, ...item }: StoredMealItem): MealItem => item;

/** The items that were not deleted, by day and time. */
const live = (record: UserRecord): MealItem[] =>
  record.mealItems
    .filter((i) => !i.deleted)
    .map(withoutFlag)
    .sort(
      (a, b) => a.localDate.localeCompare(b.localDate) || a.recordedAt.localeCompare(b.recordedAt),
    );

const MESSAGES: Record<ApiErrorCode, string> = {
  unauthorized: 'A valid access token is required',
  consent_required: 'Health-data consent is required',
  consent_outdated: 'This consent text is not the current one: update the app',
  validation_error: 'Invalid request',
  age_blocked: 'This app is not available under 16',
  rate_limited: 'Too many requests, try again later',
  ai_unavailable: 'The assistant is unavailable, use the form instead',
  not_found: 'Not found',
  internal_error: 'Something went wrong',
  server_busy: 'The server is busy, try again in a few seconds',
  product_not_found: 'Unknown product',
  product_incomplete: 'The product has no usable nutrition values',
  lookup_unavailable: 'The product database did not answer, try again',
  ai_cap_reached: 'Daily limit of AI reads reached, use the search or the form instead',
  challenge_not_available: 'This challenge can no longer be chosen',
  image_too_large: 'The image is too large',
  food_limit_reached: 'Too many foods of your own',
  feedback_unavailable: 'The daily feedback is not available for this profile',
  exercise_limit_reached: 'Too many exercises of your own',
  id_taken: 'This id is already used',
  program_exists: 'Another routine is active: delete it first',
  review_decided: 'This weekly review was already decided',
  review_stale: 'A newer weekly review replaces this one',
  soft_stop_locked: 'This way out of the numbers-hidden mode is not open',
  not_invited: 'This beta is by invitation only',
  invite_removed: 'The invitation to this beta has ended',
  misconfigured: 'The server is not configured',
  apple_unavailable: 'Apple did not accept the authorization code',
  recipe_in_recipe: 'A recipe cannot be an ingredient of another recipe',
  not_professional: 'Only verified professionals can do this',
  professional_pending: 'The professional request is being checked',
  professional_suspended: 'The professional account is suspended',
  professional_exists: 'A professional request was already sent',
  adult_only: 'Linking a professional needs an adult account',
  client_limit: 'The client limit of the beta is reached',
  scope_taken: 'Another professional holds this scope',
  targets_not_allowed: 'Targets cannot be proposed to this client',
  stale: 'It changed since the proposal',
  proposals_limit: 'This link already has the most pending proposals',
  proposal_decided: 'The proposal is already decided or withdrawn',
  proposal_expired: 'The proposal has expired',
  text_rejected: 'A text or the alias was refused: change what the field says',
  diet_mismatch: 'An ingredient does not fit the declared diet',
  alias_taken: 'Another user has this alias',
  alias_change_too_soon: 'The alias can change once every 30 days',
  alias_required: 'Choose an alias before publishing',
  not_publishable: 'This recipe cannot be published',
  own_recipe: 'You cannot rate or report your own recipe',
  already_reported: 'You already reported this recipe',
  daily_limit: 'The daily limit is reached, try again tomorrow',
  not_entitled: 'This feature is not on your plan',
  job_running: 'A job of this kind is already running',
  job_finished: 'The job already finished',
  menus_unavailable: 'Proposed menus are not available for this profile',
  programs_unavailable: 'AI workout programs are not available for this profile',
  injury_screen_required: 'The injury screen must be answered first',
  memory_limit: 'There are already 30 active memories',
  memory_not_allowed: 'This text cannot be remembered',
  adaptation_decided: 'This training proposal is already decided',
  adaptation_stale: 'The proposal is not the latest, or the routine changed since',
  meal_photos_full: 'The meal has the most photos it can hold',
  photos_unavailable: 'Meal photos are not available for this account',
};

const STATUS: Record<ApiErrorCode, number> = {
  unauthorized: 401,
  consent_required: 403,
  consent_outdated: 409,
  validation_error: 400,
  age_blocked: 422,
  rate_limited: 429,
  ai_unavailable: 503,
  not_found: 404,
  internal_error: 500,
  server_busy: 503,
  product_not_found: 404,
  product_incomplete: 404,
  lookup_unavailable: 503,
  ai_cap_reached: 429,
  challenge_not_available: 409,
  image_too_large: 413,
  food_limit_reached: 400,
  feedback_unavailable: 422,
  exercise_limit_reached: 400,
  id_taken: 409,
  program_exists: 409,
  review_decided: 409,
  review_stale: 409,
  soft_stop_locked: 409,
  not_invited: 403,
  invite_removed: 403,
  misconfigured: 503,
  apple_unavailable: 502,
  recipe_in_recipe: 400,
  not_professional: 403,
  professional_pending: 403,
  professional_suspended: 403,
  professional_exists: 409,
  adult_only: 403,
  client_limit: 409,
  scope_taken: 409,
  targets_not_allowed: 400,
  stale: 409,
  proposals_limit: 409,
  proposal_decided: 409,
  proposal_expired: 409,
  text_rejected: 400,
  diet_mismatch: 400,
  alias_taken: 409,
  alias_change_too_soon: 409,
  alias_required: 409,
  not_publishable: 409,
  own_recipe: 400,
  already_reported: 409,
  daily_limit: 429,
  not_entitled: 403,
  job_running: 409,
  job_finished: 409,
  menus_unavailable: 403,
  programs_unavailable: 403,
  injury_screen_required: 400,
  memory_limit: 409,
  memory_not_allowed: 400,
  adaptation_decided: 409,
  adaptation_stale: 409,
  meal_photos_full: 409,
  photos_unavailable: 403,
};

const fail = (code: ApiErrorCode, fields?: Record<string, string>) =>
  new ApiError(STATUS[code], code, MESSAGES[code], fields);

/** Same shape as the API's `fieldErrors` (apps/api/src/http.ts). */
function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_';
    fields[key] ??= issue.code;
  }
  return fields;
}

function parse<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) throw fail('validation_error', fieldErrors(result.error));
  return result.data;
}

const emptyUser = (email: string | null): UserRecord => ({
  email,
  consents: [],
  profile: null,
  dietaryPrefs: null,
  targets: [],
  aiUsage: [],
  weights: [],
  mealItems: [],
  favourites: [],
  customFoods: [],
  recipeIngredients: {},
  workouts: [],
  customExercises: [],
  programs: [],
  checkins: [],
  healthDays: [],
  workoutMetrics: [],
  plannedMealItems: [],
  plannedWorkouts: [],
  planContainers: [],
  aiJobs: [],
  weeklyReviews: [],
  trainingAdaptations: [],
  weeklyInsights: [],
  calibratedAt: null,
  safetyEvents: [],
  waterEntries: [],
  waterDays: [],
  waterTargetMl: null,
  strengthComparison: { enabled: true, group: null },
  pushDevices: [],
  professional: null,
  linkCode: null,
  proLinks: [],
  proposals: [],
  targetOverride: null,
  ...emptyCommunityRecord(),
  ...emptyMemoryRecord(),
  ...emptyMealPhotoRecord(),
  ...emptyChallengeRecord(),
});

/** Planned items by day and time; planned sessions by day and start time, untimed last (as the API). */
const plannedItemOrder = (a: PlannedMealItem, b: PlannedMealItem) =>
  a.localDate.localeCompare(b.localDate) || a.recordedAt.localeCompare(b.recordedAt);
const plannedSessionOrder = (a: PlannedWorkout, b: PlannedWorkout) =>
  a.localDate.localeCompare(b.localDate) ||
  (a.startMinute ?? 1440) - (b.startMinute ?? 1440) ||
  a.recordedAt.localeCompare(b.recordedAt);

/**
 * The day limits after a bulk write (150 items, 4 sessions): the live rows of the days, minus the rows
 * the request changes, plus its rows. Returns the index of the first row over the limit, or -1.
 */
function overDayLimit(
  existing: readonly { id: string; localDate: string }[],
  rows: readonly { id: string; localDate: string }[],
  deletes: readonly PlanDelete[],
  max: number,
): number {
  const touched = new Set([...rows, ...deletes].map((c) => c.id));
  const perDay = new Map<string, number>();
  for (const row of existing) {
    if (!touched.has(row.id)) perDay.set(row.localDate, (perDay.get(row.localDate) ?? 0) + 1);
  }
  return rows.findIndex((row) => {
    const count = (perDay.get(row.localDate) ?? 0) + 1;
    perDay.set(row.localDate, count);
    return count > max;
  });
}

export function createMockApiClient({
  getAccessToken,
  onUnauthorized,
  onAccessRefused,
  onCapRefusal,
  storage,
  now = () => new Date(),
  latencyMs = 0,
  sentenceMs = MOCK_STREAM_SENTENCE_MS,
}: MockApiClientOptions): ApiClient {
  const db: MockDb = (() => {
    try {
      const raw = storage?.getItem(MOCK_DB_KEY);
      return raw ? (JSON.parse(raw) as MockDb) : {};
    } catch {
      return {};
    }
  })();
  // Only a change is written: a read that finishes late must not undo what a test put in the storage.
  let written = JSON.stringify(db);
  const persist = () => {
    const next = JSON.stringify(db);
    if (next === written) return;
    storage?.setItem(MOCK_DB_KEY, next);
    written = next;
  };
  /** For what a read stores: left for the next one when a test has written since, to keep its rows. */
  const persistRead = () => {
    const stored = storage?.getItem(MOCK_DB_KEY) ?? null;
    if (stored === null || stored === written) persist();
  };
  const wait = () =>
    latencyMs > 0
      ? new Promise<void>((resolve) => setTimeout(resolve, latencyMs))
      : Promise.resolve();

  /** The invite list (lower case), or null when it is off. Read on every call, so an E2E can change it. */
  function readInvites(): string[] | null {
    try {
      const raw = storage?.getItem(MOCK_BETA_KEY);
      if (!raw) return null;
      const { invites } = JSON.parse(raw) as { invites: string[] };
      return invites.map((email) => email.trim().toLowerCase());
    } catch {
      return null;
    }
  }

  function refuse(code: BetaRefusal): never {
    onAccessRefused?.(code);
    throw fail(code);
  }

  /**
   * 401 without a mock token; then, with the invite list on, the API's rule (spec 018 AC7): an account
   * off the list that never used the app is removed (`not_invited`); one holding data is kept
   * (`invite_removed`, which `or-removed` lets through).
   */
  async function authenticate(
    invite: InviteMode = 'required',
  ): Promise<{ user: MockUser; record: UserRecord }> {
    await wait();
    const user = parseMockToken(await getAccessToken());
    if (!user) {
      onUnauthorized?.();
      throw fail('unauthorized');
    }
    const invites = invite === 'off' ? null : readInvites();
    if (invites) {
      const email = InviteEmailSchema.safeParse(user.email);
      if (!email.success || !invites.includes(email.data)) {
        const stored = db[user.userId];
        if (!stored || (stored.profile === null && stored.consents.length === 0)) {
          delete db[user.userId];
          persist();
          refuse('not_invited');
        }
        if (invite !== 'or-removed') refuse('invite_removed');
      }
    }
    const record = (db[user.userId] ??= emptyUser(user.email));
    return { user, record };
  }

  const activeConsent = (record: UserRecord) =>
    record.consents.findLast((c) => c.kind === 'health_data' && c.revokedAt === null);
  // A consent given to an older version of the text does not count (spec 002 AC14).
  const hasConsent = (record: UserRecord) => activeConsent(record)?.version === CONSENT_VERSION;

  /** A food the user may read: of the catalog, a product or one of their own (spec 006 AC13). */
  const findFood = (record: UserRecord, id: string, locale: Locale): Food | null => {
    const catalogFood = catalogById.get(id);
    if (catalogFood) return toMockFood(catalogFood, locale);
    const dishFood = MOCK_DISH_FOODS.get(id);
    if (dishFood) return dishFood[locale];
    const own = record.customFoods.find((f) => f.id === id);
    if (own) return recipeInLocale(own, locale);
    // Another user's recipe in the community (spec 026 AC8).
    return mockProductById(id, locale) ?? community.publishedFood(id, locale);
  };

  /**
   * Whether a food is alcoholic, as the API's `contains_alcohol` (spec 023 D4, D12, D14); a recipe is
   * when one of its ingredients is (D7, one level, as the API).
   */
  const isAlcoholicFood = (record: UserRecord, foodId: string, ingredients = true): boolean => {
    const food = findFood(record, foodId, 'es');
    if (!food) return false;
    if (food.containsAlcohol === true || ALCOHOLIC_CATALOG_KEYS.has(food.key)) return true;
    if (mockProductContainsAlcohol(food.id)) return true;
    return (
      ingredients &&
      food.origin === 'recipe' &&
      (record.recipeIngredients[food.id] ?? []).some(
        (i) => i.foodId !== null && isAlcoholicFood(record, i.foodId, false),
      )
    );
  };

  /** The counted drinks of the food log between two days (spec 023 AC6), as the API lists them. */
  const waterDrinksOf = (record: UserRecord, from: string, to: string): WaterDayDrink[] =>
    live(record)
      .filter((item) => item.localDate >= from && item.localDate <= to)
      .sort(
        (a, b) =>
          a.localDate.localeCompare(b.localDate) || a.recordedAt.localeCompare(b.recordedAt),
      )
      .flatMap((item) =>
        foodLogDrinks(
          [item],
          () => item.foodId !== null && isAlcoholicFood(record, item.foodId),
        ).map((drink) => ({ ...drink, localDate: item.localDate })),
      );

  const liveWaterEntries = (record: UserRecord): WaterEntry[] =>
    record.waterEntries
      .filter((e) => e.deletedAt === null)
      .map(({ deletedAt: _, ...entry }) => entry);

  const liveWaterEntry = (record: UserRecord, id: string): WaterEntry | null =>
    liveWaterEntries(record).find((e) => e.id === id) ?? null;

  /** Under 18 or with `ed_soft_stop`, no photos in the app (spec 043 AC12). */
  const photosAllowed = ({ profile }: UserRecord) =>
    profile !== null &&
    mealPhotosAllowed({
      safetyFlags: profile.safetyFlags,
      birthDate: profile.birthDate,
      today: now().toISOString().slice(0, 10),
    });

  /** `GET /me/water`, built by `waterDay` in `@pt/core` as the API does. */
  const waterDayOf = (
    record: UserRecord,
    profile: Profile,
    date: string,
    today: string,
  ): WaterDayResponse => {
    const from = waterWeekStart(date);
    const inRange = (day: string) => day >= from && day <= date;
    return waterDay({
      date,
      today,
      profile,
      ownTargetMl: record.waterTargetMl,
      entries: liveWaterEntries(record).filter((e) => inRange(e.localDate)),
      drinks: waterDrinksOf(record, from, date),
      days: record.waterDays.filter((d) => inRange(d.localDate)),
      checkins: record.checkins.filter((c) => c.deletedAt === null && inRange(c.localDate)),
      logged: record.workouts.filter((w) => !w.deleted && inRange(w.localDate)),
      planned: record.plannedWorkouts.filter((w) => w.deletedAt === null && inRange(w.localDate)),
    });
  };

  /**
   * `GET /me/strength/standing` (spec 024), as the API's `loadStrengthStanding`: the user's weight
   * lifts of the 365 days ending on `today`, their weight log, the references of the mock catalog's
   * lifts and the mock's cohorts (`mock/strength.ts`). Nothing is read unless the status is `on`.
   */
  const strengthStandingOf = (
    record: UserRecord,
    profile: Profile,
    today: string,
    locale: Locale,
  ): StrengthStandingResponse => {
    const computedAt = now().toISOString();
    const base = {
      today,
      computedAt,
      profile: {
        sex: profile.sex,
        birthDate: profile.birthDate,
        safetyFlags: profile.safetyFlags,
        weightKg: profile.weightKg,
      },
      comparison: record.strengthComparison,
    };
    const status = standingStatus({ ...base.profile, comparison: base.comparison, today });
    const group = cohortGroup(profile.sex, base.comparison.group);
    const empty = { weights: [], lifts: [], references: [], cohorts: [], names: {} };
    if (status !== 'on' || group === null) return buildStrengthStanding({ ...base, ...empty });
    const from = addDays(today, -(STRENGTH_LIMITS.windowDays - 1));
    const workouts = record.workouts
      .filter((w) => !w.deleted && w.localDate >= from && w.localDate <= today)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const sessions = new Map<string, RatioSession[]>();
    for (const workout of workouts) {
      for (const exercise of workout.exercises) {
        if (exercise.exerciseId === null || exercise.tracking !== 'weight_reps') continue;
        const list = sessions.get(exercise.exerciseId) ?? [];
        list.push({ localDate: workout.localDate, sets: exercise.sets });
        sessions.set(exercise.exerciseId, list);
      }
    }
    const own = new Map(ownExercises(record).map((e) => [e.id, e]));
    const lifts = [...sessions].flatMap(([exerciseId, liftSessions]): StandingLiftInput[] => {
      const exercise = exerciseById.get(exerciseId) ?? own.get(exerciseId);
      if (!exercise) return [];
      return [
        {
          exerciseId,
          name: labelFor(exercise, locale),
          custom: !exerciseById.has(exerciseId),
          tracking: 'weight_reps',
          sessions: liftSessions,
        },
      ];
    });
    const compared = lifts.filter((l) => !l.custom).map((l) => l.exerciseId);
    const references = mockStrengthReferences(group, compared);
    const names: Record<string, string> = {};
    for (const reference of references) {
      const anchor = reference.anchorExerciseId && exerciseById.get(reference.anchorExerciseId);
      if (anchor) names[anchor.id] = labelFor(anchor, locale);
    }
    const weightsFrom = addDays(from, -STRENGTH_LIMITS.bodyWeightWindowDays);
    return buildStrengthStanding({
      ...base,
      weights: record.weights
        .filter((w) => w.localDate >= weightsFrom && w.localDate <= today)
        .map((w) => ({ localDate: w.localDate, weightKg: w.weightKg })),
      lifts,
      references,
      cohorts: mockStrengthCohorts(group, compared, computedAt),
      names,
    });
  };

  /** A stored recipe as the API returns it, with whether an ingredient changed (spec 020 AC17). */
  const recipeOf = (
    record: UserRecord,
    food: Food,
    ingredients: RecipeIngredient[],
    locale: Locale,
  ): Recipe => {
    const foods = new Map<string, Food>();
    for (const { foodId } of ingredients) {
      const found = foodId ? findFood(record, foodId, locale) : null;
      if (found) foods.set(found.id, found);
    }
    return {
      food: recipeInLocale(food, locale),
      servings: food.recipe?.servings ?? 1,
      totalQuantity: food.recipe?.totalQuantity ?? null,
      ingredients,
      stale: recipeIsStale(ingredients, foods),
    };
  };

  /** The daily cap of one AI feature (spec 006 AC18, spec 007 AC12), then its metering. */
  function useAi(
    record: UserRecord,
    feature: 'meal_text' | 'meal_photo' | 'meal_correction' | 'workout_text' | 'voice_command',
    perDay: number,
  ) {
    const today = now().toISOString().slice(0, 10);
    const used = record.aiUsage.filter(
      (u) => u.feature === feature && u.createdAt.slice(0, 10) === today,
    ).length;
    if (used >= perDay) throw fail('ai_cap_reached');
    record.aiUsage.push({
      feature,
      model: 'claude-haiku-5-5',
      inputTokens: 3000,
      outputTokens: 400,
      createdAt: now().toISOString(),
    });
    persist();
  }

  /** The user's own foods, searched with the catalog (spec 006 AC11). */
  const customIndex = (record: UserRecord) =>
    buildFoodSearchIndex(record.customFoods.map(searchableBrandedFood));

  /** The latest item of each food logged in the last 60 days, with its portion (spec 005 AC7). */
  function recentsOf(record: UserRecord, locale: Locale, max: number): RecentFood[] {
    const since = addDays(now().toISOString().slice(0, 10), -FOOD_LOG_LIMITS.recentsDays);
    const latest = new Map<string, MealItem>();
    for (const item of live(record)) {
      if (item.foodId === null || item.localDate < since) continue;
      const seen = latest.get(item.foodId);
      if (!seen || seen.recordedAt < item.recordedAt) latest.set(item.foodId, item);
    }
    return [...latest.values()]
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
      .slice(0, max)
      .flatMap((item) => {
        const food = item.foodId ? findFood(record, item.foodId, locale) : null;
        const portion = food ? lastPortion(item, food) : null;
        return food && portion ? [{ food, lastPortion: portion }] : [];
      });
  }

  /** Starred foods, most recently starred first (spec 005 AC14). */
  function favouritesOf(record: UserRecord, locale: Locale): Food[] {
    return [...record.favourites]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .flatMap((f) => {
        const food = findFood(record, f.foodId, locale);
        return food ? [food] : [];
      });
  }

  /** The user's own exercises that were not deleted, most recently changed first. */
  const ownExercises = (record: UserRecord): Exercise[] =>
    record.customExercises.filter((e) => e.deletedAt === null).map((e) => e.exercise);

  /**
   * The exercises a workout may use: the catalog and the user's own, deleted ones included (an old
   * session that used one can still be edited, as in the API).
   */
  // ── The weekly training proposal (spec 031) ─────────────────────────────────────────────────────

  /** As the API: the plan first, then the profile (AC1, AC15). */
  const adaptationProfile = async (record: UserRecord): Promise<Profile> => {
    const plan = readMockPlan(storage?.getItem(MOCK_PLAN_KEY));
    if (mockEntitlements(plan, record, now()).features.training_adaptation.cap === 0) {
      throw fail('not_entitled');
    }
    const { profile } = await client.me();
    if (!profile || !adaptationOffered(profile.safetyFlags)) throw fail('programs_unavailable');
    return profile;
  };

  const adaptationMonday = (week: string): string => {
    const { weekStart } = parse(AdaptationWeekParamSchema, { weekStart: week });
    if (weekStartOf(weekStart) !== weekStart) {
      throw fail('validation_error', { weekStart: 'not_monday' });
    }
    return weekStart;
  };

  const trainingManaged = (record: UserRecord) =>
    record.proLinks.some((l) => l.status === 'active' && l.scopes.includes('training'));

  /** As the API's `getChallenges` (spec 036). */
  const challengesOf = (record: UserRecord, today: string): ChallengesResponse => {
    const { profile } = record;
    const status = challengesStatus(profile, record.challengesEnabled, today);
    if (status !== 'on' || !profile) return noChallenges(status);
    const weekStart = weekStartOf(today);
    const from = challengesFrom(weekStart);
    const entries = liveWaterEntries(record);
    const plannedMeals = record.plannedMealItems
      .filter((i) => i.deletedAt === null)
      .map(({ localDate, recordedAt }) => ({ localDate, plannedAt: recordedAt }));
    const response = readMockChallenges(record, {
      today,
      at: now().toISOString(),
      flags: profile.safetyFlags,
      birthDate: profile.birthDate,
      safetyEvents: record.safetyEvents,
      logs: {
        mealItems: live(record),
        workouts: liveWorkouts(record),
        plannedMeals,
        plannedWorkouts: record.plannedWorkouts.filter((w) => w.deletedAt === null),
        checkins: checkinsOf(record, from, addDays(weekStart, 6)),
        water: [0, 1, 2, 3, 4].flatMap((week) =>
          waterDayOf(record, profile, addDays(from, 7 * week + 6), today).week.map((day) => ({
            ...day,
            caution: waterCaution(
              entries.filter((e) => e.localDate === day.localDate),
              day.totalMl,
            ),
          })),
        ),
        targets: inUse(record).targets,
      },
      history: {
        workoutDays: liveWorkouts(record)
          .filter((w) => w.inputMethod !== 'health_import')
          .map((w) => w.localDate),
        sets: exerciseSetRows(record),
        loggedDays: loggedDays(record, '2020-01-01', today),
        plannedAheadDays: daysPlannedAhead(plannedMeals),
      },
    });
    persistRead();
    return response;
  };

  const insightsView = ({ aiCalls: _, ...insights }: MockWeeklyInsights) => insights;

  const insightAllowance = (record: UserRecord) =>
    mockEntitlements(readMockPlan(storage?.getItem(MOCK_PLAN_KEY)), record, now()).features
      .weekly_insights;

  const adaptationView = ({ deload: _d, before: _b, ...a }: MockTrainingAdaptation) => ({ ...a });

  const currentDeload = (record: UserRecord, today: string) =>
    record.trainingAdaptations.findLast((a) => a.deload && a.deload.to >= today)?.deload ?? null;

  const liveProgram = (record: UserRecord): Program | null => {
    const stored = record.programs.find((p) => p.deletedAt === null);
    return stored ? (({ deletedAt: _, ...p }) => p)(stored) : null;
  };

  const replaceProgram = (record: UserRecord, program: Program) => {
    record.programs = record.programs.map((p) =>
      p.id === program.id ? { ...program, deletedAt: null } : p,
    );
  };

  const laterThan = (recordedAt: string) =>
    new Date(Math.max(now().getTime(), Date.parse(recordedAt) + 1)).toISOString();

  /** The texts of a job that ended, on a proposal still open. */
  const settleAdaptation = (record: UserRecord, adaptation: MockTrainingAdaptation) => {
    const stored = record.aiJobs.find((j) => j.id === adaptation.aiJobId);
    if (!stored || adaptation.texts !== null) return;
    const result = TrainingAdaptationAiResultSchema.safeParse(readMockJob(stored, now()).result);
    if (result.success) Object.assign(adaptation, withAiResult(adaptation, result.data));
    persist();
  };

  const adaptationDecision = (
    record: UserRecord,
    adaptation: MockTrainingAdaptation,
    today: string,
  ) => ({
    adaptation: adaptationView(adaptation),
    program: liveProgram(record),
    deload: currentDeload(record, today),
  });

  const loggable = (record: UserRecord): Map<string, LoggableExercise> =>
    new Map<string, LoggableExercise>([
      ...exerciseById,
      ...record.customExercises.map((e) => [e.exercise.id, e.exercise] as const),
    ]);

  /** An id of the catalog or of another user's exercise is never written (409 `id_taken`). */
  const exerciseIdTaken = (userId: string, id: string) =>
    exerciseById.has(id) ||
    Object.entries(db).some(
      ([owner, other]) =>
        owner !== userId && other.customExercises.some((e) => e.exercise.id === id),
    );

  /** The live check-in of a day, or null (deleted or never written). */
  const liveCheckin = (record: UserRecord, localDate: string): DailyCheckin | null => {
    const stored = record.checkins.find((c) => c.localDate === localDate);
    return stored && !stored.deletedAt ? (({ deletedAt: _, ...c }) => c)(stored) : null;
  };

  /** A device clock more than a day ahead of the server is rejected. */
  const inFuture = (recordedAt: string) =>
    Date.parse(recordedAt) > now().getTime() + 24 * 60 * 60 * 1000;

  /** Who owns a routine session: the user (live or deleted routine), someone else, or nobody. */
  const programSessionOwner = (userId: string, sessionId: string) => {
    for (const [owner, other] of Object.entries(db)) {
      if (other.programs.some((p) => p.sessions.some((s) => s.id === sessionId))) {
        return owner === userId ? 'own' : 'other';
      }
    }
    return 'missing';
  };

  /** Whose row an id of a plan table or of the workouts is (a log's link, a repeat link). */
  const ownerOf = (
    table: PlanTable | 'workouts',
    userId: string,
    id: string,
  ): 'own' | 'other' | 'missing' => {
    for (const [owner, other] of Object.entries(db)) {
      if ((other[table] as { id: string }[]).some((row) => row.id === id)) {
        return owner === userId ? 'own' : 'other';
      }
    }
    return 'missing';
  };

  /** The date and clock checks of a bulk plan write (spec 013 AC23); deletes have no date. */
  function checkPlanDates(
    upserts: readonly { localDate: string; recordedAt: string }[],
    deletes: readonly PlanDelete[],
  ) {
    for (const [i, upsert] of upserts.entries()) {
      const invalid = checkPlanWrite(upsert, now());
      if (invalid) {
        const [field, reason] = Object.entries(invalid)[0]!;
        throw fail('validation_error', { [`upserts.${i}.${field}`]: reason });
      }
    }
    for (const [i, del] of deletes.entries()) {
      if (inFuture(del.recordedAt)) {
        throw fail('validation_error', { [`deletes.${i}.recordedAt`]: 'in_future' });
      }
    }
  }

  /**
   * The containers of a plan write (spec 028): of the route's kind, no device time far ahead; an AI
   * plan's job that is not the user's is left out (D6).
   */
  function planContainerWrites(
    record: UserRecord,
    body: { containers: PlanContainer[]; containerDeletes: PlanDelete[] },
    kind: PlanContainerKind,
  ) {
    const upserts = body.containers.map((container, i) => {
      if (container.kind !== kind) {
        throw fail('validation_error', { [`containers.${i}.kind`]: 'invalid' });
      }
      if (inFuture(container.recordedAt)) {
        throw fail('validation_error', { [`containers.${i}.recordedAt`]: 'in_future' });
      }
      const ownJob = record.aiJobs.some((j) => j.id === container.aiJobId);
      return { ...container, aiJobId: ownJob ? container.aiJobId : null };
    });
    for (const [i, del] of body.containerDeletes.entries()) {
      if (inFuture(del.recordedAt)) {
        throw fail('validation_error', { [`containerDeletes.${i}.recordedAt`]: 'in_future' });
      }
    }
    return { upserts, deletes: body.containerDeletes };
  }

  /**
   * A bulk plan write, as the API's transaction: containers, deletes, then rows; the later
   * `recordedAt` wins. Spec 028: a stored row keeps its container and origin; a new row of a proposal
   * is `professional`, else it takes its container's origin, or `manual` (AC17).
   */
  function writePlan<
    R extends {
      id: string;
      recordedAt: string;
      containerId?: string | null;
      origin?: PlannedOrigin;
      proposalId?: string | null;
    },
  >(
    userId: string,
    record: UserRecord,
    table: PlanTable,
    rows: readonly R[],
    deletes: readonly PlanDelete[],
    containers: { upserts: readonly PlanContainer[]; deletes: readonly PlanDelete[] } = {
      upserts: [],
      deletes: [],
    },
  ): R[] {
    const ids = new Set([...rows.map((r) => r.id), ...containers.upserts.map((c) => c.id)]);
    for (const [owner, other] of Object.entries(db)) {
      if (owner === userId) continue;
      if (
        other[table].some((r) => ids.has(r.id)) ||
        other.planContainers.some((c) => ids.has(c.id))
      ) {
        throw fail('id_taken', { id: 'taken' });
      }
    }
    const own = record[table] as unknown as (R & { deletedAt: string | null })[];
    const kind: PlanContainerKind = table === 'plannedMealItems' ? 'meal' : 'training';
    const liveOrigin = new Map<string, 'menu' | 'ai'>();
    for (const c of record.planContainers) {
      if (c.kind === kind && c.deletedAt === null) liveOrigin.set(c.id, c.origin);
    }
    for (const c of containers.upserts) if (c.kind === kind) liveOrigin.set(c.id, c.origin);
    for (const d of containers.deletes) liveOrigin.delete(d.id);
    const origins = rows.map((row, i) => {
      const stored = own.find((r) => r.id === row.id);
      if (!stored && row.proposalId) return { containerId: null, origin: 'professional' as const };
      const resolved = resolvePlannedOrigin({
        stored: stored
          ? { containerId: stored.containerId ?? null, origin: stored.origin ?? 'manual' }
          : null,
        containerId: row.containerId,
        containerOrigin: (id) => liveOrigin.get(id) ?? null,
      });
      if (resolved === 'unknown_container') {
        throw fail('validation_error', { [`upserts.${i}.containerId`]: 'not_found' });
      }
      return resolved;
    });
    for (const c of containers.upserts) {
      const index = record.planContainers.findIndex((o) => o.id === c.id);
      const stored = record.planContainers[index];
      if (stored && !writeWins(stored.recordedAt, c.recordedAt)) continue;
      const recordedAt = new Date(c.recordedAt).toISOString();
      const next = stored
        ? { ...stored, fromDate: c.fromDate, toDate: c.toDate, recordedAt, deletedAt: null }
        : { ...c, recordedAt, deletedAt: null };
      if (index >= 0) record.planContainers[index] = next;
      else record.planContainers.push(next);
    }
    for (const del of containers.deletes) {
      const stored = record.planContainers.find((c) => c.id === del.id);
      if (stored && writeWins(stored.recordedAt, del.recordedAt)) {
        stored.deletedAt ??= now().toISOString();
        stored.recordedAt = new Date(del.recordedAt).toISOString();
      }
    }
    for (const del of deletes) {
      const stored = own.find((r) => r.id === del.id);
      if (stored && writeWins(stored.recordedAt, del.recordedAt)) {
        stored.deletedAt ??= now().toISOString();
        stored.recordedAt = new Date(del.recordedAt).toISOString();
      }
    }
    for (const [i, row] of rows.entries()) {
      const index = own.findIndex((r) => r.id === row.id);
      const stored = own[index];
      if (stored && !writeWins(stored.recordedAt, row.recordedAt)) continue;
      // An edit keeps the proposal the row came from ("Propuesto por", spec 022 D27).
      const kept = stored && 'proposalId' in stored ? { proposalId: stored.proposalId } : {};
      const next = {
        ...row,
        ...kept,
        ...origins[i]!,
        recordedAt: new Date(row.recordedAt).toISOString(),
        deletedAt: null,
      };
      if (index >= 0) own[index] = next;
      else own.push(next);
    }
    persist();
    return rows.flatMap((row) => {
      const stored = own.find((r) => r.id === row.id && r.deletedAt === null);
      return stored ? [(({ deletedAt: _, ...live }) => live as unknown as R)(stored)] : [];
    });
  }

  const activeProgram = (record: UserRecord): Program | null => {
    const live = record.programs.find((p) => p.deletedAt === null);
    return live ? (({ deletedAt: _, ...program }) => program)(live) : null;
  };

  /** The profile a weekly review needs: one without a job (before spec 002) cannot be reviewed. */
  const reviewableProfile = (record: UserRecord) => {
    const profile = record.profile;
    return profile && profile.jobActivity !== null
      ? { ...profile, jobActivity: profile.jobActivity }
      : null;
  };

  /** The reviews, newest week first, at most `limit` (as the API reads them). */
  const newestReviews = (record: UserRecord, limit: number): WeeklyReview[] =>
    [...record.weeklyReviews]
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
      .slice(0, limit)
      .map((review) => ({ ...review }));

  /** The local dates with a live meal item, a live workout or a weight (the streak, spec 014 AC9). */
  const loggedDays = (record: UserRecord, from: string, to: string): string[] =>
    [
      ...new Set([
        ...live(record).map((i) => i.localDate),
        // An imported workout or weight is not the user logging until they edit it (spec 027 D18).
        ...liveWorkouts(record)
          .filter((w) => w.inputMethod !== 'health_import')
          .map((w) => w.localDate),
        ...record.weights.filter((w) => w.source !== 'health_import').map((w) => w.localDate),
      ]),
    ]
      .filter((day) => day >= from && day <= to)
      .sort();

  /** The assistant's context slice of one question (spec 015 AC5, AC20), read as the API reads it. */
  function assistantContextOf(
    record: UserRecord,
    profile: Profile,
    { today, locale }: Pick<AssistantAskRequest, 'today' | 'locale'>,
  ) {
    const since = (days: number) => addDays(today, -(days - 1));
    const weights = record.weights.filter(
      (w) => w.localDate >= since(2 * WEIGHT_TREND_RULES.windowDays) && w.localDate <= today,
    );
    const workouts = liveWorkouts(record).filter(
      (w) => w.localDate >= since(WORKOUT_LIMITS.cacheDays) && w.localDate <= today,
    );
    const daily = latestPerDay(
      record.checkins.filter(
        (c) =>
          c.deletedAt === null &&
          c.localDate >= addDays(today, -USUAL_SLEEP.days) &&
          c.localDate <= today,
      ),
    );
    const used = inUse(record).targets;
    const targets = used ? targetsOnly(used) : null;
    return assistantContext({
      today,
      locale,
      profile,
      dietaryPrefs: record.dietaryPrefs,
      targets,
      breakdown: assistantBreakdown(profile, targets, today, weights),
      mealItems: live(record).filter((i) => i.localDate === today),
      training: todayTraining({
        today,
        activities: profile.plannedActivities.map((a) => ({ ...a, days: a.days ?? [] })),
        program: activeProgram(record),
        workouts,
        planned: record.plannedWorkouts.filter(
          (r) => r.deletedAt === null && r.localDate === today,
        ),
      }),
      workouts: workouts.filter((w) => w.localDate === today),
      checkin: daily.find((c) => c.localDate === today) ?? null,
      usualSleepMinutes: usualSleep(daily, today),
      review: newestReviews(record, 1)[0] ?? null,
      weights,
      memories: mockMemoryNotes(record),
    });
  }

  /** The habits of the logs not decided yet (spec 032 AC5), as the API reads them. */
  function memoryPatternsOf(record: UserRecord, { today, timeZone }: MemoryListQuery) {
    const { profile } = record;
    if (!profile || !record.memoryEnabled) return [];
    return memoryPatterns({
      today,
      timeZone,
      flags: profile.safetyFlags,
      mealItems: live(record).filter((item) => {
        const food = item.foodId === null ? undefined : catalogById.get(item.foodId);
        return food !== undefined && food.unit !== 'ml';
      }),
      workouts: liveWorkouts(record),
      activities: profile.plannedActivities,
      decided: new Set(record.memories.flatMap((m) => (m.patternKey ? [m.patternKey] : []))),
    });
  }

  /** 400 `memory_not_allowed` with the reason (AC10). */
  function checkMemoryText(text: string) {
    const reason = memoryScreen(text);
    if (reason) throw fail('memory_not_allowed', { text: reason });
  }

  /** The profile evaluated with another calibration (spec 014 AC6, AC12), as a weight change does. */
  function evaluateWithCalibration(
    record: UserRecord,
    profile: NonNullable<ReturnType<typeof reviewableProfile>>,
    calibrationKcal: number,
    today: string,
  ) {
    const evaluation = evaluateStoredProfile(
      { ...profile, energyCalibrationKcal: calibrationKcal },
      profile.weightKg,
      today,
      record.weights,
    );
    if (evaluation.kind !== 'ok') throw fail('validation_error', { profile: 'required' });
    return evaluation;
  }

  /** A calibration change, as the API's transaction: the profile, then a new targets row. */
  function writeCalibration(
    record: UserRecord,
    calibrationKcal: number,
    evaluation: ReturnType<typeof evaluateWithCalibration>,
  ) {
    const at = now().toISOString();
    if (record.profile) {
      record.profile = {
        ...record.profile,
        energyCalibrationKcal: calibrationKcal,
        goal: evaluation.safety.appliedGoal,
        safetyFlags: evaluation.flags,
      };
    }
    record.calibratedAt = at;
    for (const row of record.targets) if (row.validTo === null) row.validTo = at;
    if (evaluation.targets) {
      record.targets.push({ ...evaluation.targets, validFrom: at, validTo: null });
    }
  }

  async function authenticateWithConsent() {
    const session = await authenticate();
    if (!hasConsent(session.record)) throw fail('consent_required');
    return session;
  }

  /** The current targets row as `/me` shows it, or null. */
  function storedTargets(record: UserRecord): MeResponse['targets'] {
    const current = record.targets.find((t) => t.validTo === null);
    return current
      ? {
          kcal: current.kcal,
          proteinG: current.proteinG,
          carbsG: current.carbsG,
          fatG: current.fatG,
          fiberG: current.fiberG,
          formulaVersion: current.formulaVersion,
          clampedReason: current.clampedReason,
          validFrom: current.validFrom,
        }
      : null;
  }

  /** The client's limits today (spec 022 AC13): the weights of the last 7 days. */
  function limitsOf(record: UserRecord): TargetLimits | null {
    const profile = record.profile;
    if (!profile) return null;
    const today = clientToday(now(), profile.week.dayStartMinute);
    const from = addDays(today, -6);
    return targetLimits(
      profile,
      today,
      record.weights.filter((w) => w.localDate >= from),
    );
  }

  /**
   * The targets in use (spec 022 AC17, D28, D37), as the API's `effectiveMe`: the nutritionist's
   * while they keep the safety rules as read; one found unsafe is suspended once (D29).
   */
  function inUse(record: UserRecord): { targets: MeResponse['targets']; applied: boolean } {
    const computed = storedTargets(record);
    const override = record.targetOverride;
    if (!override || override.removedAt !== null || !record.profile) {
      return { targets: computed, applied: false };
    }
    const result = effectiveTargets({
      computed,
      override,
      limits: override.suspendedAt === null ? limitsOf(record) : null,
    });
    if (result.suspendNow) {
      override.suspendedAt = now().toISOString();
      persist();
    }
    return { targets: result.targets, applied: result.applied };
  }

  /** When the override applied, as UTC days, for the weekly review (D38). */
  function overridePeriod(record: UserRecord) {
    const override = record.targetOverride;
    if (!override) return null;
    const ends = [override.suspendedAt, override.removedAt].filter((at): at is string => !!at);
    const endedAt = ends.sort()[0] ?? null;
    return {
      kcal: override.kcal,
      fromDate: override.setAt.slice(0, 10),
      toDate: endedAt?.slice(0, 10) ?? null,
    };
  }

  function toMe(userId: string, record: UserRecord): MeResponse {
    const consent = activeConsent(record);
    const { targets } = inUse(record);
    return {
      userId,
      consent: { healthData: hasConsent(record), version: consent?.version ?? null },
      onboardingCompleted: record.profile?.onboardingCompletedAt != null,
      profile: record.profile,
      dietaryPrefs: record.dietaryPrefs,
      targets,
      softStop: softStopStatus(record.safetyEvents, record.profile?.safetyFlags ?? [], now()),
      targetOverride: record.targetOverride?.removedAt === null ? pro.overrideView(record) : null,
    };
  }

  /** A raise or a lift of `ed_soft_stop`, at the time of the change it goes with (spec 017). */
  function recordSafetyEvent(
    record: UserRecord,
    event: Pick<SafetyEvent, 'action' | 'source'>,
    at: string,
  ) {
    record.safetyEvents.push({ flag: 'ed_soft_stop', ...event, createdAt: at });
  }

  const currentTargets = (record: UserRecord) => {
    const current = record.targets.find((t) => t.validTo === null);
    return current ? targetsOnly(current) : null;
  };

  /**
   * Raises `ed_soft_stop` as the API's `updateSafety` (spec 015 AC11): every signal is recorded, also
   * while the flag is set (it restarts the windows and closes the undo, spec 017 AC1); the profile
   * changes only the first time. A voice command raises it the same way (spec 021 AC23).
   */
  function raiseEdSoftStop(record: UserRecord, profile: Profile, today: string) {
    const at = now().toISOString();
    const change = profileWithEdSoftStop(profile, currentTargets(record), today, record.weights);
    if (change) {
      record.profile = { ...profile, goal: change.goal, safetyFlags: change.safetyFlags };
      if (change.targets !== undefined) {
        for (const row of record.targets) if (row.validTo === null) row.validTo = at;
        if (change.targets)
          record.targets.push({ ...change.targets, validFrom: at, validTo: null });
      }
    }
    recordSafetyEvent(record, { action: 'raised', source: 'assistant' }, at);
  }

  /** A week change's targets before and after, as the API computes them (spec 021 AC10, AC22). */
  function withVoiceWeekTargets(
    record: UserRecord,
    profile: Profile,
    today: string,
    response: Extract<VoiceCommandResponse, { status: 'draft' }>,
  ): Extract<VoiceCommandResponse, { status: 'draft' }> {
    const { jobActivity } = profile;
    if (jobActivity === null) return response;
    const hidden = profile.safetyFlags.includes('ed_soft_stop');
    // Under the nutritionist's targets (spec 022 AC17) the week does not change the targets in use.
    const before = inUse(record).applied ? null : currentTargets(record);
    const dropped = [...response.dropped];
    const operations = response.operations.flatMap((op): VoiceOperation[] => {
      if (op.kind !== 'edit_week' || !op.targetsChange) return [op];
      const evaluation = evaluateStoredProfile(
        { ...profile, jobActivity, plannedActivities: op.after.plannedActivities },
        profile.weightKg,
        today,
        record.weights,
      );
      if (evaluation.kind === 'blocked') {
        dropped.push({ mention: op.mention, reason: 'rules' });
        return [];
      }
      const after = evaluation.targets ? targetsOnly(evaluation.targets) : null;
      return [{ ...op, targets: !hidden && before && after ? { before, after } : null }];
    });
    return { ...response, operations, dropped };
  }

  function putWeight(record: UserRecord, entry: WeightEntry) {
    record.weights = [...record.weights.filter((w) => w.localDate !== entry.localDate), entry].sort(
      (a, b) => (a.localDate < b.localDate ? -1 : 1),
    );
  }

  /** After a weight write: the latest entry becomes the profile weight (spec 003 AC10–AC13). */
  function afterWeightWrite(
    record: UserRecord,
    localDate: string,
    today: string,
  ): WeightSaveResponse {
    const entry = record.weights.find((w) => w.localDate === localDate) ?? null;
    if (!record.profile) return { entry, targetsChange: null };
    const change = applyLatestWeight(
      record.profile,
      currentTargets(record),
      record.weights.at(-1) ?? null,
      today,
      record.weights,
    );
    if (change) {
      const at = now().toISOString();
      record.profile = {
        ...record.profile,
        weightKg: change.weightKg,
        goal: change.goal,
        safetyFlags: change.safetyFlags,
      };
      if (change.targetsChange) {
        for (const row of record.targets) if (row.validTo === null) row.validTo = at;
        const { current } = change.targetsChange;
        if (current) record.targets.push({ ...current, validFrom: at, validTo: null });
      }
    }
    persist();
    // Under the nutritionist's targets (spec 022 AC17) the computed ones change out of sight.
    if (inUse(record).applied) return { entry, targetsChange: null };
    return { entry, targetsChange: change?.targetsChange ?? null };
  }

  function evaluate(body: unknown, record: UserRecord) {
    const input = parse(ProfileInputSchema, body);
    // The weekly reviews' calibration stays through a profile save and shows in its preview (spec 014
    // AC8), as in the API.
    const evaluation = evaluateProfileInput(
      input,
      record.profile?.safetyFlags ?? [],
      now(),
      { storedWeightKg: record.profile?.weightKg ?? null, entries: record.weights },
      record.profile?.energyCalibrationKcal ?? 0,
    );
    if (evaluation.kind === 'invalid') throw fail('validation_error', evaluation.fields);
    if (evaluation.kind === 'blocked') throw fail('age_blocked');
    return { input, evaluation };
  }

  /** The questions whose stream "[corte]" has cut already (spec 019 AC13). */
  const cutQuestions = new Set<string>();

  /** The person of a coach question (spec 033), over the mock's own rows. */
  function coachPersonOf(
    record: UserRecord,
    profile: Profile,
    { today, locale }: Pick<AssistantAskRequest, 'today' | 'locale'>,
    context: AssistantContext,
  ): MockCoachPerson {
    const plan = readMockPlan(storage?.getItem(MOCK_PLAN_KEY));
    const flags = profile.safetyFlags;
    const prefs = record.dietaryPrefs;
    const targets = inUse(record).targets;
    const linkedTrainer = trainingManaged(record);
    const catalog = [...MOCK_EXERCISES, ...ownExercises(record)];
    return {
      context,
      flags,
      prefs,
      screens: {
        menu: mealPlanAvailability(flags, targets !== null) === 'ok',
        program: canUse(plan, 'workout_program', 0).allowed && workoutProgramAiOffered(flags),
        adaptation: canUse(plan, 'training_adaptation', 0).allowed && adaptationOffered(flags),
        linkedTrainer,
      },
      stats: (request) =>
        coachStats(request, {
          today,
          locale,
          units: profile.units,
          flags,
          mealItems: live(record),
          workouts: liveWorkouts(record),
          weights: record.weights,
          checkins: record.checkins.filter((c) => c.deletedAt === null),
          targets,
          catalog,
          bests: buildExerciseStats(exerciseSetRows(record)),
        }),
      foods: (request) =>
        coachFoodSearch(request, {
          catalog: MOCK_CATALOG.map((food) => mockCoachFoodEntry(food, locale)),
          prefs,
          flags,
          locale,
        }),
      exercises: (request) =>
        coachExerciseSearch(request, {
          catalog,
          flags,
          injuryAreas: profile.injuryAreas,
          equipmentAccess: profile.equipmentAccess,
          linkedTrainer,
          locale,
        }),
    };
  }

  /**
   * `POST /me/assistant/ask` (spec 015), also the start of the streamed answer (spec 019). `onStep`: the
   * streamed route, where a request with `coach` gets the coach on a premium plan (spec 033).
   */
  async function askMock(
    body: AssistantAskRequestBody,
    onStep?: (step: CoachStep) => void,
  ): Promise<AssistantAskResponse> {
    const { record } = await authenticateWithConsent();
    const request = parse(AssistantAskRequestSchema, body);
    const invalid = checkClientDates({ today: request.today }, now());
    if (invalid) throw fail('validation_error', invalid);
    const { profile } = record;
    if (!profile) throw fail('validation_error', { profile: 'required' });

    // The question's own safety terms come before the cap: a support, crisis or pregnancy reply is
    // never held back (AC15). The mock records only answered calls, so every row counts.
    const utcToday = now().toISOString().slice(0, 10);
    const used = record.aiUsage.filter(
      (u) => u.feature === 'assistant' && u.createdAt.slice(0, 10) === utcToday,
    ).length;
    const cap = canUse('beta', 'assistant', used);
    const questionSignals = assistantSafetySignals(request.question);
    const needsModel = !skipsModel(questionSignals);

    const plan = readMockPlan(storage?.getItem(MOCK_PLAN_KEY));
    const coachToday = mockEntitlements(plan, record, now()).features.coach;
    const withCoach = Boolean(onStep) && request.coach && coachToday.cap > 0;
    const offered = withCoach && needsModel && coachOffered(profile.safetyFlags);
    let unavailable: CoachUnavailable | null = null;
    if (offered && coachToday.remaining === 0) unavailable = 'cap';
    else if (offered && isMockCoachBudgetSpent(request.question)) unavailable = 'budget';
    const asksCoach = offered && unavailable === null;
    if (needsModel && !cap.allowed && !asksCoach) throw fail('ai_cap_reached');

    const context = assistantContextOf(record, profile, request);
    if (asksCoach) {
      const wait = mockCoachStepMs(request.question, sentenceMs);
      const person = coachPersonOf(record, profile, request, context);
      const answer = await mockCoachReply(request.question, request.topic, person, async (step) => {
        onStep?.(step);
        if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
      });
      if (answer !== 'unavailable') {
        record.aiUsage.push({
          feature: 'coach',
          model: 'claude-opus-5-6',
          inputTokens: 20_000,
          outputTokens: 700,
          createdAt: now().toISOString(),
        });
        if (answer.raisesEdSoftStop) raiseEdSoftStop(record, profile, request.today);
        persist();
        return {
          ...answer.reply,
          flagsChanged: answer.raisesEdSoftStop,
          remainingToday: cap.remaining,
          coach: {
            answered: true,
            unavailable: null,
            remainingToday: coachToday.remaining - 1,
            foods: answer.foods,
            exercises: answer.exercises,
          },
        };
      }
      if (!cap.allowed) throw fail('ai_unavailable');
      onStep?.('reading');
    }
    const coach: CoachReply | null = withCoach
      ? {
          answered: false,
          unavailable,
          remainingToday: coachToday.remaining,
          foods: [],
          exercises: [],
        }
      : null;
    const delay = mockAssistantDelayMs(request.question);
    if (delay > 0) await new Promise<void>((resolve) => setTimeout(resolve, delay));
    let reading: AssistantReading | null = null;
    if (needsModel) {
      const read = mockAssistantReading(request.question, request.topic, context);
      if (read === 'unavailable') throw fail('ai_unavailable');
      reading = read;
      record.aiUsage.push({
        feature: 'assistant',
        model: 'claude-haiku-5-5',
        inputTokens: 9000,
        outputTokens: 300,
        createdAt: now().toISOString(),
      });
    }
    const { reply, raisesEdSoftStop } = assistantReply({ questionSignals, reading, context });

    if (raisesEdSoftStop) raiseEdSoftStop(record, profile, request.today);
    persist();
    // The question, the history and the answer are read and dropped: nothing of them is stored (AC20).
    return {
      ...reply,
      flagsChanged: raisesEdSoftStop,
      remainingToday: Math.max(0, cap.remaining - (needsModel ? 1 : 0)),
      ...(coach ? { coach } : {}),
    };
  }

  /** The planned items and sessions of a range (spec 013), as `GET /me/plan` lists them. */
  function planOf(record: UserRecord, from: string, to: string): PlanResponse {
    const inRange = (r: { localDate: string; deletedAt: string | null }) =>
      r.deletedAt === null && r.localDate >= from && r.localDate <= to;
    const liveWorkout = (id: string | null) =>
      id !== null && record.workouts.some((w) => w.id === id && !w.deleted);
    return {
      // The live containers whose days overlap the range (spec 028).
      containers: record.planContainers
        .filter((c) => c.deletedAt === null && c.fromDate <= to && c.toDate >= from)
        .map(({ deletedAt: _, ...container }) => container)
        .sort((a, b) => a.fromDate.localeCompare(b.fromDate)),
      mealItems: record.plannedMealItems
        .filter(inRange)
        .map(({ deletedAt: _, ...item }) => item)
        .sort(plannedItemOrder),
      // A deleted workout to repeat leaves a free gym session with its name (spec 013 Stale links).
      workouts: record.plannedWorkouts
        .filter(inRange)
        .map(({ deletedAt: _, ...session }) => ({
          ...session,
          repeatWorkoutId: liveWorkout(session.repeatWorkoutId) ? session.repeatWorkoutId : null,
        }))
        .sort(plannedSessionOrder),
    };
  }

  /** The live check-ins of a range, oldest first (spec 011). */
  /** What the watch gave, as stored (spec 040); the caller hides what the flags do not allow. */
  const healthMetricsOf = (
    record: UserRecord,
    from = '0000-01-01',
    to = '9999-12-31',
  ): HealthMetricsResponse => {
    const inRange = (day: string) => day >= from && day <= to;
    return {
      days: record.healthDays
        .filter((d) => inRange(d.localDate))
        .sort((a, b) => a.localDate.localeCompare(b.localDate)),
      workouts: record.workouts
        .filter((w) => !w.deleted && inRange(w.localDate))
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
        .flatMap((w) =>
          record.workoutMetrics
            .filter((m) => m.workoutId === w.id)
            .map(({ externalId: _, ...metrics }) => ({ ...metrics, localDate: w.localDate })),
        ),
    };
  };

  const checkinsOf = (record: UserRecord, from: string, to: string): DailyCheckin[] =>
    record.checkins
      .filter((c) => !c.deletedAt && c.localDate >= from && c.localDate <= to)
      .sort((a, b) => a.localDate.localeCompare(b.localDate))
      .map(({ deletedAt: _, ...c }) => c);

  /**
   * `PUT /me/recipes/:id` (spec 020): 404, 400 and `food_limit_reached` as the API; a copy keeps the
   * original's ingredients by id (spec 026 D6), and the guard refuses a published recipe's bad edit.
   */
  function storeRecipe(
    userId: string,
    record: UserRecord,
    recipeId: string,
    request: RecipeUpsertRequest,
    options: StoreRecipeOptions & {
      guard?: (name: string, ingredients: RecipeIngredient[]) => void;
    } = {},
  ): Recipe {
    const existing = record.customFoods.find((f) => f.id === recipeId);
    const isRecipe = existing?.origin === 'recipe';
    // Any other food's id answers 404 (spec 020 AC14).
    const taken =
      (existing !== undefined && !isRecipe) ||
      isCatalogId(recipeId) ||
      mockProductById(recipeId, 'es') !== null ||
      Object.entries(db).some(
        ([owner, other]) => owner !== userId && other.customFoods.some((f) => f.id === recipeId),
      );
    if (taken) throw fail('not_found', { id: 'not_found' });
    const stored: ReadonlyMap<string, RecipeIngredient> = isRecipe
      ? new Map((record.recipeIngredients[recipeId] ?? []).map((i) => [i.id, i]))
      : (options.kept ?? new Map());
    const foods = new Map<string, Food>();
    for (const input of request.ingredients) {
      const foodId = input.kind === 'food' ? input.foodId : stored.get(input.id)?.foodId;
      const food = foodId ? findFood(record, foodId, request.locale) : null;
      if (food) foods.set(food.id, food);
    }
    const built = buildRecipe(recipeId, request, foods, stored);
    if (!built.ok) {
      const field = `ingredients.${built.index}`;
      switch (built.error) {
        case 'food_not_found':
          throw fail('not_found', { [`${field}.foodId`]: 'not_found' });
        case 'recipe_in_recipe':
          throw fail('recipe_in_recipe');
        case 'serving_not_found':
          throw fail('validation_error', { [`${field}.portion`]: 'serving_not_found' });
        case 'portion_too_large':
          throw fail('validation_error', { [`${field}.portion`]: 'too_big' });
        case 'kept_not_found':
          throw fail('validation_error', { [`${field}.id`]: 'not_found' });
      }
    }
    const { problems } = checkRecipe(built.computation);
    if (problems.length > 0) {
      const fields: Record<string, string> = {};
      for (const problem of problems) {
        if (problem === 'too_concentrated') fields.totalQuantity = problem;
        else fields.servings = problem;
      }
      throw fail('validation_error', fields);
    }
    options.guard?.(request.name, built.ingredients);
    if (!isRecipe && record.customFoods.length >= CUSTOM_FOOD_LIMITS.foodsMax) {
      throw fail('food_limit_reached');
    }
    const food = recipeAsFood(recipeId, request, built.computation, 'es');
    record.customFoods = [food, ...record.customFoods.filter((f) => f.id !== recipeId)];
    record.firstRecipeOn ??= now().toISOString().slice(0, 10);
    record.recipeIngredients[recipeId] = built.ingredients;
    community.recipeSaved(record, recipeId);
    persist();
    return recipeOf(record, food, built.ingredients, request.locale);
  }

  /** Community recipes (spec 026): publications, ratings and reports live on their users' records. */
  const community = createMockCommunity<UserRecord>({
    db,
    now,
    persist,
    ...(storage ? { storage } : {}),
    authenticateWithConsent,
    fail,
    parse,
    findFood,
    recipeOf,
    storeRecipe,
  });

  /** Professional accounts (spec 022 part a): the links live on the client's record. */
  const pro = createMockProfessional<UserRecord>({
    db,
    now,
    persist,
    ...(storage ? { storage } : {}),
    authenticateWithConsent,
    fail,
    parse,
    reads: {
      profile: (record) => record.profile,
      dietaryPrefs: (record) => record.dietaryPrefs,
      targets: (record) => inUse(record).targets,
      computedTargets: storedTargets,
      targetLimits: limitsOf,
      weights: (record, from, to) =>
        record.weights.filter((w) => w.localDate >= from && w.localDate <= to),
      mealItems: (record, from, to) =>
        live(record).filter((i) => i.localDate >= from && i.localDate <= to),
      workouts: (record, from, to) =>
        liveWorkouts(record)
          .filter((w) => w.localDate >= from && w.localDate <= to)
          .sort(newestWorkoutFirst),
      plan: planOf,
      checkins: checkinsOf,
      customFoods: (record) => record.customFoods.map((f) => recipeInLocale(f, 'es')),
      latestReview: (record) => newestReviews(record, 1)[0] ?? null,
      program: activeProgram,
      records: (record) => buildExerciseStats(exerciseSetRows(record)),
    },
  });

  /** Proposals (spec 022 part b): they live on the client's record. */
  const proposals = createMockProposals<UserRecord>({
    db,
    now,
    persist,
    fail,
    parse,
    session: async () => {
      const result = await pro.session();
      if (!hasConsent(result.record)) throw fail('consent_required');
      return result;
    },
    proSession: pro.proSession,
    toProProposal: pro.toProProposal,
    toClientProposal: pro.toClientProposal,
    client: {
      profile: (record) => record.profile,
      targetLimits: limitsOf,
      food: findFood,
      sessionOwner: programSessionOwner,
      workoutOwner: (clientId, id) => ownerOf('workouts', clientId, id),
      plan: planOf,
      program: activeProgram,
      loggable,
      writePlan: (clientId, record, changes) => {
        const liveRows = <T extends { deletedAt: string | null }>(rows: T[]) =>
          rows.filter((r) => r.deletedAt === null);
        const { mealItems, workouts } = changes;
        const items = liveRows(record.plannedMealItems);
        if (
          overDayLimit(items, mealItems.upserts, mealItems.deletes, PLAN_LIMITS.itemsPerDayMax) >= 0
        ) {
          return 'too_many_items';
        }
        const sessions = liveRows(record.plannedWorkouts);
        if (
          overDayLimit(
            sessions,
            workouts.upserts,
            workouts.deletes,
            PLAN_LIMITS.sessionsPerDayMax,
          ) >= 0
        ) {
          return 'too_many_sessions';
        }
        writePlan(clientId, record, 'plannedMealItems', mealItems.upserts, mealItems.deletes);
        writePlan(clientId, record, 'plannedWorkouts', workouts.upserts, workouts.deletes);
        return null;
      },
      writeProgram: (record, program) => {
        const ids = new Set(program.sessions.map((s) => s.id));
        const existing = record.programs.find((p) => p.id === program.id);
        // Workouts and planned sessions of a session left out lose the link (spec 010 AC22).
        for (const removed of existing?.sessions.filter((s) => !ids.has(s.id)) ?? []) {
          for (const w of [...record.workouts, ...record.plannedWorkouts]) {
            if (w.programSessionId === removed.id) w.programSessionId = null;
          }
        }
        const next: StoredProgram = { ...program, deletedAt: null };
        record.programs = existing
          ? record.programs.map((p) => (p.id === program.id ? next : p))
          : [...record.programs, next];
      },
    },
  });

  /** The user's job, read as the API reads it (a stale one fails with `timeout`), or 404. */
  function ownJob(record: UserRecord, id: string) {
    const job = record.aiJobs.find((j) => j.id === parse(AiJobParamsSchema, { id }).id);
    if (!job) throw fail('not_found');
    return job;
  }

  const client: ApiClient = {
    ...pro.methods,
    ...proposals.methods,
    ...community.methods,

    // Entitlements and AI jobs (spec 028).
    getEntitlements: async () => {
      const { record } = await authenticate();
      return mockEntitlements(readMockPlan(storage?.getItem(MOCK_PLAN_KEY)), record, now());
    },

    getAiJob: async (id) => {
      const { record } = await authenticateWithConsent();
      const job = readMockJob(ownJob(record, id), now());
      persist();
      return { job };
    },

    listUnseenAiJobs: async () => {
      const { record } = await authenticateWithConsent();
      const jobs = unseenMockJobs(record, now());
      persist();
      return { jobs };
    },

    markAiJobSeen: async (id) => {
      const { record } = await authenticateWithConsent();
      const job = ownJob(record, id);
      job.seenAt ??= now().toISOString();
      persist();
    },

    cancelAiJob: async (id) => {
      const { record } = await authenticateWithConsent();
      const result = cancelMockJob(ownJob(record, id), now());
      persist();
      if (result === 'job_finished') throw fail('job_finished');
      return result;
    },

    // The AI menu (spec 025 part c), in the API's order, with the rule-based chooser.
    startMealPlanAi: async (body) => {
      const { record } = await authenticateWithConsent();
      const request = parse(MealPlanAiRequestSchema, body);
      if (checkClientDates({ today: request.localDate }, now())) {
        throw fail('validation_error', { localDate: 'implausible' });
      }
      const plan = readMockPlan(storage?.getItem(MOCK_PLAN_KEY));
      const allowance = mockEntitlements(plan, record, now()).features.meal_plan;
      if (allowance.cap === 0) throw fail('not_entitled');
      const today = request.localDate;
      if (!request.days.every((day) => canPlan(day, today))) {
        throw fail('validation_error', { days: 'out_of_range' });
      }
      const me = await client.me();
      const flags = me.profile?.safetyFlags ?? [];
      if (mealPlanAvailability(flags, me.profile !== null && me.targets !== null) !== 'ok') {
        throw fail('menus_unavailable');
      }
      const termKind = voiceSafetyKind(request.preference);
      if (termKind) {
        const flagsChanged = voiceSafetyRaisesSoftStop(termKind);
        if (flagsChanged && record.profile) raiseEdSoftStop(record, record.profile, today);
        persist();
        return { status: 'safety', kind: termKind, flagsChanged };
      }
      const same = record.aiJobs.find((j) => j.clientRequestId === request.clientRequestId);
      if (same) {
        const job = readMockJob(same, now());
        persist();
        return { status: 'started', job };
      }
      const running = record.aiJobs
        .filter((j) => j.kind === 'meal_plan')
        .map((j) => readMockJob(j, now()))
        .find((j) => j.status === 'running');
      if (running) {
        persist();
        return { status: 'job_running', job: running };
      }
      if (allowance.remaining === 0) throw fail('ai_cap_reached');

      // The sources as the device reads them (`useMealPlanSources`).
      const [dishes, log, planned, weights, ownRecipes] = await Promise.all([
        client.listDishes(request.locale),
        client.listFoodLog({ from: addDays(today, -(FOOD_LOG_DAYS - 1)), to: today }),
        client.getPlan(planCacheRange(today)),
        client.listWeights({ from: addDays(today, -(WEIGHT_LIMITS.listDaysMax - 1)), to: today }),
        request.useOwnRecipes
          ? client
              .customFoods(request.locale)
              .then(({ foods }) =>
                Promise.all(recipeIdsOf(foods).map((id) => client.recipe(id, request.locale))),
              )
              .then((recipes) => recipes.map(ownRecipeOf))
          : Promise.resolve([]),
      ]);
      const start = mealPlanInputFrom(
        {
          days: request.days,
          mealsPerDay: request.mealsPerDay,
          maxPrepMinutes: request.maxPrepMinutes,
          useOwnRecipes: request.useOwnRecipes,
          seed: request.seed,
        },
        {
          today,
          profile: me.profile,
          dietaryPrefs: me.dietaryPrefs,
          targets: me.targets,
          weights: weights.entries,
          dishes: dishes.dishes,
          ownRecipes,
          logged: log.items,
          planned: planned.mealItems,
        },
      );
      if (!start.ok) throw fail('menus_unavailable');
      const preference = readMealPlanPreference(request.preference, start.input.prefs);
      const input = withPreferenceRules(start.input, preference.rules);
      const sliced = mealPlanAiSlice(input, {
        locale: request.locale,
        preference: request.preference,
        frequentFoods: frequentFoodNames(log.items),
        ratings: [],
        memories: mockMemoryNotes(record),
      });
      if (!sliced) throw fail('menus_unavailable');

      const settings = readMockMealPlanSettings(storage?.getItem(MOCK_MEAL_PLAN_KEY));
      let outcome: MockAiJobOutcome;
      if (settings.fail) {
        outcome = { failure: settings.fail };
      } else {
        const answer = mockMealPlanAnswer(sliced.slice);
        const result = mealPlanFromAi(input, answer, sliced.refs, preference);
        outcome = result ? { result } : { failure: 'invalid_output' };
      }
      const at = now().toISOString();
      const { clientRequestId, ...asked } = request;
      const stored: MockAiJob = {
        id: globalThis.crypto.randomUUID(),
        kind: 'meal_plan',
        status: 'running',
        step: 'reading',
        failure: null,
        result: null,
        startedAt: at,
        finishedAt: null,
        seenAt: null,
        input: asked,
        snapshot: sliced.slice,
        createdAt: at,
        clientRequestId,
        outcome,
        stepMs: settings.stepMs,
      };
      record.aiJobs.push(stored);
      const job = readMockJob(stored, now());
      persist();
      return { status: 'started', job };
    },

    // The AI program (spec 030), in the API's order, with the rule-based chooser.
    startWorkoutProgramAi: async (body) => {
      const { record } = await authenticateWithConsent();
      const request = parse(WorkoutProgramAiRequestSchema, body);
      if (checkClientDates({ today: request.localDate }, now())) {
        throw fail('validation_error', { localDate: 'implausible' });
      }
      const plan = readMockPlan(storage?.getItem(MOCK_PLAN_KEY));
      const allowance = mockEntitlements(plan, record, now()).features.workout_program;
      if (allowance.cap === 0) throw fail('not_entitled');
      const me = await client.me();
      const profile = me.profile;
      if (!profile || !workoutProgramAiOffered(profile.safetyFlags)) {
        throw fail('programs_unavailable');
      }
      const today = request.localDate;
      const termKind = voiceSafetyKind(request.preference);
      if (termKind) {
        const flagsChanged = voiceSafetyRaisesSoftStop(termKind);
        if (flagsChanged && record.profile) raiseEdSoftStop(record, record.profile, today);
        persist();
        return { status: 'safety', kind: termKind, flagsChanged };
      }
      const { clientRequestId, ...asked } = request;
      const { workouts } = await client.listWorkouts({
        from: addDays(today, -(PROGRAM_AI_LIMITS.frequentExercisesDays - 1)),
        to: today,
      });
      const entries = workouts.flatMap((w) =>
        w.exercises.map((e) => ({ exerciseId: e.exerciseId, localDate: w.localDate })),
      );
      const start = workoutProgramAiSlice({
        profile,
        request: asked,
        catalog: MOCK_EXERCISES,
        frequentExercises: frequentExerciseKeys(entries, MOCK_EXERCISES),
        memories: mockMemoryNotes(record),
      });
      switch (start.type) {
        case 'unavailable':
        case 'stop':
          throw fail('programs_unavailable');
        case 'screen_required':
          throw fail('injury_screen_required');
        case 'no_gym_days':
          throw fail('validation_error', { plannedActivities: 'no_strength' });
      }
      const same = record.aiJobs.find((j) => j.clientRequestId === clientRequestId);
      if (same) {
        const job = readMockJob(same, now());
        persist();
        return { status: 'started', job };
      }
      const running = record.aiJobs
        .filter((j) => j.kind === 'workout_program')
        .map((j) => readMockJob(j, now()))
        .find((j) => j.status === 'running');
      if (running) {
        persist();
        return { status: 'job_running', job: running };
      }
      if (allowance.remaining === 0) throw fail('ai_cap_reached');

      const settings = readMockWorkoutProgramSettings(storage?.getItem(MOCK_WORKOUT_PROGRAM_KEY));
      let outcome: MockAiJobOutcome;
      if (settings.fail) {
        outcome = { failure: settings.fail };
      } else {
        const es = start.slice.locale === 'es';
        const result = workoutProgramFromAi({
          slice: start.slice,
          request: asked,
          injury: start.injury,
          output: mockWorkoutProgramAnswer(start.slice),
          catalog: MOCK_EXERCISES,
          flags: profile.safetyFlags,
          names: {
            program: es ? 'Programa con IA' : 'AI program',
            session: (i) => `${es ? 'Sesión' : 'Session'} ${'ABCDEF'[i] ?? i + 1}`,
          },
          newId: () => globalThis.crypto.randomUUID(),
        });
        outcome = result ? { result } : { failure: 'invalid_output' };
      }
      const at = now().toISOString();
      const stored: MockAiJob = {
        id: globalThis.crypto.randomUUID(),
        kind: 'workout_program',
        status: 'running',
        step: 'reading',
        failure: null,
        result: null,
        startedAt: at,
        finishedAt: null,
        seenAt: null,
        input: asked,
        snapshot: start.slice,
        createdAt: at,
        clientRequestId,
        outcome,
        stepMs: settings.stepMs,
      };
      record.aiJobs.push(stored);
      const job = readMockJob(stored, now());
      persist();
      return { status: 'started', job };
    },

    getTrainingAdaptation: async (query) => {
      const { record } = await authenticateWithConsent();
      const { today } = parse(TrainingAdaptationQuerySchema, query);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const profile = await adaptationProfile(record);
      const deload = currentDeload(record, today);
      if (trainingManaged(record)) return { adaptation: null, deload, managedByProfessional: true };
      const base = { deload, managedByProfessional: false };
      const weekStart = adaptationWeek(today);
      const stored = record.trainingAdaptations.find((a) => a.weekStart === weekStart);
      if (stored) {
        settleAdaptation(record, stored);
        return { ...base, adaptation: adaptationView(stored) };
      }
      const program = liveProgram(record);
      if (!program) return { ...base, adaptation: null };
      const sunday = addDays(weekStart, 6);
      const plannedFrom = addDays(weekStart, -7 * (ADAPTATION_RULES.fewSessionsWeeks - 1));
      const draft = trainingAdaptation({
        weekStart,
        today,
        profile,
        program,
        workouts: liveWorkouts(record),
        checkins: checkinsOf(record, weekStart, sunday),
        catalog: [...MOCK_EXERCISES, ...ownExercises(record)],
        plannedSessions: record.plannedWorkouts.filter(
          (w) =>
            w.deletedAt === null &&
            w.kind === 'gym' &&
            w.localDate >= plannedFrom &&
            w.localDate <= sunday,
        ).length,
        deloads: record.trainingAdaptations.flatMap((a) => a.deload ?? []),
        previous: record.trainingAdaptations.findLast((a) => a.weekStart < weekStart) ?? null,
        locale: profile.locale,
      });
      if (!draft) return { ...base, adaptation: null };
      const adaptation: MockTrainingAdaptation = {
        ...draft,
        aiJobId: null,
        texts: null,
        appliedIds: [],
        createdAt: now().toISOString(),
        decidedAt: null,
        deload: null,
        before: null,
      };
      record.trainingAdaptations.push(adaptation);
      persist();
      return { ...base, adaptation: adaptationView(adaptation) };
    },

    // One job a week (spec 031 AC7), with fixed texts in place of Claude.
    explainTrainingAdaptation: async (week, body) => {
      const { record } = await authenticateWithConsent();
      const weekStart = adaptationMonday(week);
      const request = parse(AdaptationExplainRequestSchema, body);
      const profile = await adaptationProfile(record);
      const adaptation = record.trainingAdaptations.find((a) => a.weekStart === weekStart);
      if (!adaptation || trainingManaged(record)) throw fail('not_found');
      const earlier = record.aiJobs.find((j) => j.id === adaptation.aiJobId);
      if (earlier) {
        const job = readMockJob(earlier, now());
        persist();
        return { status: 'started', job };
      }
      if (adaptation.status !== 'proposed') throw fail('not_found');
      const plan = readMockPlan(storage?.getItem(MOCK_PLAN_KEY));
      if (mockEntitlements(plan, record, now()).features.training_adaptation.remaining === 0) {
        throw fail('ai_cap_reached');
      }
      const slice = adaptationSlice({
        profile,
        adaptation,
        catalog: MOCK_EXERCISES,
        memories: mockMemoryNotes(record),
        locale: request.locale,
        today: now().toISOString().slice(0, 10),
      });
      const settings = readMockAdaptationSettings(storage?.getItem(MOCK_ADAPTATION_KEY));
      const at = now().toISOString();
      const stored: MockAiJob = {
        id: globalThis.crypto.randomUUID(),
        kind: 'training_adaptation',
        status: 'running',
        step: 'reading',
        failure: null,
        result: null,
        startedAt: at,
        finishedAt: null,
        seenAt: null,
        input: { weekStart, locale: request.locale },
        snapshot: slice,
        createdAt: at,
        clientRequestId: request.clientRequestId,
        outcome: settings.fail
          ? { failure: settings.fail }
          : {
              result: adaptationTextsFromAi(mockAdaptationAnswer(slice), {
                adaptation,
                slice,
                catalog: MOCK_EXERCISES,
                flags: profile.safetyFlags,
              }),
            },
        stepMs: settings.stepMs,
      };
      record.aiJobs.push(stored);
      adaptation.aiJobId = stored.id;
      const job = readMockJob(stored, now());
      persist();
      return { status: 'started', job };
    },

    decideTrainingAdaptation: async (week, body) => {
      const { record } = await authenticateWithConsent();
      const weekStart = adaptationMonday(week);
      const request = parse(AdaptationDecisionRequestSchema, body);
      const invalid = checkClientDates({ today: request.today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const profile = await adaptationProfile(record);
      const adaptation = record.trainingAdaptations.find((a) => a.weekStart === weekStart);
      if (!adaptation) throw fail('not_found');
      settleAdaptation(record, adaptation);
      if (adaptation.status !== 'proposed') throw fail('adaptation_decided');
      if (record.trainingAdaptations.at(-1) !== adaptation) throw fail('adaptation_stale');
      if (request.decision === 'accept') {
        const program = liveProgram(record);
        if (!program || trainingManaged(record)) throw fail('adaptation_stale');
        const applied = applyAdaptation({
          program,
          changes: adaptation.changes,
          changeIds: request.changeIds,
          exercises: loggable(record),
          facts: {
            createdAt: adaptation.createdAt,
            profile,
            catalog: MOCK_EXERCISES,
            stats: new Map(
              buildExerciseStats(exerciseSetRows(record)).map((s) => [s.exerciseId, s]),
            ),
          },
          now: now().toISOString(),
          today: request.today,
          locale: request.locale,
        });
        if (!applied.ok) throw fail('adaptation_stale');
        const appliedAt = laterThan(program.recordedAt);
        replaceProgram(record, { ...applied.program, recordedAt: appliedAt });
        Object.assign(adaptation, {
          status: 'accepted',
          appliedIds: request.changeIds,
          before: { sessions: program.sessions, appliedAt },
          deload: applied.deload,
        });
      } else {
        adaptation.status = 'rejected';
      }
      adaptation.decidedAt = now().toISOString();
      persist();
      return adaptationDecision(record, adaptation, request.today);
    },

    undoTrainingAdaptation: async (week) => {
      const { record } = await authenticateWithConsent();
      const weekStart = adaptationMonday(week);
      await adaptationProfile(record);
      const adaptation = record.trainingAdaptations.find((a) => a.weekStart === weekStart);
      if (!adaptation) throw fail('not_found');
      if (adaptation.decidedAt === null || record.trainingAdaptations.at(-1) !== adaptation) {
        throw fail('adaptation_stale');
      }
      if (adaptation.before) {
        const program = liveProgram(record);
        const back =
          program && undoAdaptation(program, adaptation.before, laterThan(program.recordedAt));
        if (!back) throw fail('adaptation_stale');
        replaceProgram(record, back);
      }
      Object.assign(adaptation, {
        status: 'proposed',
        appliedIds: [],
        before: null,
        deload: null,
        decidedAt: null,
      });
      persist();
      return adaptationDecision(record, adaptation, now().toISOString().slice(0, 10));
    },

    removeTargetOverride: async () => {
      const { user, record } = await authenticateWithConsent();
      const override = record.targetOverride;
      if (override && override.removedAt === null) {
        override.removedAt = now().toISOString();
        persist();
      }
      return toMe(user.userId, record);
    },

    health: async () => {
      await wait();
      return { status: 'ok', service: 'api (mock)', version: 'mock', time: now().toISOString() };
    },

    me: async () => {
      const { user, record } = await authenticate();
      return toMe(user.userId, record);
    },

    grantConsent: async (body) => {
      const { record } = await authenticate();
      const consent = parse(ConsentRequestSchema, body);
      if (consent.version !== CONSENT_VERSION) throw fail('consent_outdated');
      record.consents.push({
        kind: consent.kind,
        version: consent.version,
        grantedAt: now().toISOString(),
        revokedAt: null,
      });
      persist();
    },

    savePushDevice: async (body) => {
      const { user, record } = await authenticateWithConsent();
      const device = parse(PushDevicePutSchema, body);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      const at = now().toISOString();
      const old = record.pushDevices.find((d) => d.token === device.token);
      // A token belongs to one account (AC9).
      for (const other of Object.values(db)) {
        other.pushDevices = other.pushDevices.filter((d) => d.token !== device.token);
      }
      db[user.userId]!.pushDevices = [
        ...record.pushDevices,
        { ...device, createdAt: old?.createdAt ?? at, updatedAt: at },
      ].slice(-NOTIFICATION_RULES.devicesMax);
      persist();
    },

    deletePushDevice: async (body) => {
      const { record } = await authenticate();
      const { token } = parse(PushDeviceDeleteSchema, body);
      record.pushDevices = record.pushDevices.filter((d) => d.token !== token);
      persist();
    },

    updateProfile: async (body) => {
      const { user, record } = await authenticateWithConsent();
      const { input, evaluation } = evaluate(body, record);
      const at = now().toISOString();
      // A new profile, or a weight typed in the profile form, is today's entry (spec 003 AC13).
      if (record.profile?.weightKg !== input.weightKg) {
        putWeight(record, {
          localDate: input.today,
          weightKg: input.weightKg,
          source: 'manual',
          recordedAt: at,
        });
      }
      record.profile = {
        sex: input.sex,
        birthDate: input.birthDate,
        heightCm: input.heightCm,
        weightKg: input.weightKg,
        targetWeightKg: input.targetWeightKg,
        jobActivity: input.jobActivity,
        plannedActivities: input.plannedActivities,
        requestedGoal: input.goal,
        goal: evaluation.safety.appliedGoal,
        trainingFocus: input.trainingFocus,
        safetyFlags: evaluation.flags,
        injuries: input.injuries?.trim() || null,
        units: input.units,
        locale: input.locale,
        onboardingCompletedAt: record.profile?.onboardingCompletedAt ?? at,
        week: record.profile?.week ?? EMPTY_WEEK,
        trainingExperience: record.profile?.trainingExperience ?? null,
        equipmentAccess: record.profile?.equipmentAccess ?? null,
        injuryAreas: areasAfterProfileSave(record.profile, input.injuries),
        energyCalibrationKcal: record.profile?.energyCalibrationKcal ?? 0,
      };
      record.dietaryPrefs = input.dietaryPrefs;
      for (const row of record.targets) if (row.validTo === null) row.validTo = at;
      if (evaluation.targets)
        record.targets.push({ ...evaluation.targets, validFrom: at, validTo: null });
      persist();
      return toMe(user.userId, record);
    },

    saveWeek: async (body) => {
      const { user, record } = await authenticateWithConsent();
      const request = parse(WeekRequestSchema, body);
      if (!isPlausibleClientDate(request.today, now().toISOString())) {
        throw fail('validation_error', { today: 'implausible' });
      }
      const profile = record.profile;
      if (!profile || profile.jobActivity === null) {
        throw fail('validation_error', { profile: 'required' });
      }
      const next: Profile = {
        ...profile,
        plannedActivities: request.plannedActivities,
        week: {
          workPattern: request.workPattern,
          workBlocks: request.workBlocks,
          dayStartMinute: request.dayStartMinute,
        },
      };
      // The targets change only with the training load (spec 010 AC4), as in the API.
      if (!sameTrainingLoad(profile.plannedActivities, request.plannedActivities)) {
        const evaluation = evaluateStoredProfile(
          { ...next, jobActivity: profile.jobActivity },
          profile.weightKg,
          request.today,
          record.weights,
        );
        if (evaluation.kind === 'blocked') throw fail('age_blocked');
        next.goal = evaluation.safety.appliedGoal;
        next.safetyFlags = evaluation.flags;
        const at = now().toISOString();
        for (const row of record.targets) if (row.validTo === null) row.validTo = at;
        if (evaluation.targets) {
          record.targets.push({ ...evaluation.targets, validFrom: at, validTo: null });
        }
      }
      record.profile = next;
      persist();
      return toMe(user.userId, record);
    },

    saveTrainingProfile: async (body) => {
      const { user, record } = await authenticateWithConsent();
      const update = parse(TrainingProfileUpdateSchema, body);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      record.profile = {
        ...record.profile,
        trainingExperience: update.experience,
        equipmentAccess: update.equipment,
        // Spec 030 AC5: without the field the stored areas stay.
        injuryAreas: update.injuryAreas ?? record.profile.injuryAreas,
      };
      persist();
      return toMe(user.userId, record);
    },

    program: async () => {
      const { record } = await authenticateWithConsent();
      return { program: activeProgram(record) };
    },

    saveProgram: async (programId, body) => {
      const { user, record } = await authenticateWithConsent();
      const { id } = parse(ProgramIdParamSchema, { id: programId });
      const request = parse(ProgramUpsertRequestSchema, body);
      if (inFuture(request.recordedAt)) throw fail('validation_error', { recordedAt: 'in_future' });
      // Spec 030 AC11: the job and the origin `ai` only for the user's own succeeded program job.
      const job = request.aiJobId ? record.aiJobs.find((j) => j.id === request.aiJobId) : undefined;
      const fromJob =
        request.origin === 'ai' &&
        job?.kind === 'workout_program' &&
        readMockJob(job, now()).status === 'succeeded';
      const program = programFromRequest(
        id,
        fromJob
          ? request
          : {
              ...request,
              aiJobId: null,
              origin: request.origin === 'ai' ? 'user' : request.origin,
            },
        loggable(record),
      );
      if ('error' in program) {
        if (program.error === 'exercise_not_found') {
          throw fail('not_found', { exerciseId: 'not_found' });
        }
        throw fail('validation_error', {
          [`sessions.${program.sessionIndex}.exercises.${program.exerciseIndex}`]:
            'target_mismatch',
        });
      }
      const all = Object.entries(db).flatMap(([owner, r]) => r.programs.map((p) => ({ owner, p })));
      const existing = all.find(({ p }) => p.id === id);
      if (existing && existing.owner !== user.userId) throw fail('id_taken', { id: 'taken' });
      const read = () => {
        const current = record.programs.find((p) => p.id === id && p.deletedAt === null);
        return { program: current ? (({ deletedAt: _, ...p }) => p)(current) : null };
      };
      // AC22: a later write or delete already won.
      if (existing && !writeWins(existing.p.recordedAt, request.recordedAt)) return read();
      const ids = new Set(program.sessions.map((s) => s.id));
      if (all.some(({ p }) => p.id !== id && p.sessions.some((s) => ids.has(s.id)))) {
        throw fail('id_taken', { id: 'taken' });
      }
      if (record.programs.some((p) => p.id !== id && p.deletedAt === null)) {
        throw fail('program_exists');
      }
      // Workouts and planned sessions of a session left out lose the link (AC22, spec 013).
      for (const removed of existing?.p.sessions.filter((s) => !ids.has(s.id)) ?? []) {
        for (const w of [...record.workouts, ...record.plannedWorkouts]) {
          if (w.programSessionId === removed.id) w.programSessionId = null;
        }
      }
      const next: StoredProgram = {
        ...program,
        recordedAt: new Date(program.recordedAt).toISOString(),
        deletedAt: null,
      };
      record.programs = existing
        ? record.programs.map((p) => (p.id === id ? next : p))
        : [...record.programs, next];
      persist();
      return read();
    },

    deleteProgram: async (programId, query) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(ProgramIdParamSchema, { id: programId });
      const { recordedAt } = parse(ProgramDeleteQuerySchema, query);
      if (inFuture(recordedAt)) throw fail('validation_error', { recordedAt: 'in_future' });
      const stored = record.programs.find((p) => p.id === id && p.deletedAt === null);
      // A tombstone: its sessions stay, so past workouts keep the link (AC20).
      if (stored && writeWins(stored.recordedAt, recordedAt)) {
        stored.deletedAt = now().toISOString();
        stored.recordedAt = new Date(recordedAt).toISOString();
        persist();
      }
      return { program: null };
    },

    targetsPreview: async (body) => {
      const { record } = await authenticateWithConsent();
      const { evaluation } = evaluate(body, record);
      return {
        targets: evaluation.targets,
        breakdown: evaluation.breakdown,
        safety: evaluation.safety,
      };
    },

    listWeights: async (query) => {
      const { record } = await authenticateWithConsent();
      const { from, to } = parse(WeightListQuerySchema, query);
      if (from > to) throw fail('validation_error', { from: 'after_to' });
      if (daysBetween(from, to) > WEIGHT_LIMITS.listDaysMax) {
        throw fail('validation_error', { to: 'too_big' });
      }
      return { entries: record.weights.filter((w) => w.localDate >= from && w.localDate <= to) };
    },

    saveWeight: async (day, body) => {
      const { record } = await authenticateWithConsent();
      const { localDate } = parse(WeightDateParamSchema, { localDate: day });
      const input = parse(WeightUpsertRequestSchema, body);
      const invalid = checkWeightWrite({ localDate, ...input }, now());
      if (invalid) throw fail('validation_error', invalid);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      const stored = record.weights.find((w) => w.localDate === localDate);
      if (input.source === 'health_import' && record.profile.safetyFlags.includes('ed_soft_stop')) {
        // With the numbers-hidden mode no imported weight is used, held ones included (spec 027 AC10).
        return { entry: stored ?? null, targetsChange: null };
      }
      // The write recorded later on its device wins (AC20).
      if (!stored || Date.parse(stored.recordedAt) <= Date.parse(input.recordedAt)) {
        putWeight(record, {
          localDate,
          weightKg: input.weightKg,
          source: input.source,
          recordedAt: new Date(input.recordedAt).toISOString(),
        });
      }
      return afterWeightWrite(record, localDate, input.today);
    },

    deleteWeight: async (day, query) => {
      const { record } = await authenticateWithConsent();
      const { localDate } = parse(WeightDateParamSchema, { localDate: day });
      const { today } = parse(WeightDeleteQuerySchema, query);
      const invalid = checkWeightWrite({ localDate, today }, now());
      if (invalid) throw fail('validation_error', invalid);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      record.weights = record.weights.filter((w) => w.localDate !== localDate);
      return afterWeightWrite(record, localDate, today);
    },

    listCheckins: async (query) => {
      const { record } = await authenticateWithConsent();
      const { from, to } = parse(CheckinListQuerySchema, query);
      if (from > to) throw fail('validation_error', { from: 'after_to' });
      if (daysBetween(from, to) > CHECKIN_LIMITS.listDaysMax) {
        throw fail('validation_error', { to: 'too_big' });
      }
      return { checkins: checkinsOf(record, from, to) };
    },

    saveCheckin: async (day, body) => {
      const { record } = await authenticateWithConsent();
      const { localDate } = parse(CheckinDateParamSchema, { localDate: day });
      const { today, sleepSource, ...answers } = parse(CheckinUpsertRequestSchema, body);
      const invalid = checkCheckinWrite(
        { localDate, today, recordedAt: answers.recordedAt },
        now(),
      );
      if (invalid) throw fail('validation_error', invalid);
      const stored = record.checkins.find((c) => c.localDate === localDate);
      // An imported sleep stays imported only when the minutes are the stored ones (spec 027 D2).
      const keepsImport =
        sleepSource === 'health_import' &&
        stored?.deletedAt === null &&
        stored.source === 'health_import' &&
        stored.sleepMinutes === answers.sleepMinutes;
      // The later device time wins, also against a delete (AC15). A check-in that holds only an
      // imported sleep is the user's to fill in, whatever its time (spec 027 D22).
      const importOnly = stored?.deletedAt === null && isImportOnlyCheckin(stored);
      if (importOnly || writeWins(stored?.recordedAt ?? null, answers.recordedAt)) {
        record.checkins = [
          ...record.checkins.filter((c) => c.localDate !== localDate),
          {
            localDate,
            ...answers,
            source: keepsImport ? 'health_import' : 'manual',
            recordedAt: new Date(answers.recordedAt).toISOString(),
            deletedAt: null,
          },
        ];
        persist();
      }
      return { checkin: liveCheckin(record, localDate) };
    },

    deleteCheckin: async (day, query) => {
      const { record } = await authenticateWithConsent();
      const { localDate } = parse(CheckinDateParamSchema, { localDate: day });
      const { recordedAt, today } = parse(CheckinDeleteQuerySchema, query);
      const invalid = checkCheckinWrite({ localDate, today, recordedAt }, now());
      if (invalid) throw fail('validation_error', invalid);
      const stored = record.checkins.find((c) => c.localDate === localDate);
      const iso = new Date(recordedAt).toISOString();
      // With no row yet, a tombstone: an older write arriving later must not create it.
      if (!stored) {
        record.checkins.push({
          localDate,
          sleepMinutes: null,
          stress: null,
          workShift: null,
          shiftStartMinute: null,
          shiftEndMinute: null,
          source: 'manual',
          recordedAt: iso,
          deletedAt: now().toISOString(),
        });
        persist();
      } else if (writeWins(stored.recordedAt, recordedAt)) {
        stored.deletedAt ??= now().toISOString();
        stored.recordedAt = iso;
        persist();
      }
      const live = liveCheckin(record, localDate);
      // The night and heart values of a day go with its check-in (spec 040 AC7).
      if (!live) {
        record.healthDays = record.healthDays.filter((d) => d.localDate !== localDate);
        persist();
      }
      return { checkin: live };
    },

    deleteAllCheckins: async () => {
      const { record } = await authenticateWithConsent();
      // Tombstones, as the per-day delete: an older queued write cannot bring one back.
      const at = now().toISOString();
      record.healthDays = [];
      for (const checkin of record.checkins) {
        if (checkin.deletedAt === null) {
          checkin.deletedAt = at;
          checkin.recordedAt = at;
        }
      }
      persist();
    },

    // The health import (spec 027), with the rules of `planHealthImport`, as `store/health-store.ts`.
    importHealth: async (body) => {
      const { record } = await authenticateWithConsent();
      const parsed = parse(HealthImportRequestSchema, body);
      const invalid = checkHealthImport(parsed, now());
      if (invalid) throw fail('validation_error', invalid);
      const profile = record.profile;
      if (!profile) throw fail('validation_error', { profile: 'required' });
      const request = allowedHealthImport(parsed, { ...profile, today: parsed.today });
      const metricDays = new Set(
        [...request.sleep, ...(request.heartDays ?? [])].map((d) => d.localDate),
      );
      const plan = planHealthImport(request, {
        days: record.healthDays,
        metrics: record.workoutMetrics,
        checkins: record.checkins
          .filter((c) => metricDays.has(c.localDate))
          .map((c) => ({ ...c, deleted: c.deletedAt !== null })),
        weights: record.weights.map(({ localDate, weightKg, source }) => ({
          localDate,
          weightKg,
          source,
        })),
        workouts: record.workouts.map((w) => ({
          id: w.id,
          localDate: w.localDate,
          startedAt: w.startedAt,
          minutes: w.minutes,
          inputMethod: w.inputMethod,
          importPlatform: w.importPlatform,
          externalId: w.externalId ?? null,
          deleted: w.deleted,
        })),
        profileWeightKg: profile.weightKg,
        weightsIgnored: profile.safetyFlags.includes('ed_soft_stop'),
        holdAllWeights: profile.safetyFlags.includes('teen_limited'),
      });

      for (const day of plan.sleep.insert) {
        record.checkins.push({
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
      for (const day of plan.sleep.update) {
        const stored = record.checkins.find((c) => c.localDate === day.localDate);
        if (stored?.deletedAt === null && stored.source === 'health_import') {
          stored.sleepMinutes = day.minutes;
        }
      }
      for (const day of plan.weights.upsert) {
        putWeight(record, {
          localDate: day.localDate,
          weightKg: day.weightKg,
          source: 'health_import',
          recordedAt: new Date(day.recordedAt).toISOString(),
        });
      }
      for (const workout of plan.workouts.insert) {
        record.workouts.push({
          id: globalThis.crypto.randomUUID(),
          localDate: workout.localDate,
          kind: workout.kind,
          activity: workout.activity,
          name: workout.name,
          startedAt: new Date(workout.startedAt).toISOString(),
          minutes: workout.minutes,
          sessionRpe: null,
          inputMethod: 'health_import',
          programSessionId: null,
          plannedWorkoutId: null,
          importPlatform: request.platform,
          originName: workout.originName,
          exercises: [],
          recordedAt: new Date(request.recordedAt).toISOString(),
          deleted: false,
          externalId: workout.externalId,
        });
      }
      for (const { id } of plan.workouts.delete) {
        const stored = record.workouts.find((w) => w.id === id);
        // `recordedAt` stays: an edit the user made offline before still wins when it arrives.
        if (stored && !stored.deleted && stored.inputMethod === 'health_import') {
          stored.deleted = true;
        }
      }
      for (const day of plan.days) {
        record.healthDays = [
          ...record.healthDays.filter((d) => d.localDate !== day.localDate),
          day,
        ];
      }
      const dropMetrics = (id: string) => {
        record.workoutMetrics = record.workoutMetrics.filter((m) => m.workoutId !== id);
      };
      for (const { workoutId } of plan.metrics.delete) dropMetrics(workoutId);
      for (const { workoutId, insertedFrom, ...metrics } of plan.metrics.set) {
        const id =
          workoutId ??
          record.workouts.find(
            (w) => w.importPlatform === request.platform && w.externalId === insertedFrom,
          )!.id;
        dropMetrics(id);
        record.workoutMetrics.push({ ...metrics, workoutId: id, platform: request.platform });
      }
      // The profile weight and the targets follow the latest weight as after a typed one (AC12).
      const { targetsChange } =
        plan.weights.upsert.length > 0
          ? afterWeightWrite(record, plan.weights.upsert.at(-1)!.localDate, request.today)
          : { targetsChange: null };
      persist();
      return healthImportResponse(plan, targetsChange);
    },

    getHealthMetrics: async (query) => {
      const { record } = await authenticateWithConsent();
      const { from, to } = parse(HealthMetricsQuerySchema, query);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      return visibleHealthMetrics(healthMetricsOf(record, from, to), {
        ...record.profile,
        today: now().toISOString().slice(0, 10),
      });
    },

    deleteImportedHealth: async (query) => {
      const { record } = await authenticateWithConsent();
      const { today } = parse(HealthImportedDeleteQuerySchema, query);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      const weights = record.weights.filter((w) => w.source === 'health_import').length;
      record.weights = record.weights.filter((w) => w.source !== 'health_import');
      let sleepDays = 0;
      // No tombstones: connecting again reads the days again (D7).
      record.checkins = record.checkins.flatMap((c) => {
        const change = clearImportedSleep(c);
        if (change === 'keep') return [c];
        if (c.deletedAt === null) sleepDays += 1;
        return change === 'delete' ? [] : [{ ...c, ...change }];
      });
      // Tombstones too (D7); a workout the user edited is theirs (`activity`) and stays.
      const workouts = record.workouts.filter(
        (w) => w.inputMethod === 'health_import' && !w.deleted,
      ).length;
      record.workouts = record.workouts.filter((w) => w.inputMethod !== 'health_import');
      // Also on workouts the user edited or logged (spec 040 AC19).
      record.healthDays = [];
      record.workoutMetrics = [];
      // The profile weight follows the weight log as after a deleted weight (spec 003 AC9).
      const { targetsChange } =
        weights > 0 ? afterWeightWrite(record, today, today) : { targetsChange: null };
      persist();
      return { sleepDays, weights, workouts, targetsChange };
    },

    listMemories: async (query) => {
      const { record } = await authenticateWithConsent();
      const parsed = parse(MemoryListQuerySchema, query);
      const invalid = checkClientDates({ today: parsed.today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const memories = newestMemories(record).flatMap((m) => toMockMemory(m) ?? []);
      return {
        enabled: record.memoryEnabled,
        proposals: memories.filter((m) => m.status === 'proposed'),
        patterns: memoryPatternsOf(record, parsed),
        active: memories.filter((m) => m.status === 'active'),
      };
    },

    proposeMemories: async (body) => {
      const { record } = await authenticateWithConsent();
      const request = parse(MemoryProposeRequestSchema, body);
      const empty = { proposals: [], pointers: [] };
      const at = now().toISOString();
      const used = record.aiUsage.filter(
        (u) => u.feature === 'memory' && u.createdAt.slice(0, 10) === at.slice(0, 10),
      ).length;
      if (
        skipsModel(assistantSafetySignals(request.text)) ||
        !record.profile ||
        !record.memoryEnabled ||
        used >= MEMORY_LIMITS.perDay
      ) {
        return empty;
      }
      const reading = mockMemoryReading(request);
      if (reading === 'unavailable') return empty;
      record.aiUsage.push({
        feature: 'memory',
        model: 'claude-haiku-5-5',
        inputTokens: 1500,
        outputTokens: 60,
        createdAt: at,
      });
      const found = memoryCandidates(reading, record.profile.safetyFlags);
      const proposals = addMockProposals(record, found.proposals, request.source, at);
      persist();
      return { proposals, pointers: found.pointers };
    },

    decideMemory: async (id, body) => {
      const { record } = await authenticateWithConsent();
      const decision = parse(MemoryDecisionSchema, body);
      const text = decision.decision === 'remember' ? decision.text : undefined;
      if (text !== undefined) checkMemoryText(text);
      const status = decision.decision === 'remember' ? 'active' : 'dismissed';
      const row = record.memories.find((m) => m.id === id);
      if (!row || (row.status !== 'proposed' && row.status !== status)) throw fail('not_found');
      if (row.status === 'proposed') {
        if (status === 'active' && memoryLimitReached(record)) throw fail('memory_limit');
        if (status === 'dismissed') row.text = null;
        else if (text !== undefined && text !== row.text)
          Object.assign(row, { text, edited: true });
        row.status = status;
        row.decidedAt = now().toISOString();
        persist();
      }
      return { memory: toMockMemory(row) };
    },

    decideMemoryPattern: async (body) => {
      const { record } = await authenticateWithConsent();
      const decision = parse(MemoryPatternDecisionSchema, body);
      const invalid = checkClientDates({ today: decision.today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const pattern = memoryPatternsOf(record, decision).find((p) => p.key === decision.patternKey);
      const remember = decision.decision === 'remember';
      if (!pattern || (remember && pattern.kind === 'training_days')) throw fail('not_found');
      if (remember) checkMemoryText(decision.text);
      if (remember && memoryLimitReached(record)) throw fail('memory_limit');
      const row = newMockMemory({
        category: pattern.kind === 'usual_food' ? 'food' : 'schedule',
        text: remember ? decision.text : null,
        source: 'pattern',
        status: remember ? 'active' : 'dismissed',
        key: pattern.key,
        patternKey: pattern.key,
        at: now().toISOString(),
      });
      record.memories.push(row);
      persist();
      return { memory: toMockMemory(row) };
    },

    updateMemory: async (id, body) => {
      const { record } = await authenticateWithConsent();
      const { text } = parse(MemoryUpdateSchema, body);
      checkMemoryText(text);
      const row = record.memories.find((m) => m.id === id && m.status === 'active');
      if (!row) throw fail('not_found');
      row.edited ||= row.text !== text;
      row.text = text;
      persist();
      return { memory: toMockMemory(row) };
    },

    deleteMemory: async (id) => {
      const { record } = await authenticateWithConsent();
      const row = record.memories.find((m) => m.id === id);
      // One from the logs stays as dismissed, so the same logs do not propose it again.
      if (row?.source === 'pattern') {
        Object.assign(row, { status: 'dismissed', text: null, edited: false });
      } else {
        record.memories = record.memories.filter((m) => m !== row);
      }
      persist();
    },

    deleteAllMemories: async () => {
      const { record } = await authenticateWithConsent();
      record.memories = [];
      persist();
    },

    setMemorySettings: async (body) => {
      const { record } = await authenticateWithConsent();
      const { enabled } = parse(MemorySettingsSchema, body);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      record.memoryEnabled = enabled;
      persist();
      return { enabled };
    },

    // The photos of the meals (spec 043), with the rules of the API.
    listMealPhotos: async (query) => {
      const { record } = await authenticateWithConsent();
      const { from, to } = parse(MealPhotosQuerySchema, query);
      if (!photosAllowed(record)) return { photos: [] };
      return {
        photos: record.mealPhotos
          .filter((p) => p.localDate >= from && p.localDate <= to)
          .map((p) => mockPhotoView(p, now())),
      };
    },

    saveMealPhoto: async (photoId, body) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(MealPhotoIdParamSchema, { id: photoId });
      const upload = parse(MealPhotoUploadSchema, body);
      if (!photosAllowed(record)) throw fail('photos_unavailable');
      const photo = addMockPhoto(record, id, upload, now());
      if (photo === 'invalid') throw fail('validation_error', { image: 'invalid' });
      if (photo === 'meal_full') throw fail('meal_photos_full');
      if (photo === 'daily_limit') throw fail('daily_limit');
      persist();
      return mockPhotoView(photo, now());
    },

    deleteMealPhoto: async (photoId) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(MealPhotoIdParamSchema, { id: photoId });
      record.mealPhotos = record.mealPhotos.filter((p) => p.id !== id);
      persist();
    },

    deleteAllMealPhotos: async () => {
      const { record } = await authenticateWithConsent();
      record.mealPhotos = [];
      persist();
    },

    getMealPhotoSettings: async () => {
      const { record } = await authenticateWithConsent();
      return { enabled: record.keepMealPhotos, count: record.mealPhotos.length };
    },

    setMealPhotoSettings: async (body) => {
      const { record } = await authenticateWithConsent();
      const { enabled } = parse(MealPhotoSettingsUpdateSchema, body);
      if (enabled && !photosAllowed(record)) throw fail('photos_unavailable');
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      record.keepMealPhotos = enabled;
      persist();
      return { enabled, count: record.mealPhotos.length };
    },

    getWaterDay: async (query) => {
      const { record } = await authenticateWithConsent();
      const { date, today } = parse(WaterDayQuerySchema, query);
      const invalid = checkWaterDay({ localDate: date, today }, now());
      if (invalid) {
        const { localDate, ...rest } = invalid;
        throw fail('validation_error', localDate ? { date: localDate } : rest);
      }
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      return waterDayOf(record, record.profile, date, today);
    },

    saveWaterEntry: async (entryId, body) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(WaterEntryIdParamSchema, { id: entryId });
      const { today, ...entry } = parse(WaterEntryUpsertRequestSchema, body);
      const invalid = checkWaterWrite({ ...entry, today }, now());
      if (invalid) throw fail('validation_error', invalid);
      // The day's other entries and the food log's drinks, plus this one, stay within 10 L (AC10).
      const counted = waterTotals(
        liveWaterEntries(record).filter((e) => e.localDate === entry.localDate && e.id !== id),
        waterDrinksOf(record, entry.localDate, entry.localDate),
      ).totalMl;
      const tooMuch = checkWaterDayLimit(counted, entry.ml);
      if (tooMuch) throw fail('validation_error', tooMuch);
      const stored = record.waterEntries.find((e) => e.id === id);
      // The later device time wins, also against a delete (AC8).
      if (writeWins(stored?.recordedAt ?? null, entry.recordedAt)) {
        record.waterEntries = [
          ...record.waterEntries.filter((e) => e.id !== id),
          {
            id,
            localDate: entry.localDate,
            ml: entry.ml,
            drankAt: new Date(entry.drankAt).toISOString(),
            recordedAt: new Date(entry.recordedAt).toISOString(),
            deletedAt: null,
          },
        ];
        persist();
      }
      return { entry: liveWaterEntry(record, id) };
    },

    deleteWaterEntry: async (entryId, query) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(WaterEntryIdParamSchema, { id: entryId });
      const { recordedAt, today } = parse(WaterEntryDeleteQuerySchema, query);
      const invalid = checkWaterWrite({ localDate: today, today, recordedAt }, now());
      if (invalid) throw fail('validation_error', invalid);
      const stored = record.waterEntries.find((e) => e.id === id);
      if (stored && writeWins(stored.recordedAt, recordedAt)) {
        stored.deletedAt ??= now().toISOString();
        stored.recordedAt = new Date(recordedAt).toISOString();
        persist();
      }
      return { entry: liveWaterEntry(record, id) };
    },

    setWaterHotDay: async (day, body) => {
      const { record } = await authenticateWithConsent();
      const { date } = parse(WaterDateParamSchema, { date: day });
      const { hotDay, recordedAt, today } = parse(WaterHotDayRequestSchema, body);
      const invalid = checkWaterWrite({ localDate: date, today, recordedAt }, now());
      if (invalid) throw fail('validation_error', invalid);
      const stored = record.waterDays.find((d) => d.localDate === date);
      // An "off" is kept as a row, so an older "on" from another device loses (D10).
      if (writeWins(stored?.recordedAt ?? null, recordedAt)) {
        record.waterDays = [
          ...record.waterDays.filter((d) => d.localDate !== date),
          { localDate: date, hotDay, recordedAt: new Date(recordedAt).toISOString() },
        ];
        persist();
      }
      return { hotDay: record.waterDays.find((d) => d.localDate === date)?.hotDay ?? false };
    },

    setWaterTarget: async (body) => {
      const { record } = await authenticateWithConsent();
      const { ml } = parse(WaterOwnTargetRequestSchema, body);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      record.waterTargetMl = ml;
      persist();
      return { ml };
    },

    getStrengthStanding: async (query) => {
      const { record } = await authenticateWithConsent();
      const { locale, today } = parse(StrengthStandingQuerySchema, query);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      return strengthStandingOf(record, record.profile, today, locale);
    },

    // As the API's `saveStrengthComparison`: a group only from sex `other` (D5).
    setStrengthComparison: async (body) => {
      const { record } = await authenticateWithConsent();
      const request = parse(StrengthComparisonRequestSchema, body);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      const other = record.profile.sex === 'other';
      if (!other && request.group != null) throw fail('validation_error', { group: 'not_allowed' });
      const current = record.strengthComparison;
      record.strengthComparison = {
        enabled: request.enabled,
        group: other ? (request.group === undefined ? current.group : request.group) : null,
      };
      persist();
      return record.strengthComparison;
    },

    searchFoods: async (q, locale) => {
      const { record } = await authenticateWithConsent();
      const query = parse(FoodSearchQuerySchema, { q, locale });
      // The user's own foods and the products they logged rank with the catalog (spec 006 AC11).
      const logged = new Set(live(record).map((i) => i.foodId));
      const products = [...logged].flatMap((id) => {
        const product = id ? mockProductById(id, query.locale) : null;
        return product ? [product] : [];
      });
      const mine = buildFoodSearchIndex(
        [...record.customFoods, ...products].map(searchableBrandedFood),
      );
      const ids = searchFoods(
        userSearchIndex,
        query.q,
        query.locale,
        FOOD_LOG_LIMITS.searchResultsMax,
        mine,
      );
      return {
        foods: ids.flatMap((id) => {
          const food = findFood(record, id, query.locale);
          return food ? [food] : [];
        }),
      };
    },

    getFood: async (id, locale) => {
      const { record } = await authenticateWithConsent();
      const { foodId } = parse(FoodIdParamSchema, { foodId: id });
      const food = findFood(record, foodId, parse(FoodLocaleQuerySchema, { locale }).locale);
      if (!food) throw fail('not_found', { foodId: 'not_found' });
      return food;
    },

    listDishes: async (locale) => {
      await authenticateWithConsent();
      return mockDishList(parse(DishListQuerySchema, { locale }).locale);
    },

    getDish: async (id, locale) => {
      await authenticateWithConsent();
      const params = parse(DishIdParamSchema, { id });
      const dish = mockDishById(params.id, parse(DishListQuerySchema, { locale }).locale);
      if (!dish) throw fail('not_found', { id: 'not_found' });
      return dish;
    },

    foodSources: async (locale) => {
      await authenticate();
      return {
        sources: [
          {
            id: MOCK_SOURCE,
            name: 'Ciqual 2025 (Anses)',
            url: 'https://doi.org/10.57745/RDMHWY',
            license: 'Licence Ouverte / Etalab 2.0',
            version: '2025-11-03',
            attribution:
              locale === 'en'
                ? 'Nutrition values: Anses, Ciqual French food composition table 2025.'
                : 'Valores nutricionales: Anses, tabla de composición nutricional Ciqual 2025.',
          },
          {
            id: 'open-food-facts',
            name: 'Open Food Facts',
            url: 'https://world.openfoodfacts.org',
            license: 'Open Database License (ODbL) 1.0',
            version: 'live',
            attribution:
              locale === 'en'
                ? 'Products with a barcode: contains data from Open Food Facts (https://openfoodfacts.org), available under the Open Database License (https://opendatacommons.org/licenses/odbl/1-0/). It is written by volunteers and may contain errors: always check the package.'
                : 'Productos con código de barras: contiene datos de Open Food Facts (https://openfoodfacts.org), disponibles bajo la Open Database License (https://opendatacommons.org/licenses/odbl/1-0/). Los escriben voluntarios y pueden tener errores: comprueba siempre el envase.',
          },
          {
            id: 'free-exercise-db',
            name: 'Free Exercise DB',
            url: 'https://github.com/yuhonas/free-exercise-db',
            license: 'The Unlicense (public domain)',
            version: 'f00c92c (2026-09-27)',
            attribution:
              locale === 'en'
                ? 'Exercises: categories, muscles and equipment from Free Exercise DB (https://github.com/yuhonas/free-exercise-db), public domain (The Unlicense). Spanish names and synonyms: our own work.'
                : 'Ejercicios: categorías, músculos y material de Free Exercise DB (https://github.com/yuhonas/free-exercise-db), de dominio público (The Unlicense). Nombres en español y sinónimos: elaboración propia.',
          },
        ],
      };
    },

    exerciseCatalog: async () => {
      const { record } = await authenticateWithConsent();
      return {
        version: MOCK_EXERCISE_CATALOG_VERSION,
        exercises: [...MOCK_EXERCISES, ...ownExercises(record)],
      };
    },

    draftWorkoutFromText: async (body) => {
      const { record } = await authenticateWithConsent();
      const request = parse(WorkoutTextDraftRequestSchema, body);
      const invalid = checkClientDates({ today: request.today }, now());
      if (invalid) throw fail('validation_error', invalid);
      if (
        request.localDate > request.today ||
        request.localDate < addDays(request.today, -WORKOUT_LIMITS.pastDaysUi)
      ) {
        throw fail('validation_error', { localDate: 'out_of_range' });
      }
      useAi(record, 'workout_text', WORKOUT_DRAFT_LIMITS.textsPerDay);
      const exercises = [...MOCK_EXERCISES, ...ownExercises(record)];
      const refs = new Map(exercises.map((e) => [e.id, e]));
      const reading = mockWorkoutReading(request.text, (query) => {
        const [id] = searchExercises(exercises, query, request.locale, 1);
        return id ?? null;
      });
      // The sentence is read and dropped: nothing of it is stored (AC20).
      return workoutDraft(reading, refs, request.today, request.localDate);
    },

    saveCustomExercise: async (exerciseId, body) => {
      const { user, record } = await authenticateWithConsent();
      const { id } = parse(ExerciseIdParamSchema, { id: exerciseId });
      const request = parse(CustomExerciseUpsertRequestSchema, body);
      if (inFuture(request.recordedAt)) throw fail('validation_error', { recordedAt: 'in_future' });
      const own = ownExercises(record);
      if (own.length >= WORKOUT_LIMITS.customExercisesMax && !own.some((e) => e.id === id)) {
        throw fail('exercise_limit_reached');
      }
      if (exerciseIdTaken(user.userId, id)) throw fail('id_taken', { id: 'taken' });
      const stored = record.customExercises.find((e) => e.exercise.id === id);
      // The write recorded later on its device wins, also against a delete.
      if (writeWins(stored?.recordedAt ?? null, request.recordedAt)) {
        record.customExercises = [
          {
            exercise: customExercise(id, request),
            recordedAt: new Date(request.recordedAt).toISOString(),
            deletedAt: null,
          },
          ...record.customExercises.filter((e) => e.exercise.id !== id),
        ];
        persist();
      }
      const current = record.customExercises.find((e) => e.exercise.id === id);
      return { exercise: current && current.deletedAt === null ? current.exercise : null };
    },

    deleteCustomExercise: async (exerciseId, query) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(ExerciseIdParamSchema, { id: exerciseId });
      const { recordedAt } = parse(CustomExerciseDeleteQuerySchema, query);
      if (inFuture(recordedAt)) throw fail('validation_error', { recordedAt: 'in_future' });
      const stored = record.customExercises.find((e) => e.exercise.id === id);
      // Past sets keep their label; the row stays as a tombstone.
      if (stored && writeWins(stored.recordedAt, recordedAt)) {
        stored.deletedAt = now().toISOString();
        stored.recordedAt = new Date(recordedAt).toISOString();
        persist();
      }
      return { exercise: null };
    },

    listWorkouts: async (query) => {
      const { record } = await authenticateWithConsent();
      const { from, to } = parse(WorkoutLogQuerySchema, query);
      const invalid = checkWorkoutRange(from, to);
      if (invalid) throw fail('validation_error', invalid);
      return {
        workouts: liveWorkouts(record)
          .filter((w) => w.localDate >= from && w.localDate <= to)
          .sort(newestWorkoutFirst),
      };
    },

    saveWorkout: async (workoutId, body) => {
      const { user, record } = await authenticateWithConsent();
      const { id } = parse(WorkoutIdParamSchema, { id: workoutId });
      const request = parse(WorkoutUpsertRequestSchema, body);
      const invalid = checkWorkoutWrite(request, now());
      if (invalid) throw fail('validation_error', invalid);
      const ids = request.kind === 'gym' ? request.exercises.map((e) => e.exerciseId) : [];
      const workout = workoutFromRequest(id, request, loggable(record));
      if ('error' in workout) {
        if (workout.error === 'exercise_not_found') {
          throw fail('not_found', { exerciseId: 'not_found' });
        }
        const index = ids.indexOf(workout.exerciseId);
        throw fail('validation_error', {
          [`exercises.${index}.sets.${workout.setNumber - 1}`]: 'set_mismatch',
        });
      }
      // Imported copies never block the user's own logging (spec 027 D21).
      const ofDay = liveWorkouts(record).filter(
        (w) => w.localDate === request.localDate && w.inputMethod !== 'health_import',
      );
      if (ofDay.length >= WORKOUT_LIMITS.workoutsPerDayMax && !ofDay.some((w) => w.id === id)) {
        throw fail('validation_error', { localDate: 'too_many_workouts' });
      }
      if (workout.programSessionId !== null) {
        const owner = programSessionOwner(user.userId, workout.programSessionId);
        if (owner === 'other') throw fail('not_found', { programSessionId: 'not_found' });
        // A session removed before a queued workout arrived: the workout loses the link (AC22).
        if (owner === 'missing') workout.programSessionId = null;
      }
      if (workout.plannedWorkoutId !== null) {
        const owner = ownerOf('plannedWorkouts', user.userId, workout.plannedWorkoutId);
        if (owner === 'other') throw fail('not_found', { plannedWorkoutId: 'not_found' });
        // A planned session that never reached the API: stored without the link (spec 013 AC23).
        if (owner === 'missing') workout.plannedWorkoutId = null;
      }
      // Ids are global: an id that belongs to another user is never touched.
      for (const [owner, other] of Object.entries(db)) {
        if (owner !== user.userId && other.workouts.some((w) => w.id === id)) {
          return { workout: null };
        }
      }
      const stored = record.workouts.find((w) => w.id === id);
      // The write recorded later on its device wins, also against a delete (AC23).
      if (writeWins(stored?.recordedAt ?? null, workout.recordedAt)) {
        record.workouts = [
          ...record.workouts.filter((w) => w.id !== id),
          {
            ...workout,
            startedAt: new Date(workout.startedAt).toISOString(),
            recordedAt: new Date(workout.recordedAt).toISOString(),
            // An edit of an imported workout makes it the user's (`activity`) and keeps where it came
            // from (spec 027 AC15), and its store id, so it is never imported again (AC14).
            importPlatform: stored?.importPlatform ?? null,
            originName: stored?.originName ?? null,
            externalId: stored?.externalId ?? null,
            deleted: false,
          },
        ];
        persist();
      }
      const current = record.workouts.find((w) => w.id === id);
      return { workout: current && !current.deleted ? withoutDeleted(current) : null };
    },

    deleteWorkout: async (workoutId, query) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(WorkoutIdParamSchema, { id: workoutId });
      const { recordedAt } = parse(WorkoutDeleteQuerySchema, query);
      if (inFuture(recordedAt)) throw fail('validation_error', { recordedAt: 'in_future' });
      const stored = record.workouts.find((w) => w.id === id);
      // A delete older than the stored write does not remove it; the tombstone keeps the delete time.
      if (stored && writeWins(stored.recordedAt, recordedAt)) {
        stored.deleted = true;
        stored.recordedAt = new Date(recordedAt).toISOString();
        // Its heart rate and distance go for good (spec 040).
        record.workoutMetrics = record.workoutMetrics.filter((m) => m.workoutId !== id);
        persist();
      }
      return { workout: null };
    },

    exerciseStats: async () => {
      const { record } = await authenticateWithConsent();
      return { stats: buildExerciseStats(exerciseSetRows(record)) };
    },

    exerciseHistory: async (exerciseId, limit) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(ExerciseIdParamSchema, { id: exerciseId });
      const query = parse(ExerciseHistoryQuerySchema, limit === undefined ? {} : { limit });
      if (!loggable(record).has(id)) throw fail('not_found', { id: 'not_found' });
      return exerciseHistory(id, exerciseSetRows(record, id), query.limit);
    },

    listFoodLog: async (query) => {
      const { record } = await authenticateWithConsent();
      const { from, to } = parse(FoodLogQuerySchema, query);
      const invalid = checkFoodLogRange(from, to);
      if (invalid) throw fail('validation_error', invalid);
      return { items: live(record).filter((i) => i.localDate >= from && i.localDate <= to) };
    },

    saveMealItem: async (itemId, body) => {
      const { user, record } = await authenticateWithConsent();
      const { id } = parse(MealItemIdParamSchema, { id: itemId });
      const request = parse(MealItemUpsertRequestSchema, body);
      const invalid = checkFoodLogWrite(request, now());
      if (invalid) throw fail('validation_error', invalid);
      const food =
        request.kind === 'food' ? findFood(record, request.foodId, request.locale) : null;
      const item = mealItemFromRequest(id, request, food);
      if ('error' in item) {
        if (item.error === 'food_not_found') throw fail('not_found', { foodId: 'not_found' });
        throw item.error === 'portion_too_large'
          ? fail('validation_error', { 'portion.servings': 'too_big' })
          : fail('validation_error', { 'portion.servingId': 'not_found' });
      }
      if (item.plannedItemId !== null) {
        const owner = ownerOf('plannedMealItems', user.userId, item.plannedItemId);
        if (owner === 'other') throw fail('not_found', { plannedItemId: 'not_found' });
        // A planned item that never reached the API: stored without the link (spec 013 AC23).
        if (owner === 'missing') item.plannedItemId = null;
      }
      // Ids are global: an id that belongs to another user is never touched.
      for (const [owner, other] of Object.entries(db)) {
        if (owner !== user.userId && other.mealItems.some((i) => i.id === id)) {
          return { item: null };
        }
      }
      const stored = record.mealItems.find((i) => i.id === id);
      if (!stored) {
        const onDay = live(record).filter((i) => i.localDate === request.localDate).length;
        if (onDay >= FOOD_LOG_LIMITS.itemsPerDayMax) {
          throw fail('validation_error', { localDate: 'too_many_items' });
        }
      }
      // The write recorded later on its device wins, also against a delete (AC20).
      if (writeWins(stored?.recordedAt ?? null, item.recordedAt)) {
        record.mealItems = [
          ...record.mealItems.filter((i) => i.id !== id),
          { ...item, recordedAt: new Date(item.recordedAt).toISOString(), deleted: false },
        ];
        if (stored) followMockMeal(record, live(record), stored, item);
        persist();
      }
      const current = record.mealItems.find((i) => i.id === id);
      return { item: current && !current.deleted ? withoutFlag(current) : null };
    },

    deleteMealItem: async (itemId, query) => {
      const { record } = await authenticateWithConsent();
      const { id } = parse(MealItemIdParamSchema, { id: itemId });
      const { recordedAt } = parse(MealItemDeleteQuerySchema, query);
      if (Date.parse(recordedAt) > now().getTime() + 24 * 60 * 60 * 1000) {
        throw fail('validation_error', { recordedAt: 'in_future' });
      }
      const stored = record.mealItems.find((i) => i.id === id);
      // A delete older than the stored write does not remove it; the tombstone keeps the delete time.
      if (stored && writeWins(stored.recordedAt, recordedAt)) {
        stored.deleted = true;
        stored.recordedAt = new Date(recordedAt).toISOString();
        persist();
      }
      return { item: null };
    },

    recentFoods: async (locale) => {
      const { record } = await authenticateWithConsent();
      return { recents: recentsOf(record, locale, FOOD_LOG_LIMITS.recentsMax) };
    },

    askAssistant: (body) => askMock(body),

    /**
     * The streamed answer (spec 019 AC13): the reply of `askAssistant`, its sentences sent one by one
     * (`MOCK_STREAM_SENTENCE_MS` apart, after the wait of "[lento]"). "[incompleta]" / "[incomplete]"
     * stops after the first sentence with the `incomplete` notice; "[corte]" / "[cut]" loses the
     * connection after it, the first time the question is asked.
     */
    askAssistantStream: async (body, { onSentence, onStep, signal }) => {
      const response = await askMock(body, onStep ?? (() => undefined));
      if (response.kind !== 'answer' || !response.text) return response;
      const script = mockStreamScript(body.question);
      // "[corte]" cuts a question once, so "Reintentar" gets it whole.
      const cut = script === 'cut' && !cutQuestions.has(body.question);
      if (cut) cutQuestions.add(body.question);
      const sentences = splitSentences(response.text);
      const sent = cut || script === 'incomplete' ? sentences.slice(0, 1) : sentences;
      for (const sentence of sent) {
        if (sentenceMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, sentenceMs));
        if (signal?.aborted) throw new TypeError('aborted');
        onSentence(sentence);
      }
      if (cut) throw new TypeError('/me/assistant/ask/stream ended before its answer');
      if (script === 'incomplete') {
        return { ...response, text: sent.join(''), notices: [...response.notices, 'incomplete'] };
      }
      return response;
    },

    assistantLabs: async () => {
      const { user } = await authenticate();
      return { thinkingSwitch: isMockAssistantLab(user.email) };
    },

    voiceCommand: async (body) => {
      const { record } = await authenticateWithConsent();
      const request = parse(VoiceCommandRequestSchema, body);
      if (checkClientDates({ today: request.localDate }, now())) {
        throw fail('validation_error', { localDate: 'implausible' });
      }
      const { profile } = record;
      if (!profile) throw fail('validation_error', { profile: 'required' });
      const today = request.localDate;

      // A safety term gives the fixed reply without the model or a count (spec 021 D8).
      const termKind = voiceSafetyKind(request.text);
      if (termKind) {
        const flagsChanged = voiceSafetyRaisesSoftStop(termKind);
        if (flagsChanged) raiseEdSoftStop(record, profile, today);
        persist();
        return { status: 'safety', kind: termKind, flagsChanged };
      }
      // A failed call counts too, as in the API (AC19).
      useAi(record, 'voice_command', VOICE_COMMAND_LIMITS.perDay);
      persist();
      const since = addDays(today, -VOICE_COMMAND_LIMITS.changeDaysBack);
      const read = mockVoiceReading(request.text, {
        findFood: (query) => {
          const [id] = searchFoods(searchIndex, query, request.locale, 1, customIndex(record));
          return id ? findFood(record, id, request.locale) : null;
        },
        foodOf: (foodId) => findFood(record, foodId, request.locale),
        findExercise: (query) => {
          const exercises = [...MOCK_EXERCISES, ...ownExercises(record)];
          const [id] = searchExercises(exercises, query, request.locale, 1);
          return exercises.find((e) => e.id === id) ?? null;
        },
        mealItems: live(record).filter((i) => i.localDate >= since && i.localDate <= today),
        workouts: liveWorkouts(record).filter((w) => w.localDate >= since && w.localDate <= today),
        today,
      });
      if (read === 'unavailable') throw fail('ai_unavailable');
      const program = activeProgram(record);
      const response = validateVoiceOperations({
        reading: read.reading,
        text: request.text,
        today,
        localTime: request.localTime,
        locale: request.locale,
        refs: read.refs,
        program: program ? (({ recordedAt: _, ...p }) => p)(program) : null,
        week: voiceWeekOf(profile),
        heaviestKg: new Map(),
        newId: () => globalThis.crypto.randomUUID(),
      });
      if (response.status === 'safety') {
        const flagsChanged = voiceSafetyRaisesSoftStop(response.kind);
        if (flagsChanged) raiseEdSoftStop(record, profile, today);
        persist();
        return { ...response, flagsChanged };
      }
      // The command is read and dropped: nothing of it is stored (AC20); the app writes on "Confirmar".
      if (response.status !== 'draft') return response;
      return withVoiceWeekTargets(record, profile, today, response);
    },

    favouriteFoods: async (locale) => {
      const { record } = await authenticateWithConsent();
      return { foods: favouritesOf(record, locale) };
    },

    dailyFeedback: async (body) => {
      const { record } = await authenticateWithConsent();
      const request = parse(DailyFeedbackRequestSchema, body);
      if (!isPlausibleClientDate(request.today, now().toISOString())) {
        throw fail('validation_error', { today: 'implausible' });
      }
      const back = daysBetween(request.localDate, request.today);
      if (back < 0) throw fail('validation_error', { localDate: 'in_future' });
      if (back > FEEDBACK_LIMITS.daysBack) throw fail('validation_error', { localDate: 'too_old' });
      const { profile } = record;
      const targets = inUse(record).targets;
      if (!profile || !targets || !feedbackAvailable(profile.safetyFlags, true)) {
        throw fail('feedback_unavailable');
      }
      const items = live(record).filter((i) => i.localDate === request.localDate);
      const focus = profile.trainingFocus ?? 'general_fitness';
      const reference = referenceWeightKg(profile.heightCm, profile.weightKg);
      const carbsMin = sportCarbsMinimum(
        focus,
        trainingMinutesPerWeek(profile.plannedActivities),
        reference,
      );
      const { state, observations } = dailyObservations(
        { localDate: request.localDate, items, trainingDay: request.trainingDay },
        targets,
        {
          referenceWeightKg: reference,
          trainingFocus: focus,
          carbsMinGPerKg: carbsMin?.gPerKg ?? null,
        },
        { safetyFlags: profile.safetyFlags },
        { today: request.today, minuteOfDay: minuteOfDay(request.localTime) },
      );
      const candidates = feedbackCandidates(
        observations,
        {
          recents: recentsOf(record, request.locale, FEEDBACK_RECENTS_MAX),
          favourites: favouritesOf(record, request.locale),
        },
        targets.kcal,
      );
      // The daily cap of the AI wording (AC15): past it, every note in fixed wording.
      const today = now().toISOString().slice(0, 10);
      const used = record.aiUsage.filter(
        (u) => u.feature === 'daily_feedback' && u.createdAt.slice(0, 10) === today,
      ).length;
      let notes: FeedbackNote[];
      if (used < FEEDBACK_LIMITS.aiPerDay) {
        record.aiUsage.push({
          feature: 'daily_feedback',
          model: 'claude-haiku-5-5',
          inputTokens: 1500,
          outputTokens: 150,
          createdAt: now().toISOString(),
        });
        persist();
        const reading = mockFeedbackReading(observations, candidates, request.locale);
        notes = validateFeedback(reading, observations, candidates);
      } else {
        notes = templateNotes(observations, candidates);
      }
      return {
        localDate: request.localDate,
        state,
        notes,
        citations: feedbackCitations(notes),
        fingerprint: feedbackFingerprint(items),
      };
    },

    setFavouriteFood: async (id, favourite) => {
      const { record } = await authenticateWithConsent();
      const { foodId } = parse(FoodIdParamSchema, { foodId: id });
      if (favourite && !findFood(record, foodId, 'es')) {
        throw fail('not_found', { foodId: 'not_found' });
      }
      const has = record.favourites.some((f) => f.foodId === foodId);
      if (favourite && !has) record.favourites.push({ foodId, createdAt: now().toISOString() });
      if (!favourite) record.favourites = record.favourites.filter((f) => f.foodId !== foodId);
      persist();
    },

    foodByBarcode: async (code, locale) => {
      const { record } = await authenticateWithConsent();
      const params = parse(BarcodeParamSchema, { code });
      const query = parse(FoodLocaleQuerySchema, { locale });
      const barcode = normalizeBarcode(params.code);
      if (barcode === null) throw fail('validation_error', { code: 'invalid' });
      // The user's own food first, then the product (AC3).
      const own = record.customFoods.find((f) => f.barcode === barcode);
      if (own) return own;
      const product = isInStoreBarcode(barcode) ? null : mockProduct(barcode, query.locale);
      if (product === 'incomplete') throw fail('product_incomplete');
      if (!product) throw fail('product_not_found');
      return product;
    },

    customFoods: async (locale) => {
      const { record } = await authenticateWithConsent();
      return { foods: record.customFoods.map((f) => recipeInLocale(f, locale)) };
    },

    saveCustomFood: async (id, body) => {
      const { user, record } = await authenticateWithConsent();
      const { foodId } = parse(FoodIdParamSchema, { foodId: id });
      const request = parse(CustomFoodUpsertRequestSchema, body);
      const invalid = checkCustomFood(request);
      if (invalid) throw fail('validation_error', invalid);
      if (request.barcode !== null && normalizeBarcode(request.barcode) !== request.barcode) {
        throw fail('validation_error', { barcode: 'invalid' });
      }
      const mine = record.customFoods.some((f) => f.id === foodId);
      if (!mine && record.customFoods.length >= CUSTOM_FOOD_LIMITS.foodsMax) {
        throw fail('food_limit_reached');
      }
      // The id of a catalog food, a product, a recipe or another user's food is never overwritten
      // (AC13; spec 020: a recipe's values come from its ingredients).
      const taken =
        isCatalogId(foodId) ||
        record.customFoods.some((f) => f.id === foodId && f.origin === 'recipe') ||
        mockProductById(foodId, 'es') !== null ||
        Object.entries(db).some(
          ([owner, other]) =>
            owner !== user.userId && other.customFoods.some((f) => f.id === foodId),
        );
      if (taken) throw fail('not_found', { foodId: 'not_found' });
      if (
        request.barcode !== null &&
        record.customFoods.some((f) => f.id !== foodId && f.barcode === request.barcode)
      ) {
        throw fail('validation_error', { barcode: 'already_used' });
      }
      const food = customFoodAsFood(foodId, request);
      record.customFoods = [food, ...record.customFoods.filter((f) => f.id !== foodId)];
      persist();
      return food;
    },

    deleteCustomFood: async (id) => {
      const { record } = await authenticateWithConsent();
      const { foodId } = parse(FoodIdParamSchema, { foodId: id });
      if (!record.customFoods.some((f) => f.id === foodId)) return;
      record.customFoods = record.customFoods.filter((f) => f.id !== foodId);
      // A recipe loses its ingredients; an ingredient of this food keeps its snapshot (spec 020 AC16).
      delete record.recipeIngredients[foodId];
      // A published recipe leaves the community with it (spec 026).
      community.recipeDeleted(record, foodId);
      for (const [recipeId, ingredients] of Object.entries(record.recipeIngredients)) {
        record.recipeIngredients[recipeId] = ingredients.map((i) =>
          i.foodId === foodId ? { ...i, foodId: null, servingId: null } : i,
        );
      }
      // The logged and planned items keep their snapshot without the food (AC12); the favourite goes.
      for (const item of [...record.mealItems, ...record.plannedMealItems]) {
        if (item.foodId === foodId) {
          item.foodId = null;
          item.servingId = null;
        }
      }
      record.favourites = record.favourites.filter((f) => f.foodId !== foodId);
      persist();
    },

    recipe: async (id, locale) => {
      const { record } = await authenticateWithConsent();
      const { id: recipeId } = parse(RecipeIdParamSchema, { id });
      const food = record.customFoods.find((f) => f.id === recipeId && f.origin === 'recipe');
      if (!food) throw fail('not_found', { id: 'not_found' });
      return recipeOf(record, food, record.recipeIngredients[recipeId] ?? [], locale);
    },

    saveRecipe: async (id, body) => {
      const { user, record } = await authenticateWithConsent();
      const { id: recipeId } = parse(RecipeIdParamSchema, { id });
      const request = parse(RecipeUpsertRequestSchema, body);
      return storeRecipe(user.userId, record, recipeId, request, {
        // A published recipe's edit is screened again and keeps its diet (spec 026 AC4, D2).
        guard: (name, ingredients) =>
          community.guardRecipeSave(record, recipeId, name, ingredients),
      });
    },

    scanLabel: async (body) => {
      const { record } = await authenticateWithConsent();
      const { image } = parse(LabelScanRequestSchema, body);
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) {
        throw fail('validation_error', { 'image.data': 'invalid' });
      }
      if ((image.data.length * 3) / 4 > LABEL_SCAN_LIMITS.imageBytesMax) {
        throw fail('image_too_large');
      }
      const today = now().toISOString().slice(0, 10);
      const used = record.aiUsage.filter(
        (u) => u.feature === 'label_scan' && u.createdAt.slice(0, 10) === today,
      ).length;
      if (used >= LABEL_SCAN_LIMITS.perDay) throw fail('ai_cap_reached');
      record.aiUsage.push({
        feature: 'label_scan',
        model: 'claude-haiku-5-5',
        inputTokens: 1200,
        outputTokens: 150,
        createdAt: now().toISOString(),
      });
      persist();
      // The image is read and dropped: nothing of it is stored (AC19).
      return labelDraft(
        image.data.length < MOCK_UNREADABLE_BELOW
          ? { ...MOCK_LABEL_READING, status: 'not_a_label' }
          : MOCK_LABEL_READING,
      );
    },

    draftFromText: async (body) => {
      const { record } = await authenticateWithConsent();
      const { text, locale } = parse(MealTextDraftRequestSchema, body);
      useAi(record, 'meal_text', MEAL_DRAFT_LIMITS.textsPerDay);
      const candidates = new Map<string, Food>();
      const reading = mockTextReading(text, (query) => {
        const [id] = searchFoods(searchIndex, query, locale, 1, customIndex(record));
        const food = id ? findFood(record, id, locale) : null;
        if (food) candidates.set(food.id, food);
        return food;
      });
      // The sentence is read and dropped: nothing of it is stored (AC16).
      return mealDraft(reading, candidates, 'text');
    },

    draftFromPhoto: async (body) => {
      const { record } = await authenticateWithConsent();
      const { image, locale } = parse(MealPhotoDraftRequestSchema, body);
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) {
        throw fail('validation_error', { 'image.data': 'invalid' });
      }
      if ((image.data.length * 3) / 4 > LABEL_SCAN_LIMITS.imageBytesMax) {
        throw fail('image_too_large');
      }
      useAi(record, 'meal_photo', MEAL_DRAFT_LIMITS.photosPerDay);
      const candidates = new Map<string, Food>();
      const reading = mockPhotoReading(image.data.length, (key) => {
        const catalogFood = MOCK_CATALOG.find((f) => f.key === key);
        const food = catalogFood ? toMockFood(catalogFood, locale) : null;
        if (food) candidates.set(food.id, food);
        return food;
      });
      // The image is read and dropped: nothing of it is stored (AC16).
      return mealDraft(reading, candidates, 'photo');
    },

    correctDraft: async (body) => {
      const { record } = await authenticateWithConsent();
      const { text, rows: sent, locale } = parse(MealCorrectionRequestSchema, body);
      const rows = sent.map((row) => {
        const food = findFood(record, row.foodId, locale);
        if (!food || !portionPreview(food, row.portion)) {
          throw fail('validation_error', { rows: 'invalid' });
        }
        return { ...row, food };
      });
      useAi(record, 'meal_correction', MEAL_DRAFT_LIMITS.correctionsPerDay);
      if (text.includes('[503]')) throw fail('ai_unavailable');
      const candidates = new Map<string, Food>();
      const reading = mockCorrectionReading(text, rows, (query) => {
        const [id] = searchFoods(searchIndex, query, locale, 1, customIndex(record));
        const food = id ? findFood(record, id, locale) : null;
        if (food) candidates.set(food.id, food);
        return food;
      });
      return mealCorrection(reading, rows, candidates);
    },

    getPlan: async (query) => {
      const { record } = await authenticateWithConsent();
      const { from, to } = parse(PlanQuerySchema, query);
      const invalid = checkPlanRange(from, to);
      if (invalid) throw fail('validation_error', invalid);
      return planOf(record, from, to);
    },

    savePlanMealChanges: async (body) => {
      const { user, record } = await authenticateWithConsent();
      const request = parse(PlanMealChangesRequestSchema, body);
      const { locale, upserts, deletes } = request;
      checkPlanDates(upserts, deletes);
      const containers = planContainerWrites(record, request, 'meal');
      const rows: PlannedMealItem[] = [];
      for (const [i, upsert] of upserts.entries()) {
        const food = upsert.kind === 'food' ? findFood(record, upsert.foodId, locale) : null;
        const row = plannedMealItemFromUpsert(upsert, food);
        if ('error' in row) {
          if (row.error === 'food_not_found') {
            throw fail('not_found', { [`upserts.${i}.foodId`]: 'not_found' });
          }
          throw row.error === 'portion_too_large'
            ? fail('validation_error', { [`upserts.${i}.portion.servings`]: 'too_big' })
            : fail('validation_error', { [`upserts.${i}.portion.servingId`]: 'not_found' });
        }
        rows.push(row);
      }
      const live = record.plannedMealItems.filter((r) => r.deletedAt === null);
      const over = overDayLimit(live, rows, deletes, PLAN_LIMITS.itemsPerDayMax);
      if (over >= 0) {
        throw fail('validation_error', { [`upserts.${over}.localDate`]: 'too_many_items' });
      }
      return {
        mealItems: writePlan(user.userId, record, 'plannedMealItems', rows, deletes, containers),
      };
    },

    savePlanWorkoutChanges: async (body) => {
      const { user, record } = await authenticateWithConsent();
      const request = parse(PlanWorkoutChangesRequestSchema, body);
      const { upserts, deletes } = request;
      checkPlanDates(upserts, deletes);
      const containers = planContainerWrites(record, request, 'training');
      const rows: PlannedWorkout[] = [];
      for (const [i, upsert] of upserts.entries()) {
        let row = plannedWorkoutFromUpsert(upsert);
        if (row.programSessionId !== null) {
          const owner = programSessionOwner(user.userId, row.programSessionId);
          if (owner === 'other') {
            throw fail('not_found', { [`upserts.${i}.programSessionId`]: 'not_found' });
          }
          // A session removed before a queued plan arrived: a free gym session with its name.
          if (owner === 'missing') row = { ...row, programSessionId: null };
        }
        if (row.repeatWorkoutId !== null) {
          const owner = ownerOf('workouts', user.userId, row.repeatWorkoutId);
          if (owner === 'other') {
            throw fail('not_found', { [`upserts.${i}.repeatWorkoutId`]: 'not_found' });
          }
          if (owner === 'missing') row = { ...row, repeatWorkoutId: null };
        }
        rows.push(row);
      }
      const live = record.plannedWorkouts.filter((r) => r.deletedAt === null);
      const over = overDayLimit(live, rows, deletes, PLAN_LIMITS.sessionsPerDayMax);
      if (over >= 0) {
        throw fail('validation_error', { [`upserts.${over}.localDate`]: 'too_many_sessions' });
      }
      return {
        workouts: writePlan(user.userId, record, 'plannedWorkouts', rows, deletes, containers),
      };
    },

    getReview: async (query) => {
      const { record } = await authenticateWithConsent();
      const { today } = parse(ReviewQuerySchema, query);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const profile = reviewableProfile(record);
      const flags = profile?.safetyFlags ?? [];
      const streak = loggingStreak({
        loggedDays: loggedDays(record, addDays(today, -7 * REVIEW_STREAK_WEEKS), today),
        today,
        flags,
      });
      const empty = { review: null, history: [], firstReviewOn: null, streak };
      if (!profile?.onboardingCompletedAt) return empty;
      const { weekStart, firstReviewOn } = reviewWeekToShow({
        today,
        onboardedOn: profile.onboardingCompletedAt.slice(0, 10),
        flags,
      });
      if (!weekStart) return { ...empty, firstReviewOn };

      // Only the last complete week, stored on its first read (no backfill), as the API.
      const stored = newestReviews(record, REVIEW_HISTORY + 1);
      let review = stored.find((r) => r.weekStart === weekStart) ?? null;
      if (!review) {
        const sunday = addDays(weekStart, 6);
        const inWeek = (day: string) => day >= weekStart && day <= sunday;
        const draft = weeklyReview({
          weekStart,
          today,
          profile,
          mealItems: live(record).filter(
            (i) => i.localDate >= addDays(weekStart, -7) && i.localDate <= sunday,
          ),
          workouts: liveWorkouts(record).filter((w) => inWeek(w.localDate)),
          weights: record.weights.filter(
            (w) => w.localDate >= addDays(weekStart, -14) && w.localDate <= today,
          ),
          checkins: record.checkins.filter((c) => c.deletedAt === null && inWeek(c.localDate)),
          targetsHistory: targetsHistoryInUse(
            record.targets.map((t) => ({ kcal: t.kcal, fromDate: t.validFrom.slice(0, 10) })),
            overridePeriod(record),
          ),
          calibratedOn: targetsChangedOn(
            record.calibratedAt?.slice(0, 10) ?? null,
            overridePeriod(record),
          ),
          targetsManaged: inUse(record).applied,
        });
        if (!draft) return empty;
        review = { ...draft, createdAt: now().toISOString(), decidedAt: null };
        record.weeklyReviews.push({ ...review });
        persist();
      }
      const history = stored.filter((r) => r.weekStart < weekStart).slice(0, REVIEW_HISTORY);
      return { review, history, firstReviewOn: null, streak };
    },

    getInsights: async (query) => {
      const { record } = await authenticateWithConsent();
      const { today } = parse(WeeklyInsightsQuerySchema, query);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const none = { insights: null, history: [], textsAvailable: false };
      const profile = reviewableProfile(record);
      if (!profile?.onboardingCompletedAt || !insightsOffered(profile.safetyFlags)) return none;
      const { weekStart } = reviewWeekToShow({
        today,
        onboardedOn: profile.onboardingCompletedAt.slice(0, 10),
        flags: profile.safetyFlags,
      });
      if (!weekStart) return none;

      const before = record.weeklyInsights.filter((i) => i.weekStart < weekStart).reverse();
      let stored = record.weeklyInsights.find((i) => i.weekStart === weekStart);
      if (!stored) {
        const repeatFrom = addDays(weekStart, -7 * INSIGHT_RULES.repeatWeeks);
        const scopes = record.proLinks.flatMap((l) => (l.status === 'active' ? l.scopes : []));
        const draft = weeklyInsights({
          weekStart,
          profile,
          mealItems: live(record),
          workouts: liveWorkouts(record),
          checkins: checkinsOf(record, insightsFrom(weekStart), addDays(weekStart, 6)),
          plannedWorkouts: record.plannedWorkouts.filter((w) => w.deletedAt === null),
          targets: inUse(record).targets,
          managed: {
            nutrition: scopes.includes('nutrition'),
            training: scopes.includes('training'),
          },
          recentKinds: before
            .filter((i) => i.weekStart >= repeatFrom)
            .flatMap((i) => i.patterns.map((p) => p.kind)),
        });
        if (!draft) return none;
        stored = { ...draft, texts: null, createdAt: now().toISOString(), aiCalls: 0 };
        record.weeklyInsights.push(stored);
        persist();
      }
      return {
        insights: insightsView(stored),
        history: before.slice(0, INSIGHT_RULES.historyWeeks).map(insightsView),
        textsAvailable:
          stored.patterns.length > 0 &&
          stored.aiCalls < INSIGHT_AI_LIMITS.callsPerWeek &&
          insightAllowance(record).remaining > 0,
      };
    },

    getChallenges: async (query) => {
      const { record } = await authenticateWithConsent();
      const { today } = parse(ChallengesQuerySchema, query);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      return challengesOf(record, today);
    },

    chooseChallenge: async (week, body) => {
      const { record } = await authenticateWithConsent();
      const { weekStart } = parse(ChallengeWeekParamSchema, { weekStart: week });
      const { kind, today } = parse(ChooseChallengeRequestSchema, body);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      if (weekStartOf(weekStart) !== weekStart || weekStart > today) {
        throw fail('validation_error', { weekStart: 'not_monday' });
      }
      const { week: current } = challengesOf(record, today);
      if (current?.weekStart !== weekStart) throw fail('not_found');
      const available = kind === null || current.offers.some((o) => o.kind === kind && o.available);
      if (current.completedOn !== null || !available) throw fail('challenge_not_available');
      record.challengeWeeks.find((w) => w.weekStart === weekStart)!.chosenKind = kind;
      persist();
      return challengesOf(record, today);
    },

    markChallengesSeen: async (body) => {
      const { record } = await authenticateWithConsent();
      const seen = parse(ChallengesSeenRequestSchema, body);
      for (const week of record.challengeWeeks) {
        if (seen.challenges.includes(week.weekStart)) week.seen = true;
      }
      for (const achievement of record.achievements) {
        if (seen.achievements.includes(achievement.code)) achievement.seen = true;
      }
      persist();
    },

    setChallengesSettings: async (body) => {
      const { record } = await authenticateWithConsent();
      const { enabled } = parse(ChallengesSettingsSchema, body);
      if (!record.profile) throw fail('validation_error', { profile: 'required' });
      record.challengesEnabled = enabled;
      persist();
      return { enabled };
    },

    // Fixed words in place of Claude, through the same checks (spec 035 AC7 to AC10).
    writeInsightTexts: async (week, body) => {
      const { record } = await authenticateWithConsent();
      const { weekStart } = parse(InsightWeekParamSchema, { weekStart: week });
      const { locale } = parse(InsightTextsRequestSchema, body);
      if (weekStartOf(weekStart) !== weekStart) {
        throw fail('validation_error', { weekStart: 'not_monday' });
      }
      const allowance = insightAllowance(record);
      if (allowance.cap === 0) throw fail('not_entitled');
      const { profile } = record;
      const stored = record.weeklyInsights.at(-1);
      if (!profile || !insightsOffered(profile.safetyFlags) || stored?.weekStart !== weekStart) {
        throw fail('not_found');
      }
      if (stored.patterns.length === 0 || stored.texts?.locale === locale) {
        return insightsView(stored);
      }
      if (allowance.remaining === 0) throw fail('ai_cap_reached');
      if (stored.aiCalls >= INSIGHT_AI_LIMITS.callsPerWeek) return insightsView(stored);
      stored.aiCalls++;
      record.aiUsage.push({
        feature: 'weekly_insights',
        model: 'claude-haiku-5-5',
        inputTokens: 3000,
        outputTokens: 800,
        createdAt: now().toISOString(),
      });
      persist();
      const { delayMs, fail: fails } = readMockInsightSettings(storage?.getItem(MOCK_INSIGHTS_KEY));
      if (delayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      if (fails) return insightsView(stored);
      const flags = profile.safetyFlags;
      const slice = insightsSlice({
        profile,
        patterns: stored.patterns,
        // The app's own wording lives in @pt/i18n; the mock needs only its values
        factOf: (pattern) => Object.values(insightWords(pattern, locale).values).join(' · '),
        locale,
        today: now().toISOString().slice(0, 10),
      });
      stored.texts = insightTextsFromAi(mockInsightsAnswer(slice), {
        slice,
        flags,
        prefs: record.dietaryPrefs,
      }).texts;
      persist();
      return insightsView(stored);
    },

    decideReview: async (week, body) => {
      const { record } = await authenticateWithConsent();
      const { weekStart } = parse(ReviewWeekParamSchema, { weekStart: week });
      const request = parse(ReviewDecisionRequestSchema, body);
      if (weekStartOf(weekStart) !== weekStart) {
        throw fail('validation_error', { weekStart: 'not_monday' });
      }
      const invalid = checkClientDates({ today: request.today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const profile = reviewableProfile(record);
      if (!profile) throw fail('validation_error', { profile: 'required' });
      const review = record.weeklyReviews.find((r) => r.weekStart === weekStart);
      if (!review) throw fail('not_found');
      if (review.status !== 'proposed' || !review.proposal) throw fail('review_decided');

      // "Aplicar" checks the bound and the protected profiles again at the tap (domain review).
      let calibration: {
        kcal: number;
        evaluation: ReturnType<typeof evaluateWithCalibration>;
      } | null = null;
      if (request.decision === 'accept') {
        // Under the nutritionist's targets the review changes no calories (spec 022 D38).
        if (inUse(record).applied) throw fail('review_stale');
        const { kcalDelta } = review.proposal;
        const stored = profile.energyCalibrationKcal;
        const base = blocksDecrease(profile.safetyFlags) ? Math.max(0, stored) : stored;
        const next = applyCalibration(base, kcalDelta);
        if (next === null) throw fail('review_stale');
        const evaluation = evaluateWithCalibration(record, profile, next, request.today);
        if (kcalDelta < 0 && blocksDecrease(evaluation.flags)) throw fail('review_stale');
        calibration = { kcal: next, evaluation };
      }
      // Only the latest review can be decided (AC6).
      if (record.weeklyReviews.some((r) => r.weekStart > weekStart)) throw fail('review_stale');

      const decided: WeeklyReview = {
        ...review,
        status: request.decision === 'accept' ? 'accepted' : 'rejected',
        decidedAt: now().toISOString(),
      };
      record.weeklyReviews = record.weeklyReviews.map((r) =>
        r.weekStart === weekStart ? decided : r,
      );
      if (calibration) writeCalibration(record, calibration.kcal, calibration.evaluation);
      persist();
      return { review: { ...decided }, targets: inUse(record).targets };
    },

    resetCalibration: async (query) => {
      const { record } = await authenticateWithConsent();
      const { today } = parse(ReviewQuerySchema, query);
      const invalid = checkClientDates({ today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const profile = reviewableProfile(record);
      if (!profile) throw fail('validation_error', { profile: 'required' });
      writeCalibration(record, 0, evaluateWithCalibration(record, profile, 0, today));
      persist();
      return { targets: inUse(record).targets };
    },

    liftSoftStop: async (body) => {
      const { user, record } = await authenticateWithConsent();
      const request = parse(SoftStopLiftRequestSchema, body);
      const invalid = checkClientDates({ today: request.today }, now());
      if (invalid) throw fail('validation_error', invalid);
      const { profile } = record;
      if (!profile) throw fail('validation_error', { profile: 'required' });
      // As the API's `liftSoftStop` (spec 017 AC6, AC7): the path open now, with the server's clock.
      const status = softStopStatus(record.safetyEvents, profile.safetyFlags, now());
      const change = canLiftSoftStop(status, request.kind)
        ? profileWithoutEdSoftStop(profile, currentTargets(record), request.today, record.weights)
        : null;
      if (!change) throw fail('soft_stop_locked');
      const at = now().toISOString();
      record.profile = {
        ...profile,
        goal: change.goal,
        requestedGoal: change.requestedGoal,
        safetyFlags: change.safetyFlags,
        energyCalibrationKcal: change.energyCalibrationKcal ?? profile.energyCalibrationKcal,
      };
      if (change.energyCalibrationKcal !== undefined) record.calibratedAt = at;
      if ('targets' in change) {
        for (const row of record.targets) if (row.validTo === null) row.validTo = at;
        if (change.targets)
          record.targets.push({ ...change.targets, validFrom: at, validTo: null });
      }
      recordSafetyEvent(
        record,
        { action: 'lifted', source: request.kind === 'undo' ? 'undo' : 'user' },
        at,
      );
      persist();
      return toMe(user.userId, record);
    },

    appleAuthorization: async (body) => {
      // The mock has no Apple: the code is checked, never stored (spec 018 AC11).
      await authenticate();
      parse(AppleAuthorizationRequestSchema, body);
    },

    // Works after the invite is removed: the person can always take their data (spec 018 AC7).
    exportData: async () => {
      const { user, record } = await authenticate('or-removed');
      return {
        exportedAt: now().toISOString(),
        userId: user.userId,
        email: record.email,
        profile: record.profile,
        dietaryPrefs: record.dietaryPrefs,
        targets: record.targets,
        weights: record.weights,
        mealItems: live(record),
        customFoods: record.customFoods,
        recipeIngredients: Object.entries(record.recipeIngredients).flatMap(([recipeId, list]) =>
          list.map((ingredient) => ({ ...ingredient, recipeId })),
        ),
        // The store's id of an imported workout (spec 027 AC18).
        workouts: record.workouts
          .filter((w) => !w.deleted)
          .map((w) => ({ ...withoutDeleted(w), externalId: w.externalId ?? null }))
          .sort(newestWorkoutFirst)
          .reverse(),
        // Deleted ones too, with `deletedAt`: the tombstone is still data we hold (spec 009 AC25).
        customExercises: record.customExercises.map((e) => ({
          ...e.exercise,
          deletedAt: e.deletedAt,
        })),
        // Deleted ones too, with `deletedAt` (spec 010 AC24).
        programs: record.programs,
        // Deleted ones too, with `deletedAt` (spec 011 AC16).
        checkins: [...record.checkins].sort((a, b) => a.localDate.localeCompare(b.localDate)),
        healthMetrics: healthMetricsOf(record),
        favouriteFoods: record.favourites.map((f) => ({
          foodId: f.foodId,
          key: catalogById.get(f.foodId)?.key ?? MOCK_DISH_FOODS.get(f.foodId)?.es.key ?? '',
          createdAt: f.createdAt,
        })),
        // Deleted ones too, with `deletedAt` (spec 013 AC25).
        plan: {
          mealItems: [...record.plannedMealItems].sort(plannedItemOrder),
          workouts: [...record.plannedWorkouts].sort(plannedSessionOrder),
          containers: [...record.planContainers].sort((a, b) =>
            a.fromDate.localeCompare(b.fromDate),
          ),
        },
        // With their numbers and decisions (spec 014 AC16).
        weeklyReviews: newestReviews(record, record.weeklyReviews.length).reverse(),
        trainingAdaptations: record.trainingAdaptations.map(({ before: _, ...a }) => a),
        weeklyInsights: record.weeklyInsights.map(insightsView),
        ...exportMockChallenges(record),
        // The raises and lifts of the soft stop, never with any text (spec 017 AC10).
        safetyEvents: record.safetyEvents,
        // The water counter (spec 023 AC13).
        waterEntries: [...record.waterEntries].sort(
          (a, b) => a.localDate.localeCompare(b.localDate) || a.drankAt.localeCompare(b.drankAt),
        ),
        waterDays: [...record.waterDays].sort((a, b) => a.localDate.localeCompare(b.localDate)),
        waterTargetMl: record.waterTargetMl,
        // The photos of the meals (spec 043 AC14).
        mealPhotos: record.mealPhotos.map((p) => mockPhotoView(p, now())),
        keepMealPhotos: record.keepMealPhotos,
        // The comparison setting (spec 024 AC14).
        strengthComparison: record.profile ? record.strengthComparison : null,
        // The community (spec 026 AC16).
        community: community.exportOf(record),
        // Both sides of the professional data, no client health data (spec 022 AC19).
        professionals: pro.exportOf(user.userId, record),
        consents: record.consents,
        ...exportMockMemories(record),
        pushDevices: record.pushDevices.map(({ token: _, ...device }) => device),
        aiJobs: exportMockJobs(record),
        aiUsage: record.aiUsage,
      };
    },

    // Works without an invite, and takes the invite with it (spec 018 AC7, AC9).
    deleteAccount: async () => {
      const { user } = await authenticate('off');
      // The links where the user was the professional go with the account (spec 022 AC20).
      pro.deleteUser(user.userId);
      delete db[user.userId];
      persist();
      const invites = readInvites();
      if (invites) {
        const email = user.email.trim().toLowerCase();
        storage?.setItem(
          MOCK_BETA_KEY,
          JSON.stringify({ invites: invites.filter((invited) => invited !== email) }),
        );
      }
    },
  };
  return withCapRefusal(client, onCapRefusal);
}

/**
 * Calls `onCapRefusal` on every 403 `not_entitled` and 429 `ai_cap_reached`, as the real client does in
 * `send` (spec 028 AC10).
 */
function withCapRefusal(client: ApiClient, onCapRefusal: (() => void) | undefined): ApiClient {
  if (!onCapRefusal) return client;
  const wrapped: Record<string, unknown> = {};
  for (const [name, method] of Object.entries(client)) {
    wrapped[name] = (...args: unknown[]) => {
      const result: unknown = (method as (...a: unknown[]) => unknown)(...args);
      if (!(result instanceof Promise)) return result;
      return result.catch((error: unknown) => {
        if (isCapRefusal(error)) onCapRefusal();
        throw error;
      });
    };
  }
  return wrapped as ApiClient;
}
