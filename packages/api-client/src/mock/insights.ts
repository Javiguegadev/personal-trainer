/**
 * The mock's AI text of the weekly insights (spec 035): fixed words in place of Claude, that pass the checks
 * of `@pt/core`. A storage key an E2E sets makes it slower or makes it fail.
 */
import type { InsightArea, InsightsAiOutput, InsightsAiSlice, WeeklyInsights } from '@pt/contracts';
import { INSIGHT_AREAS } from '@pt/contracts';

/** Storage key: `{ "delayMs": 1500, "fail": true }`; an answer at once when unset. */
export const MOCK_INSIGHTS_KEY = 'pt.mock-insights.v1';

/** Stored insights, with the AI calls made for them (never exported). */
export type MockWeeklyInsights = WeeklyInsights & { aiCalls: number };

export function readMockInsightSettings(raw: string | null | undefined): {
  delayMs: number;
  fail: boolean;
} {
  try {
    const parsed = JSON.parse(raw ?? '{}') as { delayMs?: unknown; fail?: unknown };
    return {
      delayMs: typeof parsed.delayMs === 'number' ? parsed.delayMs : 0,
      fail: parsed.fail === true,
    };
  } catch {
    return { delayMs: 0, fail: false };
  }
}

const OPENING = {
  es: 'Esto es lo que más se ha movido en tus semanas.',
  en: 'This is what has moved the most in your weeks.',
};
const TEXTS: Record<InsightsAiSlice['locale'], Record<InsightArea, [string, string]>> = {
  es: {
    sleep: [
      'Tu descanso ha sido distinto al de otras semanas.',
      'Podrías reservar un rato tranquilo antes de acostarte.',
    ],
    stress: [
      'El estrés y tus días siguen un patrón en tus registros.',
      'Podrías dejar algo tranquilo para esos días.',
    ],
    training: [
      'Tus entrenos se han movido respecto a otras semanas.',
      'Si te encaja, puedes colocar esa sesión en otro día.',
    ],
    food: [
      'La media de tus días completos queda por debajo de tu objetivo.',
      'Una opción es repartirlo mejor entre el desayuno y la merienda.',
    ],
  },
  en: {
    sleep: ['Your rest was different from other weeks.', 'You could keep a calm time before bed.'],
    stress: ['Stress follows a pattern in your log.', 'You could keep those days calmer.'],
    training: [
      'Your sessions have moved against other weeks.',
      'If it suits you, you could place that session on another day.',
    ],
    food: [
      'The average of your full days is under your target.',
      'One option is to spread it better over the day.',
    ],
  },
};

export function mockInsightsAnswer(slice: InsightsAiSlice): InsightsAiOutput {
  return {
    opening: OPENING[slice.locale],
    facts: slice.facts.map((f) => {
      const [text, idea] = TEXTS[slice.locale][INSIGHT_AREAS[f.kind]];
      return {
        ref: f.ref,
        text,
        idea: f.ideaAllowed ? idea : null,
        cited: f.passages.slice(0, 1).map((p) => p.id),
      };
    }),
  };
}
