import type {
  AchievementCode,
  ChallengeKind,
  ChallengeOffer,
  ChallengesResponse,
} from '@pt/contracts';
import { ACHIEVEMENTS } from '@pt/contracts';
import { useI18n } from './useI18n';

/** The fixed words of the challenges and achievements (spec 036): facts, never a push. */
export function useChallengeText() {
  const { t, format } = useI18n();
  const c = t.challenges;
  const goal = (kind: ChallengeKind, target: number) => format(c.kinds[kind].goal, { target });
  const done = (kind: ChallengeKind, target: number) =>
    format(c.completed, { goal: format(c.kinds[kind].count, { target }) });
  const achievement = (code: AchievementCode) => t.achievements.names[code];
  return {
    goal,
    done,
    achievement,
    /** "Lo habitual en ti son 3."; null without any yet. */
    usual: ({ usual }: Pick<ChallengeOffer, 'usual'>) =>
      usual === null || usual === 0
        ? null
        : usual === 1
          ? c.usualOne
          : format(c.usualOther, { usual }),
    progress: (chosen: { kind: ChallengeKind; target: number; progress: number }) =>
      format(c.kinds[chosen.kind].progress, { progress: chosen.progress, target: chosen.target }),
    /** One line per completed challenge and one for the achievements, however many (AC7, AC10). */
    toast: ({ challenges, achievements }: ChallengesResponse['unseen']): string[] => {
      const points = achievements.reduce((sum, code) => sum + ACHIEVEMENTS[code].points, 0);
      const [first] = achievements;
      return [
        ...challenges.map((x) =>
          format(c.toast, { done: done(x.kind, x.target), points: x.points }),
        ),
        ...(first === undefined
          ? []
          : achievements.length === 1
            ? [format(t.achievements.toastOne, { name: achievement(first), points })]
            : [format(t.achievements.toastOther, { count: achievements.length, points })]),
      ];
    },
  };
}
