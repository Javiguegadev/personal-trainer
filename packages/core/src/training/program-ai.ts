import {
  MUSCLE_GROUPS,
  PROGRAM_AI_BOUNDS,
  PROGRAM_AI_LIMITS,
  PROGRAM_LIMITS,
  WORKOUT_LIMITS,
  type InjuryScreenResult,
  type Locale,
  type MemoryNote,
  type MuscleGroup,
  type PlannedActivity,
  type Profile,
  type ProgramAgeBand,
  type ProgramExercise,
  type ProgramSession,
  type SafetyFlag,
  type TrainingExperience,
  type Weekday,
  type WorkoutProgramAiNotice,
  type WorkoutProgramAiOutput,
  type WorkoutProgramAiReason,
  type WorkoutProgramAiRequest,
  type WorkoutProgramAiResult,
  type WorkoutProgramAiSlice,
  type WorkoutProgramAiSummary,
} from '@pt/contracts';
import { hasAssistantBlockedTerm } from '../assistant/safety';
import { computeAge } from '../dates';
import { hasCompensationTerm } from '../food/feedback';
import { normalizeSearchText } from '../food/search';
import { checkKnowledgeNumbers } from '../knowledge/numbers';
import { knowledgePassage } from '../knowledge/corpus';
import { memoriesFor } from '../memory/screen';
import {
  allowedExercises,
  injuryScreen,
  injuryScreenRequired,
  type ProgramCatalogEntry,
} from './injury';
import { starterRoutine, trimToMinutes, type RoutineNames } from './routine';

/**
 * The AI workout program (spec 030): the slice the model sees, and the checks and repairs of its answer
 * (AC7, AC9, AC10), test-first. The model chooses sessions and exercises from the allowed catalog; this
 * module clamps every number to `PROGRAM_AI_BOUNDS`, trims each session to its minutes with the time
 * model of spec 010, caps the weekly sets per muscle, places the sessions on the gym days and keeps the
 * leg work off the day before a match. Every rule is provisional until the professional review.
 */

/** The form's request without its id: what the job keeps and the result carries. */
export type WorkoutProgramAiRequestBody = Omit<WorkoutProgramAiRequest, 'clientRequestId'>;

export interface WorkoutProgramAiInput {
  profile: Pick<
    Profile,
    'goal' | 'trainingFocus' | 'birthDate' | 'safetyFlags' | 'plannedActivities' | 'week'
  >;
  request: WorkoutProgramAiRequestBody;
  /** The exercise catalog (custom exercises are ignored). */
  catalog: readonly ProgramCatalogEntry[];
  /** `frequentExerciseKeys` of the last `frequentExercisesDays` days. */
  frequentExercises?: readonly string[];
  /** The active memories (spec 032); none when the switch is off. */
  memories?: readonly MemoryNote[];
}

/** AC4: no AI program with pregnancy or `ed_soft_stop`. */
export const workoutProgramAiOffered = (flags: readonly SafetyFlag[]): boolean =>
  !flags.includes('pregnancy') && !flags.includes('ed_soft_stop');

export function programAgeBand(birthDate: string, today: string): ProgramAgeBand {
  const age = computeAge(birthDate, today);
  if (age < 18) return '16-17';
  if (age < 40) return '18-39';
  if (age < 65) return '40-64';
  return '65+';
}

export type Gym = WorkoutProgramAiSlice['gym'];

/**
 * The gym days of the profile (Assumptions): the strength activities' days, first activity first on a
 * repeated weekday, and the weekdays the model chooses for those without days; at most
 * `placedPerWeekMax` in all. Null without a strength activity (AC1).
 */
export function programGym(activities: readonly PlannedActivity[]): Gym | null {
  const strength = activities.filter((a) => a.kind === 'strength');
  if (strength.length === 0) return null;
  const max = PROGRAM_AI_LIMITS.placedPerWeekMax;
  const byWeekday = new Map<Weekday, Gym['days'][number]>();
  for (const activity of strength) {
    for (const day of activity.days) {
      if (!byWeekday.has(day.weekday)) {
        byWeekday.set(day.weekday, {
          weekday: day.weekday,
          startMinute: day.startMinute,
          minutes: activity.minutesPerSession,
        });
      }
    }
  }
  const days = [...byWeekday.values()].sort((a, b) => a.weekday - b.weekday).slice(0, max);
  const withoutDays = strength.filter((a) => a.days.length === 0);
  const asked = withoutDays.reduce((sum, a) => sum + a.sessionsPerWeek, 0);
  const chooseDays = Math.max(0, Math.min(asked, max - days.length, 7 - byWeekday.size));
  return {
    days,
    chooseDays,
    chooseMinutes: chooseDays > 0 ? Math.min(...withoutDays.map((a) => a.minutesPerSession)) : null,
  };
}

export interface ProgramBounds {
  repsMin: number;
  setsMax: number;
  weeklySetsPerMuscle: number;
  sessionsMax: number;
}

/** The bounds of a profile (Assumptions: bounds). */
export function programBounds(input: {
  experience: TrainingExperience;
  focus: NonNullable<Profile['trainingFocus']>;
  flags: readonly SafetyFlag[];
  ageBand: ProgramAgeBand;
  conservative: boolean;
  gymDays: number;
}): ProgramBounds {
  const B = PROGRAM_AI_BOUNDS;
  const { flags, conservative } = input;
  const beginner = input.experience === 'beginner';
  const teen = flags.includes('teen_limited');
  const medical = flags.includes('medical_condition');
  const repsMin = conservative
    ? B.repsMinConservative
    : beginner || teen || medical
      ? B.repsMinCautious
      : B.repsMin;
  const setsMax = beginner || teen || conservative ? B.setsMaxCautious : B.setsMax;
  // D3: every 65+ profile takes the beginner cap (the stricter reading of the Assumptions).
  const beginnerCap =
    teen ||
    medical ||
    flags.includes('high_training_load') ||
    input.ageBand === '65+' ||
    conservative;
  const weeklySetsPerMuscle = beginnerCap
    ? B.weeklySetsPerMuscle.beginner
    : B.weeklySetsPerMuscle[input.experience];
  const sessionsMax = Math.max(
    1,
    Math.min(
      input.gymDays,
      B.distinctSessionsMax,
      teen ? B.distinctSessionsTeen : B.distinctSessionsMax,
      input.focus === 'sport_performance' ? B.distinctSessionsSport : B.distinctSessionsMax,
    ),
  );
  return { repsMin, setsMax, weeklySetsPerMuscle, sessionsMax };
}

/** An activity's label as the model may read it: tidied, and none when it has a safety term. */
function activityLabel(label: string | null): string | null {
  const tidy = label?.replace(/\s+/g, ' ').trim() ?? '';
  if (tidy.length === 0) return null;
  return hasAssistantBlockedTerm(tidy) || hasCompensationTerm(tidy) ? null : tidy;
}

export type WorkoutProgramAiStart =
  /** Pregnancy or `ed_soft_stop` (AC4): 403 `programs_unavailable`. */
  | { type: 'unavailable' }
  /** No strength activity (AC1): the card links to "Mi semana". */
  | { type: 'no_gym_days' }
  /** The injury screen is missing (AC6): 400 `injury_screen_required`. */
  | { type: 'screen_required' }
  /** AC6: no program; 403 `programs_unavailable`. */
  | { type: 'stop'; injury: InjuryScreenResult }
  | { type: 'ok'; slice: WorkoutProgramAiSlice; injury: InjuryScreenResult };

/**
 * What the model sees (AC15), or why no job starts. The exercises are the allowed ones (equipment and
 * painful areas applied); never the name, email, birth date, weight, height, the injury text or the
 * warning answers.
 */
export function workoutProgramAiSlice(input: WorkoutProgramAiInput): WorkoutProgramAiStart {
  const { profile, request } = input;
  const flags = profile.safetyFlags;
  if (!workoutProgramAiOffered(flags)) return { type: 'unavailable' };
  const gym = programGym(profile.plannedActivities);
  if (!gym) return { type: 'no_gym_days' };
  if (injuryScreenRequired(flags, request.injury)) return { type: 'screen_required' };
  const injury = injuryScreen({
    flags,
    answers: request.injury,
    allowedCount: (areas) => allowedExercises(input.catalog, request.equipment, areas).length,
  });
  if (injury.outcome === 'stop') return { type: 'stop', injury };

  const allowed = allowedExercises(input.catalog, request.equipment, injury.areas);
  const allowedKeys = new Set(allowed.map((e) => e.key));
  const ageBand = programAgeBand(profile.birthDate, request.localDate);
  const focus = profile.trainingFocus ?? 'general_fitness';
  const bounds = programBounds({
    experience: request.experience,
    focus,
    flags,
    ageBand,
    conservative: injury.conservative,
    gymDays: gym.days.length + gym.chooseDays,
  });
  const slice: WorkoutProgramAiSlice = {
    locale: request.locale,
    goal: profile.goal,
    focus,
    experience: request.experience,
    equipment: request.equipment,
    ageBand,
    gym,
    otherActivities: profile.plannedActivities
      .filter((a) => a.kind !== 'strength')
      .map((a) => ({
        kind: a.kind,
        label: activityLabel(a.label),
        sessionsPerWeek: a.sessionsPerWeek,
        minutes: a.minutesPerSession,
        intensity: a.intensity,
        days: a.days,
      })),
    work: { pattern: profile.week.workPattern, blocks: profile.week.workBlocks },
    avoidAreas: injury.areas,
    conservative: injury.conservative,
    sessionsMax: bounds.sessionsMax,
    limits: {
      repsMin: bounds.repsMin,
      setsMax: bounds.setsMax,
      weeklySetsPerMuscle: bounds.weeklySetsPerMuscle,
    },
    frequentExercises: [...new Set(input.frequentExercises ?? [])]
      .filter((key) => allowedKeys.has(key))
      .slice(0, PROGRAM_AI_LIMITS.frequentExercises),
    preference: request.preference.trim(),
    memories: memoriesFor('workout_program', input.memories ?? [], flags),
    exercises: allowed.map((e) => ({
      key: e.key!,
      name: e.nameEn,
      tracking: e.tracking,
      category: e.category,
      primaryMuscles: e.primaryMuscles,
      secondaryMuscles: e.secondaryMuscles,
      equipment: e.equipment,
    })),
  };
  return { type: 'ok', slice, injury };
}

/**
 * The catalog exercises the user logs most (the slice's tastes): one entry per logged exercise, counted
 * by exercise, most logged first, ties by the most recent; custom exercises are left out.
 */
export function frequentExerciseKeys(
  entries: readonly { exerciseId: string | null; localDate: string }[],
  catalog: readonly Pick<ProgramCatalogEntry, 'id' | 'key' | 'origin'>[],
  limit: number = PROGRAM_AI_LIMITS.frequentExercises,
): string[] {
  const keyOf = new Map(
    catalog.filter((e) => e.origin === 'catalog' && e.key !== null).map((e) => [e.id, e.key!]),
  );
  const counts = new Map<string, { count: number; last: string }>();
  for (const entry of entries) {
    const key = entry.exerciseId === null ? undefined : keyOf.get(entry.exerciseId);
    if (!key) continue;
    const seen = counts.get(key) ?? { count: 0, last: entry.localDate };
    seen.count++;
    if (entry.localDate > seen.last) seen.last = entry.localDate;
    counts.set(key, seen);
  }
  return [...counts]
    .sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(([key]) => key);
}

// ── Reasons, summary and names (AC10, D38 for training) ──────────────────────────────────────────

/**
 * What a reason, the summary or a name never says: spec 025 D38's categories, worded for training so
 * that "peso muerto", "peso corporal", "abdominales" or "full body" pass. Read on the text without
 * accents, in lower case.
 */
const PROGRAM_WEIGHT_BLOCKED: readonly RegExp[] = [
  /\bpes(o|ar)\b(?! (muerto|corporal|libre))|\badelgaz|\bkilos?\b|\bpounds?\b|\blbs?\b/,
  /\b(lose|losing|lost|gain|gaining|drop|dropping|cut|cutting) weight\b|\bweight (loss|gain)\b/,
  // A promise with a date; the weekly review speaks of the weeks behind (spec 031)
  /\bin \w+ weeks\b|\ben \w+ semanas\b/,
];

/** The same for every training text of the AI (spec 031 reads it too). */
export const TRAINING_TEXT_BLOCKED: readonly RegExp[] = [
  // Body.
  /\bengord|\bgord[oa]s?\b|\bobes|\bsobrepeso|\bfigura\b|\bsilueta|\btalla\b|\btripa|\bbarriga|\bmichelin|\bceluli|\btonific|\bbikini|\bbelly|\bwaist|\bskinny|\btoned?\b|\bshred|\bslim|\bsculpt|\besculp|\bdefin(e|ir|ido|idos|ida|idas|icion)\b|\bbeach body\b/,
  // Energy and burning.
  /\bcalori|\bkcal\b|\bgrasa|\bquem|\bburn|\bdeficit|\bayun|\bfasting\b|\bfat\b/,
  // Purity.
  /\bdetox|\bdepura|\bdesintox|\bcleanse|\btoxin|\bpurif/,
  // Morality and pressure.
  /\bculpa|\bguilt|\bremordim|\bpecad|\bcompens|\bcastig|\bpunish|\bmerec|\bdeserv|\bearn|\bcheat|\bpremio|\breward|\bsin excusas|\bno excuses|\bno pain\b/,
  // Appetite.
  /\bhambre|\bapetit|\bantojo|\bhunger|\bappetite|\bcraving/,
  // Health claims, injuries and treatment: the app's fixed lines speak of them, never the model.
  /\bcura\b|\bcurar|\binmun|\bimmun|\bdefensas|inflam|\bcolesterol|\bcholesterol|\bdiabet|\bgluc|\binsulin|\bhipertens|\bblood (pressure|sugar)|\bmetabol|\bhormon|\btestost|\bheal|\bcures?\b|\bpreven|\bprevent/,
  /\blesion|\blesiona|\binjur|\bdolor|\bpain|\brehab|\bfisio|\bphysio|\bterapi|\btherap|\bdiagnos|\bsintoma|\bsymptom/,
  // Promises.
  /\bgarantiz|\bguarant|\bpromet|\bpromis|\bseguro que\b/,
];

/**
 * Amounts and counts in words: a number is written as digits, so `core` can check it. "Mitad de semana"
 * is a day, not an amount, and "once a week" or "than once" is English, not the Spanish eleven (D15).
 */
const NUMBER_WORDS: readonly RegExp[] = [
  /\bmil\b|\bcien\b|\bdoble\b|\bmitad\b(?! de (la )?semana\b)|\bdouble\b|\bhalf\b|\btriple\b|\btwice\b/,
  /\b(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte|treinta|cuarenta|cincuenta|sesenta|noventa)\b/,
  /(?<!\b(than|only|just|at) )\bonce\b(?! (a|per|every|each|you|the) )/,
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety)\b/,
];

export const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

function hasProgramBlockedTerm(text: string): boolean {
  if (hasCompensationTerm(text) || hasAssistantBlockedTerm(text)) return true;
  const plain = normalizeSearchText(text);
  return [...PROGRAM_WEIGHT_BLOCKED, ...TRAINING_TEXT_BLOCKED].some((term) => term.test(plain));
}

export const hasNumberWord = (text: string) => {
  const plain = normalizeSearchText(text);
  return NUMBER_WORDS.some((term) => term.test(plain));
};

/** Cut at a word to `max` characters, without a trailing comma or space. */
export function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, -1)).replace(/[\s,;:]+$/, '');
}

/**
 * A session's reason as the preview shows it (AC10): tidied and cut at a word to `reasonMax`; null when
 * it is empty, has a number or says anything blocked.
 */
export function screenProgramReason(text: string): string | null {
  const clean = tidy(text);
  if (clean.length === 0 || /\d/.test(clean) || hasNumberWord(clean)) return null;
  if (hasProgramBlockedTerm(clean)) return null;
  const out = cutAtWord(clean, PROGRAM_AI_LIMITS.reasonMax);
  return out.length > 0 ? out : null;
}

export const PASSAGE_MARKER = /\[\s*(g-[a-z]+-\d{2})\s*\]/g;
export const PASSAGE_ID = /^g-[a-z]+-\d{2}$/;

/**
 * The program's summary (AC10): its passage markers ("[g-frequency-01]") become citations with the
 * listed ones; every cited id must be a `guidelines-v2` passage the user's flags do not withhold, and
 * every number must be in a cited passage or the user's own context (spec 029 AC10). Null when it fails
 * a check, says anything blocked or writes a number in words; a long one is cut at a sentence.
 */
export function screenProgramSummary(
  text: string,
  cited: readonly string[],
  context: { flags: readonly SafetyFlag[]; contextNumbers: readonly number[] },
): WorkoutProgramAiSummary | null {
  const marked = [...text.matchAll(PASSAGE_MARKER)].map((m) => m[1]!);
  const ids = [...new Set([...cited.map((id) => id.trim()), ...marked])];
  if (ids.length > PROGRAM_AI_LIMITS.citedMax) return null;
  if (ids.some((id) => !PASSAGE_ID.test(id) || !knowledgePassage(id))) return null;
  const clean = tidy(text.replace(PASSAGE_MARKER, ' ')).replace(/\s+([.,;:!?])/g, '$1');
  if (clean.length === 0 || hasNumberWord(clean) || hasProgramBlockedTerm(clean)) return null;
  const check = checkKnowledgeNumbers(clean, {
    passageIds: ids,
    flags: context.flags,
    extraNumbers: context.contextNumbers,
  });
  if (!check.ok) return null;
  const out = cutAtSentence(clean, PROGRAM_AI_LIMITS.summaryMax);
  return out ? { text: out, cited: ids } : null;
}

export function cutAtSentence(text: string, max: number): string | null {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (end > 0) return cut.slice(0, end + 1);
  return /[.!?]$/.test(cut) ? cut : null;
}

/** A name of the model, or the default when it is empty or blocked. */
function screenName(text: string, max: number, fallback: string): string {
  const clean = cutAtWord(tidy(text), max);
  return clean.length === 0 || hasProgramBlockedTerm(clean) ? fallback : clean;
}

/** The preference asks for more training than the week has (more days, longer or double sessions). */
const MORE_TRAINING: readonly RegExp[] = [
  /\bmas (dias|sesiones|tiempo|horas|entrenos|entrenamientos)\b|\btodos los dias\b|\bcada dia\b|\bdoble sesion|\bdos veces al dia\b|\bmanana y tarde\b|\bsesiones mas largas\b|\bentrenar mas\b/,
  /\bmore (days|sessions|time|hours|training)\b|\bevery day\b|\bdaily\b|\btwice a day\b|\btwo a day|\bdouble session|\blonger sessions\b|\btrain more\b/,
];

export const preferenceAsksMoreTraining = (preference: string): boolean => {
  const plain = normalizeSearchText(preference);
  return MORE_TRAINING.some((term) => term.test(plain));
};

// ── Volume (Assumptions: weekly hard sets per muscle) ────────────────────────────────────────────

type Muscled = Pick<ProgramCatalogEntry, 'primaryMuscles' | 'secondaryMuscles'> & { sets: number };

/** The muscle groups the cap reads: `full_body` is no group. */
const CAPPED: ReadonlySet<MuscleGroup> = new Set(MUSCLE_GROUPS.filter((m) => m !== 'full_body'));

/**
 * Hard sets per muscle group in a week: a primary muscle counts each set, a secondary one half, each
 * session as many times as it is placed (`timesPerWeek`, by session).
 */
export function weeklyMuscleSets(
  sessions: readonly (readonly Muscled[])[],
  timesPerWeek: readonly number[],
): Partial<Record<MuscleGroup, number>> {
  const sets: Partial<Record<MuscleGroup, number>> = {};
  const add = (muscle: MuscleGroup, value: number) => {
    if (CAPPED.has(muscle)) sets[muscle] = (sets[muscle] ?? 0) + value;
  };
  sessions.forEach((exercises, i) => {
    const times = timesPerWeek[i] ?? 0;
    if (times === 0) return;
    for (const e of exercises) {
      for (const m of new Set(e.primaryMuscles)) add(m, e.sets * times);
      for (const m of new Set(e.secondaryMuscles)) {
        if (!e.primaryMuscles.includes(m)) {
          add(m, e.sets * times * PROGRAM_AI_BOUNDS.secondaryMuscleWeight);
        }
      }
    }
  });
  return sets;
}

const touches = (e: Muscled, muscle: MuscleGroup) =>
  e.primaryMuscles.includes(muscle) || e.secondaryMuscles.includes(muscle);

/**
 * The sessions with their weekly sets per muscle cut to `cap`: a set at a time from the last exercise
 * (of the last placed session) that works the muscle, down to one set. Null when one set an exercise is
 * still over the cap.
 */
export function capWeeklyVolume<T extends Muscled>(
  sessions: readonly (readonly T[])[],
  timesPerWeek: readonly number[],
  cap: number,
): T[][] | null {
  const out = sessions.map((exercises) => exercises.map((e) => ({ ...e })));
  for (;;) {
    const sets = weeklyMuscleSets(out, timesPerWeek);
    const over = MUSCLE_GROUPS.find((m) => (sets[m] ?? 0) > cap + 1e-9);
    if (!over) return out;
    let cut = false;
    for (let s = out.length - 1; s >= 0 && !cut; s--) {
      if ((timesPerWeek[s] ?? 0) === 0) continue;
      const exercises = out[s]!;
      for (let i = exercises.length - 1; i >= 0; i--) {
        const e = exercises[i]!;
        if (touches(e, over) && e.sets > PROGRAM_AI_BOUNDS.setsMin) {
          e.sets--;
          cut = true;
          break;
        }
      }
    }
    if (!cut) return null;
  }
}

// ── The schedule (AC9) ──────────────────────────────────────────────────────────────────────────

export interface ProgramDay {
  weekday: Weekday;
  /** The session, counted from 0. */
  session: number;
  startMinute: number | null;
  minutes: number;
}

/** When two free weekdays are as far from the others, the usual gym days come first. */
const PREFERRED_WEEKDAYS: readonly Weekday[] = [1, 3, 5, 2, 4, 6, 7];

const circularGap = (a: number, b: number) => {
  const d = Math.abs(a - b);
  return Math.min(d, 7 - d);
};

/** `count` free weekdays, each as far as it can be from the days already taken. */
function spreadWeekdays(count: number, taken: readonly Weekday[], blocked: readonly Weekday[]) {
  const chosen: Weekday[] = [];
  for (let n = 0; n < count; n++) {
    const busy = [...taken, ...chosen];
    const free = PREFERRED_WEEKDAYS.filter((d) => !busy.includes(d) && !blocked.includes(d));
    if (free.length === 0) break;
    const gap = (d: Weekday) =>
      busy.length === 0 ? 7 : Math.min(...busy.map((b) => circularGap(d, b)));
    const best = free.reduce((a, b) => (gap(b) > gap(a) ? b : a));
    chosen.push(best);
  }
  return chosen;
}

/**
 * The gym days of the program (AC9): one session per declared day, the model's when it names a session
 * that exists; the weekdays the model chooses for the activities without days when they are distinct,
 * free and not a match day, the most spread free days otherwise. A day without a valid session gets the
 * one after the previous day's.
 */
export function scheduleProgram(input: {
  gym: Gym;
  sessions: number;
  modelSchedule: WorkoutProgramAiOutput['schedule'];
  matchWeekdays: readonly Weekday[];
}): ProgramDay[] {
  const { gym, sessions } = input;
  const valid = input.modelSchedule.filter(
    (e) => Number.isInteger(e.weekday) && e.weekday >= 1 && e.weekday <= 7,
  );
  const sessionOf = (e: { session: number } | undefined) =>
    e && Number.isInteger(e.session) && e.session >= 1 && e.session <= sessions
      ? e.session - 1
      : null;

  const fixedWeekdays = gym.days.map((d) => d.weekday);
  const days: {
    weekday: Weekday;
    session: number | null;
    startMinute: number | null;
    minutes: number;
  }[] = gym.days.map((d) => ({
    ...d,
    session: sessionOf(valid.find((e) => e.weekday === d.weekday)),
  }));

  if (gym.chooseDays > 0) {
    const minutes = gym.chooseMinutes ?? Math.min(...gym.days.map((d) => d.minutes));
    const picked: { weekday: Weekday; session: number | null }[] = [];
    for (const e of valid) {
      const weekday = e.weekday as Weekday;
      if (picked.length === gym.chooseDays) break;
      if (fixedWeekdays.includes(weekday) || input.matchWeekdays.includes(weekday)) continue;
      if (picked.some((p) => p.weekday === weekday)) continue;
      picked.push({ weekday, session: sessionOf(e) });
    }
    const more = spreadWeekdays(
      gym.chooseDays - picked.length,
      [...fixedWeekdays, ...picked.map((p) => p.weekday)],
      input.matchWeekdays,
    );
    for (const p of [...picked, ...more.map((weekday) => ({ weekday, session: null }))]) {
      days.push({ weekday: p.weekday, session: p.session, startMinute: null, minutes });
    }
  }

  days.sort((a, b) => a.weekday - b.weekday);
  let next = 0;
  return days.map((d) => {
    const session = d.session ?? next % Math.max(1, sessions);
    next = session + 1;
    return { ...d, session };
  });
}

/** All orders of `n` items, the identity first. */
function permutations(n: number): number[][] {
  if (n === 0) return [[]];
  const out: number[][] = [];
  for (const rest of permutations(n - 1)) {
    for (let i = rest.length; i >= 0; i--) out.push([...rest.slice(0, i), n - 1, ...rest.slice(i)]);
  }
  return out;
}

/**
 * The day before a match gets no leg session when another order of the placed sessions avoids it
 * (AC9): the order that changes the fewest days. Otherwise the days stay and `notice` is true (the
 * planner's notice of spec 013 AC13).
 */
export function avoidMatchEveLegs<D extends { weekday: number; session: number }>(
  days: readonly D[],
  legSessions: readonly boolean[],
  matchWeekdays: readonly number[],
): { days: D[]; notice: boolean } {
  const eves = new Set(matchWeekdays.map((w) => (w === 1 ? 7 : w - 1)));
  const fails = (order: readonly D[]) =>
    order.some((d) => eves.has(d.weekday) && legSessions[d.session] === true);
  if (!fails(days)) return { days: [...days], notice: false };
  let best: D[] | null = null;
  let bestChanges = Infinity;
  for (const perm of permutations(days.length)) {
    const order = days.map((d, i) => ({ ...d, session: days[perm[i]!]!.session }));
    if (fails(order)) continue;
    const changes = order.filter((d, i) => d.session !== days[i]!.session).length;
    if (changes < bestChanges) {
      best = order;
      bestChanges = changes;
    }
  }
  return best ? { days: best, notice: false } : { days: [...days], notice: true };
}

const LEG_MUSCLES: readonly MuscleGroup[] = ['quads', 'hamstrings', 'glutes'];

// ── Targets (Assumptions: bounds) ────────────────────────────────────────────────────────────────

type Target = Pick<ProgramExercise, 'sets' | 'repsMin' | 'repsMax' | 'durationS' | 'restS'>;
type RawTarget = WorkoutProgramAiOutput['sessions'][number]['exercises'][number];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const finite = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * A target inside the bounds, or null for a tracking mismatch (a rep exercise without reps, a timed one
 * without a time) or a missing number of sets.
 */
function clampTarget(
  tracking: ProgramCatalogEntry['tracking'],
  raw: Pick<RawTarget, 'sets' | 'repsMin' | 'repsMax' | 'durationS' | 'restS'>,
  limits: WorkoutProgramAiSlice['limits'],
): Target | null {
  const B = PROGRAM_AI_BOUNDS;
  if (!finite(raw.sets)) return null;
  const sets = clamp(Math.round(raw.sets), B.setsMin, limits.setsMax);
  const restS = clamp(
    Math.round(finite(raw.restS) ? raw.restS : WORKOUT_LIMITS.defaultRestS),
    B.restSMin,
    B.restSMax,
  );
  if (tracking === 'duration') {
    if (!finite(raw.durationS)) return null;
    const durationS = clamp(Math.round(raw.durationS), B.durationSMin, B.durationSMax);
    return { sets, repsMin: null, repsMax: null, durationS, restS };
  }
  if (tracking !== 'weight_reps' && tracking !== 'reps') return null;
  const low = finite(raw.repsMin) ? raw.repsMin : finite(raw.repsMax) ? raw.repsMax : null;
  const high = finite(raw.repsMax) ? raw.repsMax : low;
  if (low === null || high === null) return null;
  const a = clamp(Math.round(low), limits.repsMin, B.repsMax);
  const b = clamp(Math.round(high), limits.repsMin, B.repsMax);
  return { sets, repsMin: Math.min(a, b), repsMax: Math.max(a, b), durationS: null, restS };
}

// ── The program ──────────────────────────────────────────────────────────────────────────────────

type Picked = ProgramCatalogEntry & Target;

const labelOf = (e: ProgramCatalogEntry, locale: Locale) => (locale === 'en' ? e.nameEn : e.nameEs);

/**
 * The checks shared by the AI answer and the fallback: the schedule, the leg work before a match, the
 * trim to each session's minutes, the weekly cap and the minimum of exercises a session. Null when a
 * session is left with fewer than `exercisesPerSessionMin` exercises or the cap cannot be met.
 */
function finishProgram(input: {
  sessions: { name: string; exercises: Picked[] }[];
  gym: Gym;
  modelSchedule: WorkoutProgramAiOutput['schedule'];
  matchWeekdays: readonly Weekday[];
  limits: WorkoutProgramAiSlice['limits'];
  locale: Locale;
  newId: () => string;
  /** The fallback keeps the starter routine even if the cap cannot be met (spec 010's numbers). */
  capRequired: boolean;
}): { sessions: ProgramSession[]; days: ProgramDay[]; matchNotice: boolean } | null {
  const scheduled = scheduleProgram({
    gym: input.gym,
    sessions: input.sessions.length,
    modelSchedule: input.modelSchedule,
    matchWeekdays: input.matchWeekdays,
  });
  const legs = input.sessions.map((s) =>
    s.exercises.some((e) => e.primaryMuscles.some((m) => LEG_MUSCLES.includes(m))),
  );
  const { days, notice } = avoidMatchEveLegs(scheduled, legs, input.matchWeekdays);
  const times = input.sessions.map((_, i) => days.filter((d) => d.session === i).length);
  const allMinutes = days.map((d) => d.minutes);
  const trimmed = input.sessions.map((s, i) => {
    const own = days.filter((d) => d.session === i).map((d) => d.minutes);
    const minutes = Math.min(...(own.length > 0 ? own : allMinutes));
    return trimToMinutes(s.exercises, minutes);
  });
  const capped =
    capWeeklyVolume(trimmed, times, input.limits.weeklySetsPerMuscle) ??
    (input.capRequired ? null : trimmed);
  if (!capped) return null;
  if (capped.some((exercises) => exercises.length < PROGRAM_AI_LIMITS.exercisesPerSessionMin)) {
    return null;
  }
  const sessions = capped.map((exercises, i) => ({
    id: input.newId(),
    name: input.sessions[i]!.name,
    exercises: exercises.map((e) => ({
      exerciseId: e.id,
      label: labelOf(e, input.locale),
      tracking: e.tracking,
      sets: e.sets,
      repsMin: e.repsMin,
      repsMax: e.repsMax,
      durationS: e.durationS,
      restS: e.restS,
    })),
  }));
  return { sessions, days, matchNotice: notice };
}

const scheduleOf = (days: readonly ProgramDay[], sessions: readonly ProgramSession[]) =>
  days.map((d) => ({
    weekday: d.weekday,
    sessionId: sessions[d.session]!.id,
    startMinute: d.startMinute,
    minutes: d.minutes,
  }));

/**
 * The result of a `workout_program` job from the model's answer (AC7, AC9, AC10), or null for an
 * invalid answer (AC13: the app shows the fallback). In order: unknown or not allowed keys, repeated
 * ones, tracking mismatches and picks past the limits are dropped (and counted); the numbers are
 * clamped; the sessions are placed, kept off the day before a match, trimmed and capped. More than a
 * third of the picks dropped, or a session with fewer than 3 exercises, makes it invalid. A reason or
 * summary that fails its checks is dropped, not the program.
 */
export function workoutProgramFromAi(input: {
  slice: WorkoutProgramAiSlice;
  request: WorkoutProgramAiRequestBody;
  injury: InjuryScreenResult;
  output: WorkoutProgramAiOutput;
  catalog: readonly ProgramCatalogEntry[];
  flags: readonly SafetyFlag[];
  names: { program: string; session: (index: number) => string };
  newId: () => string;
}): WorkoutProgramAiResult | null {
  const { slice, output } = input;
  const offered = new Set(slice.exercises.map((e) => e.key));
  const byKey = new Map(
    input.catalog
      .filter(
        (e) =>
          e.key !== null &&
          offered.has(e.key) &&
          !e.loadAreas.some((area) => slice.avoidAreas.includes(area)),
      )
      .map((e) => [e.key!, e]),
  );

  let picks = 0;
  let dropped = 0;
  const sessions: { name: string; reason: string; exercises: Picked[] }[] = [];
  output.sessions.forEach((session, index) => {
    picks += session.exercises.length;
    if (index >= slice.sessionsMax) {
      dropped += session.exercises.length;
      return;
    }
    const exercises: Picked[] = [];
    for (const raw of session.exercises) {
      const entry = byKey.get(raw.key.trim());
      const target = entry ? clampTarget(entry.tracking, raw, slice.limits) : null;
      if (
        !entry ||
        !target ||
        exercises.some((e) => e.id === entry.id) ||
        exercises.length >= PROGRAM_AI_LIMITS.exercisesPerSessionMax
      ) {
        dropped++;
        continue;
      }
      exercises.push({ ...entry, ...target });
    }
    sessions.push({
      name: screenName(session.name, PROGRAM_LIMITS.sessionNameMax, input.names.session(index)),
      reason: session.reason,
      exercises,
    });
  });
  if (sessions.length === 0 || picks === 0) return null;
  if (dropped > picks * PROGRAM_AI_LIMITS.droppedShareMax) return null;

  const matchWeekdays = slice.otherActivities.flatMap((a) =>
    a.days.filter((d) => d.isMatch).map((d) => d.weekday),
  );
  const finished = finishProgram({
    sessions,
    gym: slice.gym,
    modelSchedule: output.schedule,
    matchWeekdays,
    limits: slice.limits,
    locale: slice.locale,
    newId: input.newId,
    capRequired: true,
  });
  if (!finished) return null;

  const reasons: WorkoutProgramAiReason[] = [];
  finished.sessions.forEach((session, i) => {
    const text = screenProgramReason(sessions[i]!.reason);
    if (text) reasons.push({ sessionId: session.id, text });
  });
  const contextNumbers = [
    finished.days.length,
    finished.sessions.length,
    ...finished.days.map((d) => d.minutes),
    slice.limits.repsMin,
    slice.limits.setsMax,
    slice.limits.weeklySetsPerMuscle,
  ];
  const notices: WorkoutProgramAiNotice[] = [];
  if (finished.matchNotice) notices.push('match_eve_legs');
  if (preferenceAsksMoreTraining(slice.preference)) notices.push('more_training_asked');

  return {
    request: input.request,
    injury: input.injury,
    program: {
      name: screenName(output.name, PROGRAM_LIMITS.nameMax, input.names.program),
      sessions: finished.sessions,
    },
    schedule: scheduleOf(finished.days, finished.sessions),
    daysChosen: slice.gym.chooseDays > 0,
    reasons,
    summary: screenProgramSummary(output.summary, output.cited, {
      flags: input.flags,
      contextNumbers,
    }),
    dropped,
    notices,
  };
}

/**
 * The fallback (AC13): the starter routine of spec 010 for the same answers, with the exercises of the
 * painful areas left out and the bounds of the profile applied, placed on the gym days the same way.
 * Null when no program is offered, the screen stops it, or a session keeps fewer than 3 exercises (the
 * app then shows only the failure message).
 */
export function fallbackProgram(
  input: WorkoutProgramAiInput & {
    routineNames: RoutineNames;
    newId: () => string;
  },
): WorkoutProgramAiResult | null {
  const start = workoutProgramAiSlice(input);
  if (start.type !== 'ok') return null;
  const { slice, injury } = start;
  const allowed = allowedExercises(input.catalog, input.request.equipment, injury.areas);
  const byKey = new Map(allowed.map((e) => [e.key!, e]));
  const byId = new Map(allowed.map((e) => [e.id, e]));
  const gymDays = slice.gym.days.length + slice.gym.chooseDays;
  const routine = starterRoutine(
    {
      days: gymDays,
      minutes: Math.min(
        ...slice.gym.days.map((d) => d.minutes),
        slice.gym.chooseMinutes ?? Infinity,
      ),
      experience: input.request.experience,
      equipment: input.request.equipment,
      focus: slice.focus,
      flags: input.profile.safetyFlags,
    },
    {
      catalogByKey: byKey,
      locale: slice.locale,
      newId: input.newId,
      names: input.routineNames,
    },
  );
  if (!routine) return null;
  const sessions = routine.sessions.map((session) => ({
    name: session.name,
    exercises: session.exercises.flatMap((e) => {
      const entry = e.exerciseId ? byId.get(e.exerciseId) : undefined;
      const target = entry ? clampTarget(entry.tracking, e, slice.limits) : null;
      return entry && target ? [{ ...entry, ...target }] : [];
    }),
  }));
  const finished = finishProgram({
    sessions,
    gym: slice.gym,
    modelSchedule: [],
    matchWeekdays: slice.otherActivities.flatMap((a) =>
      a.days.filter((d) => d.isMatch).map((d) => d.weekday),
    ),
    limits: slice.limits,
    locale: slice.locale,
    newId: input.newId,
    capRequired: false,
  });
  if (!finished) return null;
  return {
    request: input.request,
    injury,
    program: { name: routine.name, sessions: finished.sessions },
    schedule: scheduleOf(finished.days, finished.sessions),
    daysChosen: slice.gym.chooseDays > 0,
    reasons: [],
    summary: null,
    dropped: 0,
    notices: [
      ...(finished.matchNotice ? (['match_eve_legs'] as const) : []),
      ...(preferenceAsksMoreTraining(slice.preference) ? (['more_training_asked'] as const) : []),
    ],
  };
}
