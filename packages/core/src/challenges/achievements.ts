import {
  ACHIEVEMENTS,
  AchievementCodeSchema,
  STREAK_RULES,
  type AchievementCode,
  type SafetyFlag,
  type UserAchievement,
} from '@pt/contracts';
import { addDays, weekStartOf } from '../dates';
import { addToBests, NO_BESTS, newBests, type ExerciseSetRow } from '../training/bests';
import { challengeAllowed } from './challenges';

/**
 * The achievements (spec 036 AC9): what the whole history has reached, each with the user's date it was
 * reached. Days and weeks in total, never in a row; nothing about weight, calories or leagues.
 */
export interface AchievementsInput {
  /** The days with a live workout, in any order. */
  workoutDays: readonly string[];
  /** Every completed set (`listExerciseSets`). */
  sets: readonly ExerciseSetRow[];
  /** The days with something logged (the streak's rule, spec 014 AC9). */
  loggedDays: readonly string[];
  /** The day the first own recipe was created. */
  firstRecipeOn: string | null;
  /** The days with a meal planned before that day (`daysPlannedAhead`). */
  plannedAheadDays: readonly string[];
  /** The dates of the completed challenges. */
  challengesOn: readonly string[];
  flags: readonly SafetyFlag[];
  today: string;
}

const distinct = (days: readonly string[]) => [...new Set(days)].sort();

/** The dates each exercise got its first record: a best of an earlier session, beaten (spec 009 AC10). */
function firstRecordDates(sets: readonly ExerciseSetRow[]): string[] {
  const byExercise = new Map<string, Map<string, ExerciseSetRow[]>>();
  for (const row of sets) {
    const workouts = byExercise.get(row.exerciseId) ?? new Map<string, ExerciseSetRow[]>();
    workouts.set(row.workoutId, [...(workouts.get(row.workoutId) ?? []), row]);
    byExercise.set(row.exerciseId, workouts);
  }
  const dates: string[] = [];
  for (const workouts of byExercise.values()) {
    const sessions = [...workouts.values()].sort(
      ([a], [b]) =>
        a!.localDate.localeCompare(b!.localDate) || a!.startedAt.localeCompare(b!.startedAt),
    );
    let bests = NO_BESTS;
    for (const session of sessions) {
      const before = bests;
      if (session.some((row) => newBests(row.set, row.tracking, before).length > 0)) {
        dates.push(session[0]!.localDate);
        break;
      }
      for (const row of session) bests = addToBests(bests, row.set, row.tracking, row.localDate);
    }
  }
  return dates.sort();
}

/** The day each week reached the days logged that the streak asks for. */
function loggedWeekDates(loggedDays: readonly string[]): string[] {
  const perWeek = new Map<string, string[]>();
  for (const day of distinct(loggedDays)) {
    const monday = weekStartOf(day);
    perWeek.set(monday, [...(perWeek.get(monday) ?? []), day]);
  }
  return [...perWeek.values()].flatMap((days) => days[STREAK_RULES.daysPerWeek - 1] ?? []).sort();
}

/** The Sundays of the weeks, already past or ending today, with a meal planned ahead on all 7 days. */
function plannedWeekDates(days: readonly string[]): string[] {
  const planned = new Set(days);
  return distinct(days.map(weekStartOf)).flatMap((monday) =>
    [0, 1, 2, 3, 4, 5, 6].every((i) => planned.has(addDays(monday, i))) ? addDays(monday, 6) : [],
  );
}

/** The flags that take a challenge away stop its achievements too; the stored ones stay (AC14). */
const achievementAllowed = (code: AchievementCode, flags: readonly SafetyFlag[]): boolean => {
  const { area } = ACHIEVEMENTS[code];
  if (area === 'training' || area === 'strength') return challengeAllowed('plan_done', flags);
  return area !== 'constancy' || challengeAllowed('log_days', flags);
};

/** What is left to reach, without what a flag stops: the screen never asks for it (AC11, AC14). */
export const achievementsLeft = (
  earned: readonly Pick<UserAchievement, 'code'>[],
  flags: readonly SafetyFlag[],
): AchievementCode[] =>
  AchievementCodeSchema.options.filter(
    (code) => !earned.some((e) => e.code === code) && achievementAllowed(code, flags),
  );

/** Every achievement reached by `today`, the oldest first (AC9). */
export function earnedAchievements(input: AchievementsInput): UserAchievement[] {
  const past = (dates: readonly string[]) => dates.filter((d) => d <= input.today);
  const training = past(distinct(input.workoutDays));
  const records = past(firstRecordDates(input.sets));
  const weeks = past(loggedWeekDates(input.loggedDays));
  const recipes = past(input.firstRecipeOn ? [input.firstRecipeOn] : []);
  const plannedWeeks = past(plannedWeekDates(input.plannedAheadDays));
  const challenges = past([...input.challengesOn].sort());

  const reached = (code: AchievementCode): string[] => {
    if (code === 'first_recipe') return recipes;
    if (code === 'planned_week') return plannedWeeks;
    switch (ACHIEVEMENTS[code].area) {
      case 'training':
        return training;
      case 'strength':
        return records;
      case 'constancy':
        return weeks;
      default:
        return challenges;
    }
  };
  return AchievementCodeSchema.options
    .filter((code) => achievementAllowed(code, input.flags))
    .flatMap((code) => {
      const { count, points } = ACHIEVEMENTS[code];
      const earnedOn = reached(code)[count - 1];
      return earnedOn === undefined ? [] : [{ code, earnedOn, points }];
    })
    .sort((a, b) => a.earnedOn.localeCompare(b.earnedOn));
}
