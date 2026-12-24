import {
  ASSISTANT_CONTEXT_VERSION,
  ASSISTANT_LIMITS,
  type AssistantContext,
  type AssistantLimit,
  type DailyCheckin,
  type DietaryPrefs,
  type Locale,
  type MealItem,
  type MemoryNote,
  type PlannedActivity,
  type PlannedWorkout,
  type Profile,
  type Program,
  type ProgramSession,
  type SafetyFlag,
  type Targets,
  type TargetsBreakdown,
  type Units,
  type WeeklyReview,
  type Workout,
} from '@pt/contracts';
import {
  dayReadiness,
  readinessPlanSession,
  sessionCut,
  withTodayPlan,
  type ReadinessPlan,
} from '../checkin/readiness';
import { computeAge, isoWeekday } from '../dates';
import { dailyTotals } from '../food/nutrition';
import { memoriesFor } from '../memory/screen';
import { pendingPlannedWorkouts, resolvePlannedSession, sortPlannedSessions } from '../plan/status';
import { nextProgramSession } from '../training/program';
import { routineDueOn } from '../training/routine';
import { kgToLb, roundTo } from '../units';
import { typicalDay } from '../week/typical';
import { isWeightTrendHidden, weightTrend, type WeightPoint } from '../weight/trend';

// ── Today's training ───────────────────────────────────────────────────────────────────────────────

/** One thing planned or next for today, as the assistant's slice names it. */
export interface TodayTrainingItem {
  kind: 'routine_session' | 'activity';
  name: string;
  minutes: number | null;
  exercises: number | null;
  sets: number | null;
}

export interface TodayTraining {
  /** What is planned or next today, in order, without repeats. */
  items: TodayTrainingItem[];
  /** The same plan as the readiness line reads it (spec 011 AC9, spec 013 AC15). */
  readinessPlan: ReadinessPlan;
}

export interface TodayTrainingInput {
  today: string;
  /** The profile's activities with their days (`days` defaults to none). */
  activities: readonly PlannedActivity[];
  program: Pick<Program, 'sessions'> | null;
  /** The recent workouts: the rotation reads the latest routine session (spec 010 AC19). */
  workouts: readonly Pick<
    Workout,
    'programSessionId' | 'localDate' | 'startedAt' | 'plannedWorkoutId'
  >[];
  /** The weekly planner's sessions (spec 013); only today's are read. */
  planned: readonly PlannedWorkout[];
}

function routineItem(session: ProgramSession, minutes: number | null): TodayTrainingItem {
  const { exercises } = readinessPlanSession(session);
  return {
    kind: 'routine_session',
    name: session.name,
    minutes,
    exercises: exercises.length,
    sets: exercises.reduce((sum, e) => sum + e.sets, 0),
  };
}

const activityItem = (name: string, minutes: number | null): TodayTrainingItem => ({
  kind: 'activity',
  name,
  minutes,
  exercises: null,
  sets: null,
});

/**
 * Today's training (spec 010 AC17, spec 013 AC15): the routine session due today (the one "Empezar"
 * starts) and the activities of today's weekday; on a day with planned sessions, the pending planned
 * ones instead. Shared by Today's readiness line and the assistant's slice, so both read the same plan.
 */
export function todayTraining(input: TodayTrainingInput): TodayTraining {
  const { today, activities, program, workouts, planned } = input;
  const weekday = isoWeekday(today);
  const next =
    program && routineDueOn(activities, weekday) ? nextProgramSession(program, workouts) : null;
  const slots = typicalDay({ workBlocks: [], plannedActivities: activities }, weekday).training;
  const base: ReadinessPlan['activities'][number][] = slots.map((slot) => ({
    isMatch: slot.isMatch,
  }));
  // A gym activity without days may fall on any day (spec 010 AC17): without a routine it still counts
  // as today's training.
  const undatedGym = activities.find((a) => a.kind === 'strength' && a.days.length === 0);
  const addsUndatedGym =
    !next && undatedGym !== undefined && !slots.some((s) => s.kind === 'strength');
  if (addsUndatedGym) base.push({ isMatch: false });

  const readinessPlan = withTodayPlan(
    { session: next ? readinessPlanSession(next) : null, activities: base },
    { today, planned, workouts, program },
  );

  const ofToday = planned.filter((p) => p.localDate === today);
  let items: TodayTrainingItem[];
  if (ofToday.length > 0) {
    items = sortPlannedSessions(pendingPlannedWorkouts(ofToday, workouts)).map((p) => {
      const start = resolvePlannedSession(p, program);
      return start.type === 'program'
        ? routineItem(start.session, p.minutes)
        : activityItem(p.name ?? p.activity ?? p.kind, p.minutes);
    });
  } else {
    items = [
      ...(next ? [routineItem(next, null)] : []),
      // The routine session already stands for today's gym slot.
      ...slots
        .filter((slot) => !(next && slot.kind === 'strength'))
        .map((slot) => activityItem(slot.label ?? slot.kind, slot.minutes)),
      ...(addsUndatedGym
        ? [activityItem(undatedGym.label ?? undatedGym.kind, undatedGym.minutesPerSession)]
        : []),
    ];
  }
  return { items, readinessPlan };
}

// ── The context slice (AC5, AC14, AC20) ────────────────────────────────────────────────────────────

export interface AssistantContextInput {
  /** The user's local date. */
  today: string;
  /** The request's locale. */
  locale: Locale;
  /** The stored profile (its `goal` is the applied goal; `weightKg` the latest weight). */
  profile: Profile;
  dietaryPrefs: DietaryPrefs | null;
  /** The current targets, or null without numeric targets. */
  targets: Targets | null;
  /** The numbers behind them (recomputed from the stored profile), or null. */
  breakdown: TargetsBreakdown | null;
  /** Today's live meal items. */
  mealItems: readonly Pick<MealItem, 'mealType' | 'nutrients'>[];
  training: TodayTraining;
  /** Today's logged workouts. */
  workouts: readonly Pick<Workout, 'name' | 'activity' | 'kind' | 'minutes'>[];
  /** Today's check-in, or null. */
  checkin: Pick<DailyCheckin, 'sleepMinutes' | 'stress'> | null;
  /** `usualSleep` of spec 011, or null. */
  usualSleepMinutes: number | null;
  /** The latest weekly review (spec 014), or null. */
  review: Pick<WeeklyReview, 'weekStart' | 'status' | 'reasons' | 'proposal' | 'summary'> | null;
  /** The weight log of at least the last 14 days. */
  weights: readonly WeightPoint[];
  /** The active memories (spec 032); none when the switch is off. */
  memories?: readonly MemoryNote[];
}

type DisplayWeight = { value: number; unit: 'kg' | 'lb' };

/** A weight as the app shows it: one decimal, in the user's units. */
export function assistantWeight(kg: number, units: Units): DisplayWeight {
  return units === 'metric'
    ? { value: roundTo(kg, 1), unit: 'kg' }
    : { value: roundTo(kgToLb(kg), 1), unit: 'lb' };
}

const LIMIT_FLAGS: readonly [AssistantLimit, readonly SafetyFlag[]][] = [
  ['numbers_hidden', ['ed_soft_stop']],
  ['pregnancy', ['pregnancy']],
  ['minor', ['teen_limited']],
  ['low_bmi', ['low_bmi', 'low_target_bmi']],
  ['medical_condition', ['medical_condition']],
  ['calorie_floor', ['calorie_floor']],
  ['high_training_load', ['high_training_load']],
];

/** What limits the answers for these flags (AC14). */
export function assistantLimits(
  flags: readonly SafetyFlag[],
  targets: Pick<Targets, 'clampedReason'> | null = null,
): AssistantLimit[] {
  return LIMIT_FLAGS.filter(
    ([limit, from]) =>
      from.some((flag) => flags.includes(flag)) ||
      (limit === 'calorie_floor' && targets?.clampedReason === 'calorie_floor'),
  ).map(([limit]) => limit);
}

const ints = (n: {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number | null;
}) => ({
  kcal: Math.round(n.kcal),
  proteinG: Math.round(n.proteinG),
  carbsG: Math.round(n.carbsG),
  fatG: Math.round(n.fatG),
  fiberG: Math.round(n.fiberG ?? 0),
});

/**
 * The one context slice the assistant answers from (`ASSISTANT_CONTEXT_VERSION`), built on the server from the
 * stored data (AC5): never a number from the app. It holds only what AC20 lists: no name, email, birth
 * date, injury text or other days' logs. With `ed_soft_stop` it has no energy, macro or weight number
 * (AC14); with pregnancy, no targets.
 */
export function assistantContext(input: AssistantContextInput): AssistantContext {
  const profile = input.profile;
  const units = profile.units;
  const flags = profile.safetyFlags;
  const limits = assistantLimits(flags, input.targets);
  const hidden = limits.includes('numbers_hidden');
  const noTargets = hidden || limits.includes('pregnancy');
  const weight = (kg: number) => assistantWeight(kg, units);

  const targets =
    noTargets || input.targets === null
      ? null
      : {
          ...ints(input.targets),
          clampedReason: input.targets.clampedReason,
          breakdown:
            input.breakdown === null
              ? null
              : {
                  bmrKcal: input.breakdown.bmrKcal,
                  jobFactor: input.breakdown.jobFactor,
                  trainingFactor: input.breakdown.trainingFactor,
                  activityFactor: input.breakdown.activityFactor,
                  calibrationKcal: input.breakdown.calibrationKcal,
                  tdeeKcal: input.breakdown.tdeeKcal,
                  goalAdjustmentKcal: input.breakdown.goalAdjustmentKcal,
                  floorKcal: input.breakdown.floorKcal,
                  proteinGPerKg: input.breakdown.proteinGPerKg,
                  referenceWeight: weight(input.breakdown.referenceWeightKg),
                  carbsMinGPerKg: input.breakdown.carbsMinGPerKg,
                },
        };

  const readiness = dayReadiness(input.checkin, input.usualSleepMinutes);
  const session = input.training.readinessPlan.session;
  const cut = session
    ? sessionCut(
        session.exercises.map((e) => e.sets),
        readiness.level,
      )
    : { sets: false, exercise: false };

  const review = noTargets || input.review === null ? null : input.review;
  const trend = isWeightTrendHidden(flags) ? null : weightTrend(input.weights, input.today);
  const max = ASSISTANT_LIMITS.todayItemsMax;

  return {
    version: ASSISTANT_CONTEXT_VERSION,
    locale: input.locale,
    units,
    today: input.today,
    profile: {
      sex: profile.sex,
      ageYears: computeAge(profile.birthDate, input.today),
      heightCm: profile.heightCm,
      weight: hidden ? null : weight(profile.weightKg),
      // With `ed_soft_stop` the wish to lose weight is not discussed (domain review): only the applied goal.
      goalRequested: hidden ? profile.goal : profile.requestedGoal,
      goalApplied: profile.goal,
      trainingFocus: profile.trainingFocus ?? 'general_fitness',
      jobActivity: profile.jobActivity,
      activities: profile.plannedActivities.map((a) => ({
        kind: a.kind,
        intensity: a.intensity,
        label: a.label,
        sessionsPerWeek: a.sessionsPerWeek,
        minutesPerSession: a.minutesPerSession,
        weekdays: (a.days ?? []).map((d) => d.weekday),
      })),
      dietType: input.dietaryPrefs?.dietType ?? null,
      allergies: input.dietaryPrefs?.allergies ?? [],
      dislikes: input.dietaryPrefs?.dislikes ?? [],
      hasInjuries: profile.injuries !== null && profile.injuries.trim() !== '',
      limits,
    },
    targets,
    todayFood: {
      mealsLogged: new Set(input.mealItems.map((item) => item.mealType)).size,
      totals: hidden ? null : ints(dailyTotals(input.mealItems)),
    },
    session: {
      planned: input.training.items.slice(0, max),
      done: input.workouts.slice(0, max).map((w) => ({
        name: w.name ?? w.activity ?? w.kind,
        minutes: w.minutes,
      })),
      checkin:
        input.checkin === null
          ? null
          : { sleepMinutes: input.checkin.sleepMinutes, stress: input.checkin.stress },
      readiness: {
        level: readiness.level,
        reasons: readiness.reasons,
        setsCut: cut.sets,
        exerciseCut: cut.exercise,
      },
    },
    review:
      review === null
        ? null
        : {
            weekStart: review.weekStart,
            status: review.status,
            reasons: review.reasons,
            proposal: review.proposal,
            summary: {
              daysLogged: review.summary.daysLogged,
              foodDays: review.summary.foodDays,
              averageKcal: review.summary.averageKcal,
              targetKcal: review.summary.targetKcal,
              weightAverage:
                review.summary.weightAverageKg === null
                  ? null
                  : weight(review.summary.weightAverageKg),
              weightRatePerWeek:
                review.summary.weightRateKgPerWeek === null
                  ? null
                  : weight(review.summary.weightRateKgPerWeek),
              workouts: review.summary.workouts,
              workoutMinutes: review.summary.workoutMinutes,
              poorSleepDays: review.summary.poorSleepDays,
              highStressDays: review.summary.highStressDays,
            },
          },
    weightTrend:
      trend === null || trend.averageKg === null
        ? null
        : {
            average: weight(trend.averageKg),
            changePerWeek: trend.changePerWeekKg === null ? null : weight(trend.changePerWeekKg),
          },
    memories: memoriesFor('assistant', input.memories ?? [], flags),
  };
}
