import { COINCIDENCE_KINDS, type InsightPattern, type WeeklyInsights } from '@pt/contracts';
import { insightPeriod, insightWords } from '@pt/core';
import { useI18n } from './useI18n';

/** A fact as the screen shows it: the AI's words, or the app's fixed ones (spec 035 AC7 to AC10). */
export interface InsightFact {
  pattern: InsightPattern;
  text: string;
  idea: string | null;
  period: string;
  cited: readonly string[];
  /** "Coinciden en tus registros…": two things that only happen together. */
  coincidence: boolean;
}

export function useInsightText() {
  const { t, format, locale } = useI18n();
  const i = t.insights;

  /** The facts of a week, with the AI's texts only in the app's language (AC10). */
  const factsOf = ({ patterns, texts }: WeeklyInsights): InsightFact[] => {
    const written = texts?.locale === locale ? texts.facts : [];
    return patterns.map((pattern) => {
      const ai = written.find((f) => f.kind === pattern.kind);
      const { wording, values } = insightWords(pattern, locale);
      return {
        pattern,
        text: ai?.text ?? format(i.facts[wording], values),
        idea: ai?.idea ?? null,
        period: i.periods[insightPeriod(pattern.kind)],
        cited: ai?.text && ai.cited.length > 0 ? ai.cited : pattern.passages,
        coincidence: (COINCIDENCE_KINDS as readonly string[]).includes(pattern.kind),
      };
    });
  };

  /** The AI's opening, when the week has texts in the app's language. */
  const openingOf = ({ texts }: WeeklyInsights) =>
    texts?.locale === locale ? texts.opening : null;

  const isWritten = ({ texts }: WeeklyInsights) =>
    texts?.locale === locale && texts.facts.some((f) => f.text !== null);

  return { factsOf, openingOf, isWritten };
}
