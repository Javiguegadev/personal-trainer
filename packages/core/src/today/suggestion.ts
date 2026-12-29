import type { Readiness, SafetyFlag } from '@pt/contracts';
import { readinessLine, type ReadinessLine, type ReadinessPlan } from '../checkin/readiness';
import { showsFoodNumbers } from '../food/nutrition';
import { loadView, type LoadState } from '../training/load';

/** From this minute of the day an empty food log is worth a line (15:00, PROVISIONAL). */
export const FOOD_SUGGESTION_MINUTE = 15 * 60;

/** The one line on top of Today (spec 039 AC5). */
export type TodaySuggestion =
  | { kind: 'session' }
  | { kind: 'readiness'; line: ReadinessLine }
  | { kind: 'load' }
  | { kind: 'training' }
  | { kind: 'food' };
export type SuggestionKind = TodaySuggestion['kind'];

/**
 * The first that applies, or null. A hidden kind gives nothing rather than the next one (AC6), so "Ocultar"
 * never opens another line in its place.
 */
export function todaySuggestion(input: {
  /** A live session is open. */
  live: boolean;
  readiness: Readiness;
  /** Today's training as the readiness reads it. */
  plan: ReadinessPlan;
  /** Something in that plan is still to be done. */
  trainingPending: boolean;
  loadState: LoadState | null;
  /** Null while the food log is not known. */
  foodLogged: boolean | null;
  minuteOfDay: number;
  flags: readonly SafetyFlag[];
  hidden: readonly SuggestionKind[];
}): TodaySuggestion | null {
  const first = firstSuggestion(input);
  return first && !input.hidden.includes(first.kind) ? first : null;
}

function firstSuggestion(input: Parameters<typeof todaySuggestion>[0]): TodaySuggestion | null {
  const { readiness, plan, trainingPending, flags } = input;
  if (input.live) return { kind: 'session' };
  if (trainingPending) {
    if (readiness.level === 'low' || readiness.level === 'reduced') {
      return { kind: 'readiness', line: readinessLine(readiness, plan, true) };
    }
    if (input.loadState === 'above' && loadView(flags) === 'full') return { kind: 'load' };
    // Exercise can be part of an eating disorder: nothing here asks for a session (Safety).
    return loadView(flags) === 'hidden' ? null : { kind: 'training' };
  }
  if (
    input.foodLogged === false &&
    input.minuteOfDay >= FOOD_SUGGESTION_MINUTE &&
    showsFoodNumbers(flags)
  ) {
    return { kind: 'food' };
  }
  return null;
}
