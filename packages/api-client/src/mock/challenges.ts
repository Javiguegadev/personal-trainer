/**
 * The mock's weekly challenges and achievements (spec 036), with the rules of the API's service: `@pt/core`
 * picks and counts, each read stores what it finds new, and what is stored is final.
 */
import {
  CHALLENGE_RULES,
  type ChallengesResponse,
  type ExportedWeeklyChallenge,
  type SafetyEvent,
  type SafetyFlag,
  type WeeklyChallenge,
} from '@pt/contracts';
import {
  addDays,
  challengesPaused,
  challengesResponse,
  challengeWeek,
  earnedAchievements,
  recentChallengeKinds,
  weeklyChallenges,
  weekStartOf,
  type AchievementsInput,
  type ChallengeLogs,
  type StoredAchievement,
  type StoredChallengeWeekRow,
} from '@pt/core';

type MockChallengeWeek = StoredChallengeWeekRow & { rulesVersion: string; createdAt: string };

export interface MockChallengeRecord {
  /** Oldest first. */
  challengeWeeks: MockChallengeWeek[];
  achievements: StoredAchievement[];
  challengesEnabled: boolean;
  /** The day the user's first own recipe was created: the foods keep no date here. */
  firstRecipeOn: string | null;
}

export const emptyChallengeRecord = (): MockChallengeRecord => ({
  challengeWeeks: [],
  achievements: [],
  challengesEnabled: true,
  firstRecipeOn: null,
});

export function readMockChallenges(
  record: MockChallengeRecord,
  input: {
    today: string;
    at: string;
    flags: readonly SafetyFlag[];
    birthDate: string;
    safetyEvents: readonly SafetyEvent[];
    logs: ChallengeLogs;
    history: Omit<AchievementsInput, 'challengesOn' | 'firstRecipeOn' | 'flags' | 'today'>;
  },
): ChallengesResponse {
  const { today, at, flags, birthDate, safetyEvents, logs, history } = input;
  const weekStart = weekStartOf(today);
  let current: WeeklyChallenge | null = null;
  if (!challengesPaused({ weekStart, birthDate, safetyEvents })) {
    if (!record.challengeWeeks.some((w) => w.weekStart === weekStart)) {
      const recentKinds = recentChallengeKinds(record.challengeWeeks, weekStart);
      record.challengeWeeks.push({
        weekStart,
        offers: weeklyChallenges({ weekStart, logs, flags, recentKinds }),
        chosenKind: null,
        completedOn: null,
        points: 0,
        seen: false,
        rulesVersion: CHALLENGE_RULES.version,
        createdAt: at,
      });
    }
    for (const row of record.challengeWeeks) {
      if (row.weekStart < addDays(weekStart, -7)) continue;
      const view = challengeWeek(row, logs, flags, today);
      if (row.completedOn === null && view.completedOn !== null) {
        row.completedOn = view.completedOn;
        row.points = CHALLENGE_RULES.points;
      }
      if (row.weekStart === weekStart) current = view;
    }
  }
  const earned = earnedAchievements({
    ...history,
    firstRecipeOn: record.firstRecipeOn,
    challengesOn: record.challengeWeeks.flatMap((w) => w.completedOn ?? []),
    flags,
    today,
  });
  for (const achievement of earned) {
    if (record.achievements.some((a) => a.code === achievement.code)) continue;
    record.achievements.push({ ...achievement, seen: false });
  }
  return challengesResponse(current, record.challengeWeeks, record.achievements, today);
}

export const exportMockChallenges = (record: MockChallengeRecord) => ({
  weeklyChallenges: record.challengeWeeks.map(
    ({ seen: _, offers, ...week }): ExportedWeeklyChallenge => ({
      ...week,
      offers: [...offers],
    }),
  ),
  achievements: record.achievements.map(({ seen: _, ...achievement }) => achievement),
  challengesEnabled: record.challengesEnabled,
});
