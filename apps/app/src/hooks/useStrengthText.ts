import type { League, Percentile, StrengthGroup } from '@pt/contracts';
import { nameInSentence } from '@pt/core';
import { useI18n } from './useI18n';

/**
 * The words of the strength standing (spec 024): a league's name, and a percentile against the
 * reference people of the user's group ("Ahora superas al 68 % de los hombres de referencia en press
 * de banca"), with "aproximado" for a derived lift (AC3, AC10). The wording says "de referencia", never
 * "que entrenan" (Assumptions).
 */
export function useStrengthText() {
  const { t, format, locale } = useI18n();
  const leagueName = (league: League) => t.leagues.names[league];
  return {
    leagueName,
    leagueA11y: (league: League) => format(t.leagues.badgeA11y, { league: leagueName(league) }),
    celebrationPercentile: (input: {
      percentile: Percentile;
      group: StrengthGroup;
      exercise: string;
      approximate: boolean;
    }) => {
      const line = format(t.records.celebration.percentile[input.percentile.bound], {
        value: input.percentile.value,
        group: t.standing.group[input.group],
        name: nameInSentence(input.exercise, locale),
      });
      return input.approximate ? format(t.records.celebration.approximate, { line }) : line;
    },
  };
}
