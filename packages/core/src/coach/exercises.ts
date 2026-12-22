import type {
  BodyArea,
  CoachSearchExercisesInput,
  EquipmentAccess,
  Exercise,
  Locale,
  SafetyFlag,
} from '@pt/contracts';
import { allowedExercises } from '../training/injury';
import { exerciseName, searchExercises } from '../training/search';
import { coachOffered } from './offered';

/** Exercises one `search_exercises` call gives: the model names three at most. */
export const COACH_EXERCISE_RESULTS = 8;

export interface CoachExerciseSearchInput {
  /** The catalog and the user's own exercises: an own one is never an option, but it can be replaced. */
  catalog: readonly Exercise[];
  flags: readonly SafetyFlag[];
  /** The areas of the last injury screen (spec 030). */
  injuryAreas: readonly BodyArea[];
  /** Null when never asked: a full gym, as the program form starts. */
  equipmentAccess: EquipmentAccess | null;
  /** A linked trainer decides the exercises (spec 022): the coach offers none. */
  linkedTrainer: boolean;
  locale: Locale;
}

export type CoachExercise = Pick<
  Exercise,
  'id' | 'primaryMuscles' | 'secondaryMuscles' | 'equipment'
> & { name: string };

export interface CoachExerciseResults {
  /**
   * `not_available`: none may be offered to this person (an injury without areas, a linked trainer);
   * `not_found`: the exercise to replace is not in the catalog.
   */
  status: 'ok' | 'not_found' | 'not_available';
  exercises: CoachExercise[];
}

/**
 * The exercises the coach may name (spec 033 AC9), by the rules of the AI program (`allowedExercises`):
 * the user's equipment and nothing that loads an injured area. Best match first.
 */
export function coachExerciseSearch(
  request: CoachSearchExercisesInput,
  input: CoachExerciseSearchInput,
): CoachExerciseResults {
  const { catalog, flags, injuryAreas, locale } = input;
  const unknownInjury = flags.includes('injury') && injuryAreas.length === 0;
  if (!coachOffered(flags) || unknownInjury || input.linkedTrainer) {
    return { status: 'not_available', exercises: [] };
  }

  let found = allowedExercises(catalog, input.equipmentAccess ?? 'full_gym', injuryAreas);
  const byPopularity = (a: Exercise, b: Exercise) =>
    b.popularity - a.popularity || (a.key ?? '').localeCompare(b.key ?? '');

  if (request.alternativeTo != null) {
    // The exercise to replace is looked for in the whole catalog: it is often the one that is not allowed.
    const [id] = searchExercises(catalog, request.alternativeTo, locale, 1);
    const original = catalog.find((e) => e.id === id);
    if (!original) return { status: 'not_found', exercises: [] };
    const shared = (e: Exercise) =>
      e.primaryMuscles.filter((m) => original.primaryMuscles.includes(m)).length;
    found = found
      .filter((e) => e.id !== original.id && e.category === original.category && shared(e) > 0)
      .sort((a, b) => shared(b) - shared(a) || byPopularity(a, b));
  } else {
    found.sort(byPopularity);
  }
  const { muscle } = request;
  if (muscle != null) found = found.filter((e) => e.primaryMuscles.includes(muscle));
  if (request.query != null) {
    const byId = new Map(found.map((e) => [e.id, e]));
    found = searchExercises(found, request.query, locale, COACH_EXERCISE_RESULTS).map((id) =>
      byId.get(id)!,
    );
  }

  return {
    status: 'ok',
    exercises: found.slice(0, COACH_EXERCISE_RESULTS).map((e) => ({
      id: e.id,
      name: exerciseName(e, locale),
      primaryMuscles: e.primaryMuscles,
      secondaryMuscles: e.secondaryMuscles,
      equipment: e.equipment,
    })),
  };
}
