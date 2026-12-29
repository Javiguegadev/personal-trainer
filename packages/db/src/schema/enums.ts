import {
  ActivityKindSchema,
  BodyAreaSchema,
  CheckinSourceSchema,
  CommunityStatusSchema,
  ConsentKindSchema,
  FoodInputMethodSchema,
  FoodOriginSchema,
  DietTypeSchema,
  DietOriginSchema,
  DishVariantSchema,
  EquipmentAccessSchema,
  EquipmentSchema,
  ExerciseCategorySchema,
  ExerciseOriginSchema,
  ExerciseTrackingSchema,
  GoalSchema,
  IntensitySchema,
  JobActivitySchema,
  LocaleSchema,
  MealTypeSchema,
  MemoryCategorySchema,
  MemorySourceSchema,
  MemoryStatusSchema,
  MuscleGroupSchema,
  ProgramOriginSchema,
  QuantityUnitSchema,
  ReviewStatusSchema,
  SexSchema,
  StressLevelSchema,
  TrainingExperienceSchema,
  TrainingFocusSchema,
  UnitsSchema,
  ActivityTypeSchema,
  WorkoutInputMethodSchema,
  WorkoutKindSchema,
  WorkPatternSchema,
  WorkShiftSchema,
  ProLinkStatusSchema,
  ProposalKindSchema,
  ProposalStatusSchema,
  ProStatusSchema,
  PushPlatformSchema,
  ReportReasonSchema,
  ReportResolutionSchema,
  HealthPlatformSchema,
  HrvMethodSchema,
  AiJobStatusSchema,
  PlanContainerKindSchema,
  PlannedOriginSchema,
} from '@pt/contracts';
import { pgEnum } from 'drizzle-orm/pg-core';

/** Zod 4 types `.options` as an array; pgEnum needs a non-empty tuple. Zod enums are never empty. */
function values<T extends string>(schema: { options: readonly T[] }): [T, ...T[]] {
  return schema.options as unknown as [T, ...T[]];
}

// Enum values come from @pt/contracts so the DB and the API can never drift apart.
export const sexEnum = pgEnum('sex', values(SexSchema));
export const jobActivityEnum = pgEnum('job_activity', values(JobActivitySchema));
export const activityKindEnum = pgEnum('activity_kind', values(ActivityKindSchema));
export const intensityEnum = pgEnum('intensity', values(IntensitySchema));
export const goalEnum = pgEnum('goal', values(GoalSchema));
export const trainingFocusEnum = pgEnum('training_focus', values(TrainingFocusSchema));
export const dietTypeEnum = pgEnum('diet_type', values(DietTypeSchema));
export const unitsEnum = pgEnum('units', values(UnitsSchema));
export const localeEnum = pgEnum('locale', values(LocaleSchema));
export const consentKindEnum = pgEnum('consent_kind', values(ConsentKindSchema));
export const mealTypeEnum = pgEnum('meal_type', values(MealTypeSchema));
export const foodInputMethodEnum = pgEnum('food_input_method', values(FoodInputMethodSchema));
export const quantityUnitEnum = pgEnum('quantity_unit', values(QuantityUnitSchema));
export const foodOriginEnum = pgEnum('food_origin', values(FoodOriginSchema));
export const exerciseOriginEnum = pgEnum('exercise_origin', values(ExerciseOriginSchema));
export const exerciseTrackingEnum = pgEnum('exercise_tracking', values(ExerciseTrackingSchema));
export const exerciseCategoryEnum = pgEnum('exercise_category', values(ExerciseCategorySchema));
export const muscleGroupEnum = pgEnum('muscle_group', values(MuscleGroupSchema));
export const equipmentEnum = pgEnum('equipment', values(EquipmentSchema));
export const workoutKindEnum = pgEnum('workout_kind', values(WorkoutKindSchema));
export const activityTypeEnum = pgEnum('activity_type', values(ActivityTypeSchema));
export const workoutInputMethodEnum = pgEnum(
  'workout_input_method',
  values(WorkoutInputMethodSchema),
);
export const workPatternEnum = pgEnum('work_pattern', values(WorkPatternSchema));
export const trainingExperienceEnum = pgEnum(
  'training_experience',
  values(TrainingExperienceSchema),
);
export const equipmentAccessEnum = pgEnum('equipment_access', values(EquipmentAccessSchema));
export const programOriginEnum = pgEnum('program_origin', values(ProgramOriginSchema));
/** The body areas an exercise loads and an injury screen names (spec 030). */
export const bodyAreaEnum = pgEnum('body_area', values(BodyAreaSchema));
export const stressLevelEnum = pgEnum('stress_level', values(StressLevelSchema));
export const workShiftEnum = pgEnum('work_shift', values(WorkShiftSchema));
export const checkinSourceEnum = pgEnum('checkin_source', values(CheckinSourceSchema));
export const reviewStatusEnum = pgEnum('review_status', values(ReviewStatusSchema));
/** Professional accounts (spec 022). */
export const proStatusEnum = pgEnum('pro_status', values(ProStatusSchema));
export const proLinkStatusEnum = pgEnum('pro_link_status', values(ProLinkStatusSchema));
/** A professional's proposals (spec 022 part b). */
export const proProposalKindEnum = pgEnum('pro_proposal_kind', values(ProposalKindSchema));
export const proProposalStatusEnum = pgEnum('pro_proposal_status', values(ProposalStatusSchema));
/** Meal plans (spec 025): the versions of a dish by goal, and where a dish ingredient comes from. */
export const dishVariantEnum = pgEnum('dish_variant', values(DishVariantSchema));
export const dietOriginEnum = pgEnum('diet_origin', values(DietOriginSchema));
/** Community recipes (spec 026): the moderation state, a report's reason and how it was resolved. */
export const communityStatusEnum = pgEnum('community_status', values(CommunityStatusSchema));
export const reportReasonEnum = pgEnum('report_reason', values(ReportReasonSchema));
export const reportResolutionEnum = pgEnum('report_resolution', values(ReportResolutionSchema));
/** The health import (spec 027): the platform store an imported workout was read from. */
export const healthPlatformEnum = pgEnum('health_platform', values(HealthPlatformSchema));
/** How a heart rate variability was measured (spec 040). */
export const hrvMethodEnum = pgEnum('hrv_method', values(HrvMethodSchema));
/** AI jobs (spec 028, ADR 009): where a job is. */
export const aiJobStatusEnum = pgEnum('ai_job_status', values(AiJobStatusSchema));
/** The AI's memory (spec 032): what a memory is about, where it came from and its state. */
export const memoryCategoryEnum = pgEnum('memory_category', values(MemoryCategorySchema));
export const memorySourceEnum = pgEnum('memory_source', values(MemorySourceSchema));
export const memoryStatusEnum = pgEnum('memory_status', values(MemoryStatusSchema));
/** The plan container (spec 028): what it holds, and where a planned row came from. */
export const planContainerKindEnum = pgEnum('plan_kind', values(PlanContainerKindSchema));
export const plannedOriginEnum = pgEnum('planned_origin', values(PlannedOriginSchema));
/** Notifications (spec 034): the phone a push goes to. */
export const pushPlatformEnum = pgEnum('push_platform', values(PushPlatformSchema));
