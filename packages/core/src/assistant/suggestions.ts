import {
  ASSISTANT_LIMITS,
  AssistantSuggestionSchema,
  type AssistantSuggestion,
  type AssistantTopic,
  type Goal,
  type SafetyFlag,
  type Workout,
} from '@pt/contracts';
import { weekStartOf } from '../dates';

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
  /** What the coach could answer from (spec 033 AC17); null when the coach does not answer this person. */
  coach?: CoachSuggestionData | null;
}

export interface CoachSuggestionData {
  /** Two finished weeks with a workout: fewer compare nothing. */
  progress: boolean;
  /** The same, with sets of strength exercises. */
  muscles: boolean;
  /** There is a protein target to reach. */
  protein: boolean;
}

const WEEKS_TO_COMPARE = 2;

/** What the coach has to answer its suggested questions (spec 033 AC17). */
export function coachSuggestionData(
  workouts: readonly Pick<Workout, 'localDate' | 'exercises'>[],
  hasProteinTarget: boolean,
  today: string,
): CoachSuggestionData {
  const thisWeek = weekStartOf(today);
  const weeks = (list: readonly Pick<Workout, 'localDate'>[]) =>
    new Set(list.map((w) => weekStartOf(w.localDate)).filter((week) => week < thisWeek)).size;
  return {
    progress: weeks(workouts) >= WEEKS_TO_COMPARE,
    muscles: weeks(workouts.filter((w) => w.exercises.length > 0)) >= WEEKS_TO_COMPARE,
    protein: hasProteinTarget,
  };
}

const COACH_QUESTIONS: readonly AssistantSuggestion[] = [
  'coach_progress',
  'coach_protein_foods',
  'coach_muscles',
];

/** Suggestions about numbers: none with an eating-disorder signal or pregnancy (AC14). */
const NUMERIC: readonly AssistantSuggestion[] = [
  'why_target',
  'protein_need',
  'why_review',
  'loss_pace',
  'coach_protein_foods',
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
      case 'coach_progress':
        return input.coach?.progress === true;
      case 'coach_protein_foods':
        return input.coach?.protein === true;
      case 'coach_muscles':
        return input.coach?.muscles === true;
      default:
        return true;
    }
  };
  // The entry point's question comes first: its card or line exists, so it is available (AC1).
  const first = topic === null ? [] : [TOPIC_QUESTION[topic]].filter(allowed);
  // Then what only the coach answers (spec 033 AC17), and the rest of the list.
  const rest = [
    ...COACH_QUESTIONS,
    ...AssistantSuggestionSchema.options.filter((s) => !COACH_QUESTIONS.includes(s)),
  ].filter((s) => !first.includes(s) && allowed(s) && available(s));
  return [...first, ...rest].slice(0, ASSISTANT_LIMITS.suggestionsMax);
}
