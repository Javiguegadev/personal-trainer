import {
  BODY_AREAS,
  PROGRAM_AI_LIMITS,
  type BodyArea,
  type Equipment,
  type EquipmentAccess,
  type Exercise,
  type InjuryScreenAnswers,
  type InjuryScreenResult,
  type Profile,
  type SafetyFlag,
} from '@pt/contracts';

/**
 * The injury screen of the AI workout program (spec 030 AC5–AC7). `core` decides from the taps only:
 * it never reads the injury text and never diagnoses. Without a warning sign the program leaves out the
 * exercises that load the painful areas (`clear`); with one it recommends a professional and the
 * program is conservative (`see_professional`); nerve signs in the spine, or too few exercises left,
 * stop it (`stop`). Provisional until the professional review.
 */

/** Nerve signs here stop the program: no exercise list can be made safe around them. */
export const SPINE_AREAS: readonly BodyArea[] = ['neck', 'lower_back'];

const NONE: InjuryScreenResult = {
  outcome: 'none',
  areas: [],
  signs: [],
  willSeeProfessional: null,
  conservative: false,
  stopReason: null,
};

const inCatalogOrder = (areas: readonly BodyArea[]): BodyArea[] =>
  BODY_AREAS.filter((area) => areas.includes(area));

/** The answers that count: only when the profile declares an injury and it still bothers. */
function soreAnswers(flags: readonly SafetyFlag[], answers: InjuryScreenAnswers | null) {
  if (!flags.includes('injury') || answers === null || !answers.bothering) return null;
  return answers;
}

const isNerveSpine = (answers: Extract<InjuryScreenAnswers, { bothering: true }>) =>
  answers.signs.includes('nerve') && answers.areas.some((area) => SPINE_AREAS.includes(area));

/**
 * Whether the start must wait for the screen (400 `injury_screen_required`): the profile declares an
 * injury and there are no answers, or a sign was answered "yes" and "¿Vas a ir?" was not (a stop needs
 * no answer).
 */
export function injuryScreenRequired(
  flags: readonly SafetyFlag[],
  answers: InjuryScreenAnswers | null,
): boolean {
  if (!flags.includes('injury')) return false;
  if (answers === null) return true;
  if (!answers.bothering) return false;
  return answers.signs.length > 0 && answers.willSeeProfessional === null && !isNerveSpine(answers);
}

/** What the screen decides (AC6). `allowedCount` counts the exercises left with those areas out. */
export function injuryScreen(input: {
  flags: readonly SafetyFlag[];
  answers: InjuryScreenAnswers | null;
  allowedCount?: (areas: readonly BodyArea[]) => number;
}): InjuryScreenResult {
  const answers = soreAnswers(input.flags, input.answers);
  if (!answers) return NONE;
  const areas = inCatalogOrder(answers.areas);
  const signs = [...answers.signs];
  const base = {
    areas,
    signs,
    willSeeProfessional: signs.length > 0 ? answers.willSeeProfessional : null,
  };
  if (isNerveSpine(answers)) {
    return { ...base, outcome: 'stop', conservative: false, stopReason: 'nerve_spine' };
  }
  if (input.allowedCount && input.allowedCount(areas) < PROGRAM_AI_LIMITS.minAllowedExercises) {
    return { ...base, outcome: 'stop', conservative: false, stopReason: 'too_few_exercises' };
  }
  return signs.length > 0
    ? { ...base, outcome: 'see_professional', conservative: true, stopReason: null }
    : { ...base, outcome: 'clear', conservative: false, stopReason: null };
}

/**
 * The areas left after a save of the profile (spec 033 D12): another injury text makes the stored ones
 * unknown, so nothing is offered around the old injury until the next screen.
 */
export function areasAfterProfileSave(
  stored: Pick<Profile, 'injuries' | 'injuryAreas'> | null,
  injuries: string | null,
): BodyArea[] {
  const same = (stored?.injuries?.trim() || null) === (injuries?.trim() || null);
  return stored && same ? [...stored.injuryAreas] : [];
}

/** The equipment each access level may use; an exercise without equipment is bodyweight. */
export const ACCESS_EQUIPMENT: Record<EquipmentAccess, readonly Equipment[]> = {
  full_gym: [
    'barbell',
    'dumbbell',
    'machine',
    'cable',
    'kettlebell',
    'band',
    'bodyweight',
    'other',
  ],
  // A kettlebell exercise (goblet squat, swing) is done with a dumbbell at home (spec 010 templates).
  home_dumbbells: ['dumbbell', 'kettlebell', 'band', 'bodyweight'],
  bodyweight: ['bodyweight'],
};

/** What the AI program reads of a catalog exercise. */
export type ProgramCatalogEntry = Pick<
  Exercise,
  | 'id'
  | 'key'
  | 'origin'
  | 'nameEs'
  | 'nameEn'
  | 'tracking'
  | 'category'
  | 'primaryMuscles'
  | 'secondaryMuscles'
  | 'equipment'
  | 'loadAreas'
>;

/**
 * The catalog exercises the model may choose (AC7): the curated catalog only, no cardio or distance
 * exercise (the program is gym sessions), the equipment the user has, and none that loads a painful
 * area.
 */
export function allowedExercises<T extends ProgramCatalogEntry>(
  catalog: readonly T[],
  equipment: EquipmentAccess,
  areas: readonly BodyArea[],
): T[] {
  const can = new Set<Equipment>(ACCESS_EQUIPMENT[equipment]);
  return catalog.filter(
    (e) =>
      e.origin === 'catalog' &&
      e.key !== null &&
      e.category !== 'cardio' &&
      e.tracking !== 'distance_duration' &&
      (e.equipment.length === 0 ? can.has('bodyweight') : e.equipment.every((q) => can.has(q))) &&
      !e.loadAreas.some((area) => areas.includes(area)),
  );
}

/** Whether an exercise loads one of the areas: the editor marks one the user adds by hand (AC7). */
export const loadsAreas = (
  exercise: Pick<Exercise, 'loadAreas'>,
  areas: readonly BodyArea[],
): BodyArea[] => exercise.loadAreas.filter((area) => areas.includes(area));
