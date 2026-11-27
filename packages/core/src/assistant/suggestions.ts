import {
  ASSISTANT_LIMITS,
  AssistantSuggestionSchema,
  type AssistantSuggestion,
  type AssistantTopic,
  type Goal,
  type SafetyFlag,
} from '@pt/contracts';

/**
 * The suggested questions of the empty screen (spec 015 AC1, AC2, AC14): a fixed list, filtered by what
 * the app knows (the slice itself is built on the server), with the entry point's question first.
 */
export interface SuggestionInput {
  /** The goal the safety rules applied. */
  goalApplied: Goal;
  flags: readonly SafetyFlag[];
  /** There is a weekly review to ask about (spec 014). */
  hasReview: boolean;
  /** Today's readiness is reduced or low, so it changes today's training (spec 011). */
  readinessChanged: boolean;
}

/** Suggestions about numbers: none with an eating-disorder signal or pregnancy (AC14). */
const NUMERIC: readonly AssistantSuggestion[] = [
  'why_target',
  'protein_need',
  'why_review',
  'loss_pace',
];

/** No weight-loss talk for these profiles (AC14, "Safety & edge cases"). */
const NO_LOSS_TALK: readonly SafetyFlag[] = [
  'ed_soft_stop',
  'pregnancy',
  'teen_limited',
  'low_bmi',
  'low_target_bmi',
];

const TOPIC_QUESTION: Record<AssistantTopic, AssistantSuggestion> = {
  targets: 'why_target',
  session: 'why_session_changed',
  review: 'why_review',
};

export function suggestedQuestions(
  input: SuggestionInput,
  topic: AssistantTopic | null,
): AssistantSuggestion[] {
  const numbersHidden = input.flags.some((f) => f === 'ed_soft_stop' || f === 'pregnancy');
  const allowed = (s: AssistantSuggestion) => !(numbersHidden && NUMERIC.includes(s));
  const available = (s: AssistantSuggestion): boolean => {
    switch (s) {
      case 'why_session_changed':
        return input.readinessChanged;
      case 'why_review':
        return input.hasReview;
      case 'loss_pace':
        return input.goalApplied === 'lose' && !input.flags.some((f) => NO_LOSS_TALK.includes(f));
      default:
        return true;
    }
  };
  // The entry point's question comes first: its card or line exists, so it is available (AC1).
  const first = topic === null ? [] : [TOPIC_QUESTION[topic]].filter(allowed);
  const rest = AssistantSuggestionSchema.options.filter(
    (s) => !first.includes(s) && allowed(s) && available(s),
  );
  return [...first, ...rest].slice(0, ASSISTANT_LIMITS.suggestionsMax);
}
