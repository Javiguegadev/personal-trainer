import {
  CHALLENGE_AREAS,
  CHALLENGE_RULES as R,
  ChallengeKindSchema,
  STARTER_CHALLENGES,
  type ChallengeKind,
  type ChallengeOffer,
  type ChallengesResponse,
  type ChallengesStatus,
  type DailyCheckin,
  type MealItem,
  type PlannedWorkout,
  type Profile,
  type SafetyEvent,
  type SafetyFlag,
  type Targets,
  type UserAchievement,
  type WaterHistoryDay,
  type WeeklyChallenge,
  type Workout,
} from '@pt/contracts';
import { fullDays } from '../coach/stats';
import { addDays, computeAge, weekStartOf } from '../dates';
import { dailyTotals } from '../food/nutrition';
import { doneSessions } from '../plan/status';

/**
 * The weekly challenges (spec 036 AC1 to AC8, AC13, AC14): up to three offers from the user's own weeks,
 * and the count of the chosen one. Deterministic. Nothing reads calories, weight, loads or minutes as a
 * goal, and no target asks for more sessions than planned. Every number is PROVISIONAL
 * (`CHALLENGE_RULES`, professional review).
 */

/** When a live planned meal was first planned: an edit on its own day does not change it. */
export type PlannedMealTime = { localDate: string; plannedAt: string };

/** `caution`: the day had the water caution of spec 023 AC10, so it does not count. */
export type ChallengeWaterDay = WaterHistoryDay & { caution: boolean };

/** The live logs a challenge counts, from `challengesFrom(weekStart)`, in any order. */
export interface ChallengeLogs {
  mealItems: readonly Pick<MealItem, 'localDate' | 'mealType' | 'nutrients'>[];
  workouts: readonly Pick<Workout, 'localDate' | 'kind' | 'plannedWorkoutId'>[];
  plannedMeals: readonly PlannedMealTime[];
  plannedWorkouts: readonly Pick<PlannedWorkout, 'id' | 'localDate' | 'kind'>[];
  checkins: readonly Pick<DailyCheckin, 'localDate' | 'source' | 'stress' | 'workShift'>[];
  /** What was drunk and the target of each day (`waterDay`). */
  water: readonly ChallengeWaterDay[];
  /** The targets in use, a professional's included (AC15). */
  targets: Pick<Targets, 'kcal' | 'proteinG' | 'fiberG'> | null;
}

/** The first day of the logs `weeklyChallenges` reads. */
export const challengesFrom = (weekStart: string): string => addDays(weekStart, -7 * R.usualWeeks);

const NO_FOOD_OR_WATER: readonly ChallengeKind[] = [
  'plan_done',
  'protein_days',
  'fiber_days',
  'water_days',
];
/** Low BMI: no training, no logging food, and nothing that fills without feeding. */
const LOW_WEIGHT: readonly ChallengeKind[] = ['plan_done', 'fiber_days', 'water_days', 'log_days'];
/** The kinds a flag takes away (AC14). Every flag is written, so a new one needs a decision. */
const EXCLUDED: Record<SafetyFlag, readonly ChallengeKind[]> = {
  // The status is already `hidden` with these two (AC13)
  ed_soft_stop: ChallengeKindSchema.options,
  teen_limited: ChallengeKindSchema.options,
  pregnancy: NO_FOOD_OR_WATER,
  medical_condition: NO_FOOD_OR_WATER,
  injury: ['plan_done'],
  high_training_load: ['plan_done'],
  low_bmi: LOW_WEIGHT,
  low_target_bmi: LOW_WEIGHT,
  // The targets already respect the floor, and nothing here rewards eating less
  calorie_floor: [],
};

export const challengeAllowed = (kind: ChallengeKind, flags: readonly SafetyFlag[]): boolean =>
  !flags.some((flag) => EXCLUDED[flag].includes(kind));

/** Hidden with an eating-disorder signal or for a minor (AC13); off by the user's switch (AC17). */
export function challengesStatus(
  profile: Pick<Profile, 'safetyFlags' | 'birthDate' | 'onboardingCompletedAt'> | null,
  enabled: boolean,
  today: string,
): ChallengesStatus {
  if (!profile?.onboardingCompletedAt) return 'hidden';
  const { safetyFlags: flags, birthDate } = profile;
  if (flags.includes('ed_soft_stop') || flags.includes('teen_limited')) return 'hidden';
  if (computeAge(birthDate, today) < 18) return 'hidden';
  return enabled ? 'on' : 'off';
}

/** The week a safety rule ended in has no challenges: they start again the next Monday (AC13). */
export function challengesPaused(input: {
  weekStart: string;
  birthDate: string;
  safetyEvents: readonly Pick<SafetyEvent, 'action' | 'createdAt'>[];
}): boolean {
  if (computeAge(input.birthDate, input.weekStart) < 18) return true;
  return input.safetyEvents.some(
    (e) => e.action === 'lifted' && e.createdAt.slice(0, 10) >= input.weekStart,
  );
}

// ── Counting ─────────────────────────────────────────────────────────────────────────────────────

const inWeek = <T extends { localDate: string }>(rows: readonly T[], monday: string): T[] =>
  rows.filter((row) => weekStartOf(row.localDate) === monday);

const distinctDays = (rows: readonly { localDate: string }[]): string[] =>
  [...new Set(rows.map((row) => row.localDate))].sort();

function byDay<T extends { localDate: string }>(rows: readonly T[]): Map<string, T[]> {
  const days = new Map<string, T[]>();
  for (const row of rows) days.set(row.localDate, [...(days.get(row.localDate) ?? []), row]);
  return days;
}

/** The days with a meal planned before that day began: the write's UTC day is close enough. */
export const daysPlannedAhead = (items: readonly PlannedMealTime[]): string[] =>
  distinctDays(items.filter((i) => i.plannedAt.slice(0, 10) < i.localDate));

/**
 * The dates of the planned sessions done in the week. A day counts at most the sessions planned for it, and
 * at least one: moving a session is fine, cramming the missed ones into a day is not (AC6).
 */
function sessionsDone(logs: ChallengeLogs, monday: string): string[] {
  const known = new Set(logs.plannedWorkouts.map((p) => p.id));
  const planned = inWeek(logs.plannedWorkouts, monday);
  // A session planned again after its row was deleted: the old link says nothing
  const workouts = inWeek(logs.workouts, monday).map((w) =>
    w.plannedWorkoutId !== null && !known.has(w.plannedWorkoutId)
      ? { ...w, plannedWorkoutId: null }
      : w,
  );
  const dates = [...doneSessions(planned, workouts).values()].map((w) => w.localDate).sort();
  return dates.filter((date, i) => {
    const allowed = Math.max(1, planned.filter((p) => p.localDate === date).length);
    return i - dates.indexOf(date) < allowed;
  });
}

type FoodKind = 'protein_days' | 'fiber_days';

function reaches(
  kind: FoodKind,
  day: readonly Pick<MealItem, 'nutrients'>[],
  targets: NonNullable<ChallengeLogs['targets']>,
): boolean {
  const totals = dailyTotals(day);
  const [eaten, target] =
    kind === 'protein_days'
      ? [totals.proteinG, targets.proteinG]
      : [totals.fiberG ?? 0, targets.fiberG];
  return target > 0 && Math.round(eaten) >= Math.round(target);
}

/**
 * What counts for a kind in the week, as dates in order: the days that did it, or the day of each planned
 * session done. Passing a target adds nothing.
 */
function counted(kind: ChallengeKind, logs: ChallengeLogs, monday: string): string[] {
  switch (kind) {
    case 'plan_done':
      return sessionsDone(logs, monday);
    case 'protein_days':
    case 'fiber_days': {
      const { targets } = logs;
      if (!targets) return [];
      return [...byDay(inWeek(logs.mealItems, monday))]
        .filter(([, items]) => reaches(kind, items, targets))
        .map(([day]) => day)
        .sort();
    }
    case 'water_days':
      return distinctDays(
        inWeek(logs.water, monday).filter(
          (d) => d.targetMl !== null && d.totalMl >= d.targetMl && !d.caution,
        ),
      );
    case 'plan_meals':
      return daysPlannedAhead(inWeek(logs.plannedMeals, monday));
    case 'log_days':
      return distinctDays(inWeek(logs.mealItems, monday));
    case 'checkin_days':
      return distinctDays(
        // A night read from the phone is not a check-in the user saved
        inWeek(logs.checkins, monday).filter(
          (c) => c.source !== 'health_import' || c.stress !== null || c.workShift !== null,
        ),
      );
  }
}

/** A past week's count for the usual, or null without data of that kind. */
function usualOfWeek(kind: ChallengeKind, logs: ChallengeLogs, monday: string): number | null {
  if (kind === 'plan_done') {
    if (inWeek(logs.plannedWorkouts, monday).length === 0) return null;
  } else if (kind === 'protein_days' || kind === 'fiber_days') {
    const { targets } = logs;
    if (!targets) return null;
    // Only days logged in full: a forgotten dinner does not lower the usual
    const days = fullDays(inWeek(logs.mealItems, monday), targets.kcal);
    return days.length === 0 ? null : days.filter((day) => reaches(kind, day, targets)).length;
  } else if (kind === 'water_days') {
    const drunk = inWeek(logs.water, monday).some((d) => d.targetMl !== null && d.totalMl > 0);
    if (!drunk) return null;
  }
  const count = counted(kind, logs, monday).length;
  return count === 0 && kind !== 'plan_done' && kind !== 'water_days' ? null : count;
}

/** For what is noted by hand, a week without it is a 0 once the user has started. */
const COUNTS_EMPTY_WEEKS: readonly ChallengeKind[] = ['plan_meals', 'log_days', 'checkin_days'];

/** The usual of the weeks before; null without enough weeks with data. */
function usualOf(kind: ChallengeKind, logs: ChallengeLogs, weekStart: string): number | null {
  const weeks = Array.from({ length: R.usualWeeks }, (_, i) =>
    usualOfWeek(kind, logs, addDays(weekStart, -7 * (i + 1))),
  );
  const known = weeks.filter((v) => v !== null);
  if (known.length < R.minWeeks) return null;
  if (!COUNTS_EMPTY_WEEKS.includes(kind)) return median(known);
  const started = weeks.findLastIndex((v) => v !== null);
  return median(weeks.slice(0, started + 1).map((v) => v ?? 0));
}

/** The lower middle value: with an even number of weeks, the easier goal. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

// ── The offers ───────────────────────────────────────────────────────────────────────────────────

export interface WeeklyChallengesInput {
  /** The Monday of the current week. */
  weekStart: string;
  logs: ChallengeLogs;
  flags: readonly SafetyFlag[];
  /** The kinds offered in the last `repeatWeeks` weeks. */
  recentKinds: readonly ChallengeKind[];
}

/** The offers of a week (AC1): at most one per area, the kinds not offered lately first. */
export function weeklyChallenges(input: WeeklyChallengesInput): ChallengeOffer[] {
  const { weekStart, logs, flags, recentKinds } = input;
  const allowed = ChallengeKindSchema.options.filter((kind) => challengeAllowed(kind, flags));
  const usuals = allowed.flatMap((kind) => {
    const usual = usualOf(kind, logs, weekStart);
    return usual === null ? [] : [{ kind, usual }];
  });

  if (usuals.length === 0) {
    return STARTER_CHALLENGES.filter((kind) => allowed.includes(kind)).map((kind) => ({
      kind,
      usual: null,
      target: R.targets[kind].min,
    }));
  }

  const planned = inWeek(logs.plannedWorkouts, weekStart).length;
  const offers = usuals.flatMap(({ kind, usual }): ChallengeOffer[] => {
    const { min, max } = R.targets[kind];
    if (usual >= max) return [];
    const target = Math.max(min, usual + 1);
    if (kind !== 'plan_done') return [{ kind, usual, target }];
    // Never more training than planned (AC6)
    return planned < min ? [] : [{ kind, usual, target: Math.min(target, planned) }];
  });
  const ordered = [
    ...offers.filter((o) => !recentKinds.includes(o.kind)),
    ...offers.filter((o) => recentKinds.includes(o.kind)),
  ];
  return ordered
    .filter(
      (offer, i) =>
        ordered.findIndex((o) => CHALLENGE_AREAS[o.kind] === CHALLENGE_AREAS[offer.kind]) === i,
    )
    .slice(0, R.offersMax);
}

// ── The week ─────────────────────────────────────────────────────────────────────────────────────

/** A stored week. */
export interface StoredChallengeWeek {
  weekStart: string;
  offers: readonly ChallengeOffer[];
  chosenKind: ChallengeKind | null;
  completedOn: string | null;
}

/** Whether an offer can still be reached this week, and is not already (AC4). */
function isAvailable(
  { kind, target }: ChallengeOffer,
  logs: ChallengeLogs,
  weekStart: string,
  today: string,
): boolean {
  const done = counted(kind, logs, weekStart);
  if (done.length >= target) return false;
  const missing = target - done.length;
  if (kind === 'plan_done') {
    const pending = inWeek(logs.plannedWorkouts, weekStart).length - done.length;
    if (pending < missing) return false;
  }
  // One a day at most, sessions too: no cramming; a meal is planned from tomorrow on
  const left = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter(
    (day) => (kind === 'plan_meals' ? day > today : day >= today) && !done.includes(day),
  );
  return left.length >= missing;
}

/**
 * The week as the app shows it (AC3 to AC8). `completedOn` is the stored date, or the one just reached:
 * the caller stores a new one, which is final. A chosen kind the flags no longer allow goes, unless it
 * was completed (AC14).
 */
export function challengeWeek(
  week: StoredChallengeWeek,
  logs: ChallengeLogs,
  flags: readonly SafetyFlag[],
  today: string,
): WeeklyChallenge {
  const chosen = week.offers.find((o) => o.kind === week.chosenKind);
  const keeps =
    chosen !== undefined && (week.completedOn !== null || challengeAllowed(chosen.kind, flags));
  const done = keeps ? counted(chosen.kind, logs, week.weekStart) : [];
  let completedOn = keeps ? week.completedOn : null;
  const reached = keeps ? done[chosen.target - 1] : undefined;
  // Late logs count until the end of the next week (AC8). A meal planned for Thursday is done today
  if (completedOn === null && reached !== undefined && today <= addDays(week.weekStart, 13)) {
    completedOn = reached < today ? reached : today;
  }
  return {
    weekStart: week.weekStart,
    offers: week.offers
      .filter((offer) => challengeAllowed(offer.kind, flags))
      .map((offer) => ({
        ...offer,
        available: completedOn === null && isAvailable(offer, logs, week.weekStart, today),
      })),
    chosen: keeps
      ? {
          kind: chosen.kind,
          target: chosen.target,
          progress: completedOn !== null ? chosen.target : Math.min(done.length, chosen.target),
        }
      : null,
    completedOn,
  };
}

/** The kinds offered lately, which go last this week. */
export const recentChallengeKinds = (
  weeks: readonly Pick<StoredChallengeWeek, 'weekStart' | 'offers'>[],
  weekStart: string,
): ChallengeKind[] =>
  weeks
    .filter((w) => w.weekStart < weekStart && w.weekStart >= addDays(weekStart, -7 * R.repeatWeeks))
    .flatMap((w) => w.offers.map((o) => o.kind));

// ── The answer ───────────────────────────────────────────────────────────────────────────────────

export interface StoredChallengeWeekRow extends StoredChallengeWeek {
  points: number;
  seen: boolean;
}
export type StoredAchievement = UserAchievement & { seen: boolean };

/** `off` and `hidden` carry nothing, not even what is stored (AC13, AC17). */
export const noChallenges = (status: ChallengesStatus): ChallengesResponse => ({
  status,
  week: null,
  achievements: [],
  points: 0,
  unseen: { challenges: [], achievements: [], recognised: [] },
});

/** The stored rows as the app reads them: the total and what it has not told yet (AC10, AC12). */
export function challengesResponse(
  week: WeeklyChallenge | null,
  weeks: readonly StoredChallengeWeekRow[],
  achievements: readonly StoredAchievement[],
  today: string,
): ChallengesResponse {
  const completed = weeks.filter((w) => w.completedOn !== null);
  const firstWeek = weeks.map((w) => w.weekStart).sort()[0];
  const unseen = achievements.filter((a) => !a.seen);
  // What the user had already done when the challenges arrived, or did while a safety rule or the switch
  // kept them away: told in one line, never celebrated
  const lastMonday = addDays(weekStartOf(today), -7);
  const before = (a: StoredAchievement) =>
    week === null || firstWeek === undefined || a.earnedOn < firstWeek || a.earnedOn < lastMonday;
  return {
    status: 'on',
    week,
    achievements: achievements
      .map(({ seen: _, ...achievement }) => achievement)
      .sort((a, b) => a.earnedOn.localeCompare(b.earnedOn)),
    points: [...completed, ...achievements].reduce((sum, { points }) => sum + points, 0),
    unseen: {
      challenges: completed.flatMap((w) => {
        const offer = w.offers.find((o) => o.kind === w.chosenKind);
        if (w.seen || !offer) return [];
        const { kind, target } = offer;
        return [{ weekStart: w.weekStart, kind, target, points: w.points }];
      }),
      achievements: unseen.filter((a) => !before(a)).map((a) => a.code),
      recognised: unseen.filter(before).map((a) => a.code),
    },
  };
}
