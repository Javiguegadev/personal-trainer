import { z } from 'zod';
import { CONSENT_VERSION } from './consent-version';
import { ExportedCheckinSchema } from './checkin';
import { HealthMetricsResponseSchema } from './health-import';
import { CommunityExportSchema } from './community';
import { DietaryPrefsSchema, ProfileSchema, StoredTargetsSchema } from './profile';
import { WeightEntrySchema } from './weight';
import { FoodSchema, MealItemSchema, RecipeIngredientSchema } from './food';
import { ExerciseSchema, ExportedWorkoutSchema, ProgramSchema } from './training';
import { MealPhotoSchema } from './meal-photos';
import { ExportedPlanSchema } from './plan';
import { ExportedAiJobSchema } from './ai-jobs';
import { ExportedMemorySchema } from './memory';
import { WeeklyReviewSchema } from './review';
import { ExportedWeeklyChallengeSchema, UserAchievementSchema } from './challenges';
import { WeeklyInsightsSchema } from './insights';
import { SafetyEventSchema } from './safety';
import { ExportedTrainingAdaptationSchema } from './training-adaptation';
import { ExportedPushDeviceSchema } from './notifications';
import { ProfessionalExportSchema } from './professional';
import { StrengthComparisonSchema } from './strength';
import { ExportedWaterEntrySchema, WaterDaySchema } from './water';

export { CONSENT_VERSION };

export const ConsentKindSchema = z.enum(['health_data']);
export type ConsentKind = z.infer<typeof ConsentKindSchema>;

export const ConsentRequestSchema = z.object({
  kind: ConsentKindSchema,
  /**
   * The version of the text the app showed. Only the current one is accepted: the API answers any
   * other with 409 `consent_outdated`, so an app older than the API asks the person to update it
   * instead of showing a form error they cannot fix.
   */
  version: z.string().min(1).max(40),
});
export type ConsentRequest = z.infer<typeof ConsentRequestSchema>;

const datetime = z.iso.datetime({ offset: true });

export const ExportResponseSchema = z.object({
  exportedAt: datetime,
  userId: z.uuid(),
  email: z.string().nullable(),
  profile: ProfileSchema.nullable(),
  dietaryPrefs: DietaryPrefsSchema.nullable(),
  targets: z.array(StoredTargetsSchema.extend({ validTo: datetime.nullable() })),
  /** The weight log, oldest first (spec 003 AC26). */
  weights: z.array(WeightEntrySchema),
  /** The food log, oldest first (spec 005 AC23). */
  mealItems: z.array(MealItemSchema),
  /** The photos kept with the meals, with links that work for 24 hours, and the switch (spec 043 AC14). */
  mealPhotos: z.array(MealPhotoSchema),
  keepMealPhotos: z.boolean(),
  /** Starred foods (spec 005 AC23). */
  favouriteFoods: z.array(z.object({ foodId: z.uuid(), key: z.string(), createdAt: datetime })),
  /** The foods the user created, recipes included, in Spanish (spec 006 AC22, spec 020 AC19). */
  customFoods: z.array(FoodSchema),
  /** The ingredients of the user's recipes (spec 020 AC19). */
  recipeIngredients: z.array(RecipeIngredientSchema.extend({ recipeId: z.uuid() })),
  /**
   * The training log with its sets, oldest first (spec 009 AC25); an imported workout carries its
   * platform, the app that recorded it and its id in the store (spec 027 AC18).
   */
  workouts: z.array(ExportedWorkoutSchema),
  /** The exercises the user created, deleted ones included with their date (spec 009 AC25). */
  customExercises: z.array(ExerciseSchema.extend({ deletedAt: datetime.nullable() })),
  /** The user's routines, deleted ones included with their date (spec 010 AC24). */
  programs: z.array(ProgramSchema.extend({ deletedAt: datetime.nullable() })),
  /** The daily check-ins, oldest first, deleted ones included with their date (spec 011 AC16). */
  checkins: z.array(ExportedCheckinSchema),
  /** The nights, heart values and distances read from the phone's health app (spec 040 AC18). */
  healthMetrics: HealthMetricsResponseSchema,
  /** The planned meals and sessions, deleted ones included with their date (spec 013 AC25). */
  plan: ExportedPlanSchema,
  /** The weekly reviews with their numbers and decisions, oldest first (spec 014 AC16). */
  weeklyReviews: z.array(WeeklyReviewSchema),
  /** The weekly training proposals with their numbers and decisions, oldest first (spec 031 AC18). */
  trainingAdaptations: z.array(ExportedTrainingAdaptationSchema),
  /** The weekly insights with their numbers and texts, oldest first (spec 035 AC16). */
  weeklyInsights: z.array(WeeklyInsightsSchema),
  /** The weekly challenges, the achievements and "Retos y logros" (spec 036 AC18). */
  weeklyChallenges: z.array(ExportedWeeklyChallengeSchema),
  achievements: z.array(UserAchievementSchema),
  challengesEnabled: z.boolean(),
  /** When the numbers-hidden mode was raised and lifted, oldest first (spec 017 AC10). */
  safetyEvents: z.array(SafetyEventSchema),
  /** The water counter, deleted entries included with their date (spec 023 AC13). */
  waterEntries: z.array(ExportedWaterEntrySchema),
  /** The days with the hot-day chip, on or off (spec 023 AC13). */
  waterDays: z.array(WaterDaySchema),
  /** The user's own water target in ml; null means the computed one (spec 023 AC13). */
  waterTargetMl: z.number().int().nullable(),
  /** "Comparaciones con otros usuarios" and the group chosen (spec 024 AC14); null without a profile. */
  strengthComparison: StrengthComparisonSchema.nullable(),
  /** The alias, the publications, the stars given and the reports made (spec 026 AC16). */
  community: CommunityExportSchema,
  /** The professional side and the links, as a client and as a professional (spec 022 AC19). */
  professionals: ProfessionalExportSchema,
  consents: z.array(
    z.object({
      kind: ConsentKindSchema,
      version: z.string(),
      grantedAt: datetime,
      revokedAt: datetime.nullable(),
    }),
  ),
  /** What the AI remembers, waiting and dismissed ones included (spec 032 AC18). */
  memories: z.array(ExportedMemorySchema),
  /** "Usar lo que recuerdo" (spec 032 AC12). */
  memoryEnabled: z.boolean(),
  /** The phones that get notices, without their token (spec 034 AC17). */
  pushDevices: z.array(ExportedPushDeviceSchema),
  /** The AI jobs of the last 30 days: what was asked, what the model saw and the result (spec 028 AC18). */
  aiJobs: z.array(ExportedAiJobSchema),
  aiUsage: z.array(
    z.object({
      feature: z.string(),
      model: z.string(),
      inputTokens: z.number().int(),
      outputTokens: z.number().int(),
      createdAt: datetime,
    }),
  ),
});
export type ExportResponse = z.infer<typeof ExportResponseSchema>;
