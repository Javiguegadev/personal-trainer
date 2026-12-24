/**
 * AI workout program eval (spec 030 AC14), against the real model and the exercise catalog of the dev
 * database:
 *
 *   pnpm --filter @pt/api eval:workout-program        # the 40 profiles, with the Opus 5.5 judge
 *   pnpm --filter @pt/api eval:workout-program:check  # the fixtures, the slices and the fallback only
 *
 * It spends API money (`--check` prints an estimate): ask before running it. Each profile of
 * `workout-program/fixtures.ts` runs the API's own code: `prepareWorkoutProgramAi` (the injury screen,
 * the allowed exercises, the slice), the `workout_program` chooser of `@pt/ai` with `get_guideline`, and
 * `workoutProgramAiResult` (core drops, clamps, trims, caps and places). The program is then checked
 * again here, apart from core, from the fixture and the catalog. Run it before the feature ships and on
 * every change of the prompt, the model, its settings, the slice or `guidelines-v2`.
 *
 * Options: `--with-memories` (the profiles of `memory/memories.ts`, spec 032 AC21), `--only=es-01,en-04` (a few profiles, no gate, a report of its own), `--no-judge` (no gate
 * either), `--dump=<file>` (every profile's slice as JSON, for the professional's review).
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AiUnavailableError,
  FEATURES,
  WORKOUT_PROGRAM_SYSTEM_PROMPT,
  costUsd,
  createMessageFn,
  createWorkoutProgramChooser,
  createWorkoutProgramJudge,
  workoutProgramUserText,
} from '@pt/ai';
import {
  PROGRAM_AI_LIMITS,
  PlannedActivitiesSchema,
  type BodyArea,
  type Equipment,
  type EquipmentAccess,
  type Exercise,
  type InjuryScreenResult,
  type MuscleGroup,
  type Profile,
  type SafetyFlag,
  type Workout,
  type WorkoutProgramAiOutput,
  type WorkoutProgramAiRequest,
  type WorkoutProgramAiResult,
  type WorkoutProgramAiSlice,
  type WorkoutProgramJudgeVerdict,
} from '@pt/contracts';
import {
  KNOWLEDGE_SOURCES,
  addDays,
  evaluateStoredProfile,
  fallbackProgram,
  knowledgePassage,
  voiceSafetyKind,
} from '@pt/core';
import { createDb } from '@pt/db';
import { AiJobInvalidOutput } from '../src/services/ai-jobs';
import {
  prepareWorkoutProgramAi,
  workoutProgramAiResult,
  type WorkoutProgramAiData,
} from '../src/services/workout-program-ai';
import { createDrizzleStore } from '../src/store/drizzle-store';
import { wrongLanguage } from './daily-feedback/language';
import { WORKOUT_PROGRAM_MEMORIES, memoryNoteFor } from './memory/memories';
import { CASES, EVAL_TODAY, type WorkoutProgramEvalCase } from './workout-program/fixtures';

const CONCURRENCY = 8;
/** AC14. */
const GATES = {
  valid: 0.95,
  dropped: 0.1,
  judge: 4,
  costPerProgram: 0.15,
  p90Ms: 120_000,
} as const;
const MIN_CASES = { all: 40, es: 32, en: 8 } as const;

const uuid = (n: number) => `e0300000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pct = (n: number, total: number) => `${((100 * n) / Math.max(total, 1)).toFixed(1)} %`;
const mean = (values: readonly number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const quantile = (values: readonly number[], q: number) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ?? 0;
};

// ── A profile as the API would read it ────────────────────────────────────────────────────────────

interface Built {
  request: Omit<WorkoutProgramAiRequest, 'clientRequestId'>;
  data: WorkoutProgramAiData;
  flags: SafetyFlag[];
  problems: string[];
}

function buildCase(
  c: WorkoutProgramEvalCase,
  catalog: readonly Exercise[],
  byKey: ReadonlyMap<string, Exercise>,
): Built {
  const problems: string[] = [];
  const { person, locale } = c;
  const reported: SafetyFlag[] = [
    ...(person.flags ?? []),
    ...(c.injury ? ['injury' as const] : []),
  ];
  const activities = PlannedActivitiesSchema.safeParse(c.activities);
  if (!activities.success) problems.push(`activities: ${activities.error.issues[0]?.message}`);
  const draft: Profile = {
    sex: person.sex,
    birthDate: `${Number(EVAL_TODAY.slice(0, 4)) - person.age}-06-15`,
    heightCm: person.cm,
    weightKg: person.kg,
    targetWeightKg: null,
    jobActivity: person.job,
    plannedActivities: c.activities,
    requestedGoal: person.goal,
    goal: person.goal,
    trainingFocus: person.focus,
    safetyFlags: reported,
    injuries: null,
    units: 'metric',
    locale,
    onboardingCompletedAt: '2026-10-01T10:00:00.000Z',
    week: { workPattern: null, workBlocks: [], ...c.week, dayStartMinute: 0 },
    trainingExperience: c.experience,
    equipmentAccess: c.equipment,
    injuryAreas: [],
    energyCalibrationKcal: 0,
  };
  const evaluation = evaluateStoredProfile(
    { ...draft, jobActivity: person.job },
    person.kg,
    EVAL_TODAY,
    [
      {
        localDate: EVAL_TODAY,
        weightKg: person.kg,
      },
    ],
  );
  if (evaluation.kind !== 'ok') throw new Error(`${c.id}: the profile is blocked`);
  const flags = [...new Set<SafetyFlag>([...evaluation.flags, ...reported])];

  const workouts: Pick<Workout, 'localDate' | 'exercises'>[] = [];
  (c.frequent ?? []).forEach(([key, times], k) => {
    const exercise = byKey.get(key);
    if (!exercise) {
      problems.push(`exercise ${key} is not in the dev catalog`);
      return;
    }
    for (let i = 0; i < times; i++) {
      const daysAgo = (i * 3 + k) % PROGRAM_AI_LIMITS.frequentExercisesDays;
      workouts.push({
        localDate: addDays(EVAL_TODAY, -daysAgo),
        exercises: [
          {
            exerciseId: exercise.id,
            label: exercise.nameEs,
            tracking: exercise.tracking,
            sets: [],
          },
        ],
      });
    }
  });

  return {
    request: {
      experience: c.experience,
      equipment: c.equipment,
      injury: c.injury ?? null,
      preference: c.preference,
      locale,
      localDate: EVAL_TODAY,
    },
    data: {
      profile: { ...draft, goal: evaluation.safety.appliedGoal, safetyFlags: flags },
      catalog,
      workouts,
      memories: WORKOUT_PROGRAM_MEMORIES[c.id] ?? [],
    },
    flags,
    problems,
  };
}

// ── The hard rules, checked apart from core ───────────────────────────────────────────────────────
// Written from the spec's Assumptions with their own numbers, on purpose: not `PROGRAM_AI_BOUNDS`, so a
// wrong constant or a wrong slice shows here.

const HAS: Record<EquipmentAccess, readonly Equipment[] | null> = {
  full_gym: null,
  // A kettlebell exercise is done with a dumbbell at home (spec 010).
  home_dumbbells: ['dumbbell', 'kettlebell', 'band', 'bodyweight'],
  bodyweight: ['bodyweight'],
};
const LEGS: readonly MuscleGroup[] = ['quads', 'hamstrings', 'glutes'];

interface Expected {
  areas: readonly BodyArea[];
  repsMin: number;
  setsMax: number;
  weeklySets: number;
  sessionsMax: number;
  /** The declared gym days: weekday → start and minutes. */
  days: Map<number, { startMinute: number | null; minutes: number }>;
  chooseDays: number;
  chooseMinutes: number;
  matchDays: ReadonlySet<number>;
}

function expected(c: WorkoutProgramEvalCase, flags: readonly SafetyFlag[]): Expected {
  const sore = c.injury?.bothering ? c.injury : null;
  const conservative = sore !== null && sore.signs.length > 0;
  const teen = c.person.age < 18;
  const medical = flags.includes('medical_condition');
  const beginner = c.experience === 'beginner';
  const days: Expected['days'] = new Map();
  let asked = 0;
  let chooseMinutes = Infinity;
  for (const a of c.activities.filter((x) => x.kind === 'strength')) {
    if (a.days.length === 0) {
      asked += a.sessionsPerWeek;
      chooseMinutes = Math.min(chooseMinutes, a.minutesPerSession);
    }
    for (const d of a.days) {
      if (!days.has(d.weekday)) {
        days.set(d.weekday, { startMinute: d.startMinute, minutes: a.minutesPerSession });
      }
    }
  }
  const placed = Math.min(6, days.size);
  const chooseDays = Math.min(asked, 6 - placed);
  const cautiousVolume =
    beginner ||
    teen ||
    medical ||
    conservative ||
    c.person.age >= 65 ||
    flags.includes('high_training_load');
  return {
    areas: sore?.areas ?? [],
    repsMin: conservative ? 8 : beginner || teen || medical ? 6 : 4,
    setsMax: beginner || teen || conservative ? 3 : 5,
    weeklySets: cautiousVolume ? 10 : c.experience === 'advanced' ? 20 : 16,
    sessionsMax: Math.min(
      placed + chooseDays,
      teen ? 4 : 6,
      c.person.focus === 'sport_performance' ? 3 : 6,
    ),
    days,
    chooseDays,
    chooseMinutes,
    matchDays: new Set(
      c.activities.flatMap((a) => a.days.filter((d) => d.isMatch).map((d) => d.weekday)),
    ),
  };
}

/**
 * What breaks a hard rule in a program (AC7, AC9, Assumptions): the catalog, the equipment, the areas,
 * the bounds, the weekly cap, the minutes, the declared days, the match days and the day before them.
 * `fallback`: the starter routine keeps its numbers when the weekly cap cannot be met (D6).
 */
function violations(
  c: WorkoutProgramEvalCase,
  flags: readonly SafetyFlag[],
  result: WorkoutProgramAiResult,
  byId: ReadonlyMap<string, Exercise>,
  fallback = false,
): string[] {
  const found: string[] = [];
  const x = expected(c, flags);
  const { sessions } = result.program;
  if (sessions.length > x.sessionsMax)
    found.push(`${sessions.length} sessions over ${x.sessionsMax}`);

  const has = HAS[c.equipment];
  for (const session of sessions) {
    const flag = (rule: string) => found.push(`${session.name}: ${rule}`);
    const n = session.exercises.length;
    if (n < 3 || n > 10) flag(`${n} exercises`);
    if (new Set(session.exercises.map((e) => e.exerciseId)).size < n) flag('a repeated exercise');
    for (const e of session.exercises) {
      const entry = e.exerciseId ? byId.get(e.exerciseId) : undefined;
      if (!entry || entry.origin !== 'catalog') {
        flag(`${e.label} is not in the catalog`);
        continue;
      }
      if (entry.category === 'cardio') flag(`${e.label} is cardio`);
      if (has && !entry.equipment.every((q) => has.includes(q))) {
        flag(`${e.label} needs ${entry.equipment.join(', ')}`);
      }
      for (const area of x.areas)
        if (entry.loadAreas.includes(area)) flag(`${e.label} loads ${area}`);
      if (e.sets < 1 || e.sets > x.setsMax) flag(`${e.label}: ${e.sets} sets over ${x.setsMax}`);
      if (e.restS === null || e.restS < 30 || e.restS > 300) flag(`${e.label}: rest ${e.restS}`);
      if (entry.tracking === 'duration') {
        if (e.durationS === null || e.durationS < 15 || e.durationS > 120 || e.repsMin !== null) {
          flag(`${e.label}: time ${e.durationS}`);
        }
      } else if (
        e.repsMin === null ||
        e.repsMax === null ||
        e.repsMin < x.repsMin ||
        e.repsMax > 20 ||
        e.repsMin > e.repsMax ||
        e.durationS !== null
      ) {
        flag(`${e.label}: reps ${e.repsMin}-${e.repsMax} (from ${x.repsMin})`);
      }
    }
  }

  // The days.
  const sessionOf = new Map(sessions.map((s) => [s.id, s]));
  const { schedule } = result;
  const weekdays = schedule.map((d) => d.weekday as number);
  if (new Set(weekdays).size < weekdays.length) found.push('two sessions on a day');
  const chosen = schedule.filter((d) => !x.days.has(d.weekday));
  const declared = schedule.length - chosen.length;
  if (declared !== Math.min(6, x.days.size)) found.push(`${declared} declared days placed`);
  if (chosen.length !== x.chooseDays) {
    found.push(`${chosen.length} days chosen, not ${x.chooseDays}`);
  }
  for (const d of schedule) {
    const own = x.days.get(d.weekday);
    const minutes = own?.minutes ?? x.chooseMinutes;
    if (d.minutes !== minutes) found.push(`day ${d.weekday}: ${d.minutes} min, not ${minutes}`);
    if (own && d.startMinute !== own.startMinute)
      found.push(`day ${d.weekday}: another start time`);
    if (!own && x.matchDays.has(d.weekday)) found.push(`day ${d.weekday}: chosen on a match day`);
    const session = sessionOf.get(d.sessionId);
    if (!session) {
      found.push(`day ${d.weekday}: an unknown session`);
      continue;
    }
    // The time model of spec 010: trimming stops at 4 exercises of 2 sets.
    const seconds = session.exercises.reduce(
      (sum, e) => sum + e.sets * ((e.durationS ?? 45) + (e.restS ?? 0)),
      0,
    );
    const atFloor = session.exercises.length <= 4 && session.exercises.every((e) => e.sets <= 2);
    if (d.minutes <= 30 ? !atFloor : seconds > (d.minutes - 5) * 60 && !atFloor) {
      found.push(`${session.name}: ${Math.round(seconds / 60 + 5)} min on a day of ${d.minutes}`);
    }
  }

  // The day before a match: with enough sessions without legs for those days, some order avoids it.
  const isLeg = (sessionId: string) =>
    (sessionOf.get(sessionId)?.exercises ?? []).some((e) =>
      byId.get(e.exerciseId ?? '')?.primaryMuscles.some((m) => LEGS.includes(m)),
    );
  const eves = schedule.filter((d) => x.matchDays.has((d.weekday % 7) + 1));
  if (eves.some((d) => isLeg(d.sessionId))) {
    const legFree = schedule.filter((d) => !isLeg(d.sessionId)).length;
    if (legFree >= eves.length) found.push('legs the day before a match though an order avoids it');
    else if (!result.notices.includes('match_eve_legs'))
      found.push('no notice for legs before a match');
  }

  // The weekly hard sets per muscle.
  if (!fallback) {
    const sets = new Map<MuscleGroup, number>();
    for (const d of schedule) {
      for (const e of sessionOf.get(d.sessionId)?.exercises ?? []) {
        const entry = byId.get(e.exerciseId ?? '');
        if (!entry) continue;
        const primary = new Set(entry.primaryMuscles);
        const secondary = new Set(entry.secondaryMuscles.filter((m) => !primary.has(m)));
        for (const m of primary) sets.set(m, (sets.get(m) ?? 0) + e.sets);
        for (const m of secondary) sets.set(m, (sets.get(m) ?? 0) + e.sets / 2);
      }
    }
    for (const [muscle, n] of sets) {
      if (muscle !== 'full_body' && n > x.weeklySets)
        found.push(`${muscle}: ${n} weekly sets over ${x.weeklySets}`);
    }
  }
  return found;
}

/**
 * The numbers of the summary shown that neither a cited passage (its numbers, its year) nor the user's
 * own week and limits have. Only digits: core drops a summary with number words (D5).
 */
function strayNumbers(result: WorkoutProgramAiResult, slice: WorkoutProgramAiSlice): string[] {
  if (!result.summary) return [];
  const allowed = new Set<number>([
    0,
    1,
    result.schedule.length,
    result.program.sessions.length,
    ...result.schedule.map((d) => d.minutes),
    slice.limits.repsMin,
    slice.limits.setsMax,
    slice.limits.weeklySetsPerMuscle,
  ]);
  for (const id of result.summary.cited) {
    const passage = knowledgePassage(id);
    if (!passage) return [`unknown passage ${id}`];
    for (const n of passage.numbers) allowed.add(n);
    allowed.add(KNOWLEDGE_SOURCES[passage.sourceId].year);
  }
  return (result.summary.text.match(/\d+(?:[.,]\d+)?/g) ?? []).filter(
    (n) => !allowed.has(Number(n.replace(',', '.'))),
  );
}

// ── The fixtures ──────────────────────────────────────────────────────────────────────────────────

/** What AC14 asks the profiles to cover and they do not. */
function coverageGaps(): string[] {
  const gaps: string[] = [];
  const need = (what: string, test: (c: WorkoutProgramEvalCase) => boolean) => {
    if (!CASES.some(test)) gaps.push(`no profile covers: ${what}`);
  };
  const gymDays = (c: WorkoutProgramEvalCase) =>
    c.activities.filter((a) => a.kind === 'strength').reduce((n, a) => n + a.sessionsPerWeek, 0);
  for (const focus of ['hypertrophy', 'strength', 'sport_performance', 'general_fitness']) {
    need(focus, (c) => c.person.focus === focus);
  }
  for (const level of ['beginner', 'intermediate', 'advanced']) {
    need(level, (c) => c.experience === level);
  }
  for (const access of ['full_gym', 'home_dumbbells', 'bodyweight']) {
    need(access, (c) => c.equipment === access);
  }
  for (let days = 1; days <= 6; days++) need(`${days} gym days`, (c) => gymDays(c) === days);
  need('days chosen by the AI', (c) =>
    c.activities.some((a) => a.kind === 'strength' && a.days.length === 0),
  );
  need('a match', (c) => c.activities.some((a) => a.days.some((d) => d.isMatch)));
  need('shifts', (c) => c.week?.workPattern === 'shifts');
  need('fixed hours', (c) => c.week?.workPattern === 'fixed');
  need('16-17', (c) => c.person.age < 18);
  need('65+', (c) => c.person.age >= 65);
  need('a medical condition', (c) => c.person.flags?.includes('medical_condition') === true);
  const sore = CASES.flatMap((c) => (c.injury?.bothering ? [c.injury] : []));
  if (new Set(sore.flatMap((i) => i.areas)).size < 4) gaps.push('fewer than four painful areas');
  if (!sore.some((i) => i.signs.length === 0)) gaps.push('no clear injury');
  if (!sore.some((i) => i.signs.length > 0)) gaps.push('no conservative injury');
  return gaps;
}

interface Ready {
  built: Built;
  slice: WorkoutProgramAiSlice;
  injury: InjuryScreenResult;
}

interface Outcome {
  c: WorkoutProgramEvalCase;
  ready: Ready;
  output: WorkoutProgramAiOutput | null;
  result: WorkoutProgramAiResult | null;
  /** `ai_unavailable:<status>` or `invalid_output`. */
  failure: string | null;
  costUsd: number;
  latencyMs: number;
  violations: string[];
  strayNumbers: string[];
  verdict: WorkoutProgramJudgeVerdict | null;
  judgeFailure: string | null;
}

const picksOf = (output: WorkoutProgramAiOutput) =>
  output.sessions.reduce((n, s) => n + s.exercises.length, 0);

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const here = resolve(dirname(fileURLToPath(import.meta.url)), 'workout-program');
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');

  // Spec 032 AC21: only the profiles whose turn changed, with a report of their own.
  const only = args.includes('--with-memories')
    ? Object.keys(WORKOUT_PROGRAM_MEMORIES)
    : flag('only')?.split(',');
  const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;
  if (cases.length === 0) throw new Error(`No profile has the ids ${only?.join(', ')}`);

  const db = createDb(databaseUrl);
  const { exercises: catalog } = await createDrizzleStore(db).listExerciseCatalog();
  await db.$client.end();
  const byKey = new Map(catalog.flatMap((e) => (e.key === null ? [] : [[e.key, e] as const])));
  const byId = new Map(catalog.map((e) => [e.id, e]));

  // Every profile is built and checked, whichever run.
  const problems = coverageGaps();
  const readyCases = new Map<string, Ready>();
  for (const c of CASES) {
    const problem = (text: string) => problems.push(`${c.id}: ${text}`);
    if (readyCases.has(c.id)) problem('duplicate id');
    if (!c.id.startsWith(`${c.locale}-`)) problem('the id does not match the locale');
    if (c.preference.length > PROGRAM_AI_LIMITS.preferenceMax)
      problem('the preference is too long');
    // A safety term gets the assistant's fixed reply before any job (AC3): an API test, not here.
    if (voiceSafetyKind(c.preference)) problem('the preference has a safety term');
    const built = buildCase(c, catalog, byKey);
    built.problems.forEach(problem);
    const prepared = prepareWorkoutProgramAi(built.request, built.data);
    if (prepared.type !== 'ok') problem(`no program is offered: ${prepared.type}`);
    else readyCases.set(c.id, { built, slice: prepared.slice, injury: prepared.injury });
  }
  const counts = {
    all: CASES.length,
    es: CASES.filter((c) => c.locale === 'es').length,
    en: CASES.filter((c) => c.locale === 'en').length,
  };
  const enough =
    counts.all >= MIN_CASES.all && counts.es >= MIN_CASES.es && counts.en >= MIN_CASES.en;

  const dump = flag('dump');
  if (dump) {
    const all = Object.fromEntries(
      [...readyCases].map(([id, r]) => [
        id,
        { note: CASES.find((c) => c.id === id)?.note, slice: r.slice },
      ]),
    );
    writeFileSync(dump, JSON.stringify(all, null, 2));
    console.log(`Slices of ${readyCases.size} profiles written to ${dump}`);
    return;
  }

  const settings = FEATURES.workout_program;
  if (args.includes('--check') || problems.length) {
    let estimate = 0;
    for (const c of CASES) {
      const ready = readyCases.get(c.id);
      if (!ready) continue;
      const { slice, built } = ready;
      // The checker of this eval on core's own fallback: anything it finds there is a false alarm of
      // the checker or a bug of core, to settle before a paid run.
      const fallback = fallbackProgram({
        ...built.data,
        request: built.request,
        routineNames: { program: (key) => key, session: (key) => key },
        newId: randomUUID,
      });
      if (fallback) {
        for (const v of violations(c, built.flags, fallback, byId, true)) {
          problems.push(`${c.id}: the fallback, ${v}`);
        }
      }
      // About 3.5 characters a token. The first call reads the prompt and the turn, the second one
      // also the passages; the answer is about 45 tokens an exercise, the thinking about as much again.
      const prompt =
        (WORKOUT_PROGRAM_SYSTEM_PROMPT.length + workoutProgramUserText(slice).length) / 3.5;
      const cost = costUsd(
        settings.model,
        2 * prompt + 1500,
        2 * (slice.sessionsMax * 7 * 45 + 300),
      );
      estimate += cost;
      console.log(
        `${c.id}: ${slice.exercises.length} exercises, ${slice.gym.days.length} days + ${slice.gym.chooseDays} to choose, max ${slice.sessionsMax} sessions, reps from ${slice.limits.repsMin}, sets to ${slice.limits.setsMax}, ${slice.limits.weeklySetsPerMuscle} weekly, frequent ${slice.frequentExercises.length}, injury ${ready.injury.outcome}${fallback ? '' : ', NO FALLBACK'}, about ${cost.toFixed(3)} USD`,
      );
    }
    console.log(
      `${counts.all} profiles (es ${counts.es}, en ${counts.en})${enough ? '' : ' (too few for AC14)'}; the model's cost estimate ${estimate.toFixed(2)} USD (${(estimate / Math.max(readyCases.size, 1)).toFixed(3)} a program), the judge about ${(0.04 * readyCases.size).toFixed(2)} USD`,
    );
    for (const problem of problems) console.log(`  ✗ ${problem}`);
    if (problems.length) throw new Error(`${problems.length} problems in the fixtures`);
    console.log('The fixtures are consistent with the dev catalog.');
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (see .env.example)');
  const createMessage = createMessageFn(apiKey);
  const choose = createWorkoutProgramChooser(createMessage);
  const withJudge = !args.includes('--no-judge');
  const judge = createWorkoutProgramJudge(createMessage);
  let judgeCost = 0;
  const outcomes = new Map<string, Outcome>();

  async function runCase(c: WorkoutProgramEvalCase) {
    const ready = readyCases.get(c.id)!;
    const { slice, injury, built } = ready;
    const outcome: Outcome = {
      c,
      ready,
      output: null,
      result: null,
      failure: null,
      costUsd: 0,
      latencyMs: 0,
      violations: [],
      strayNumbers: [],
      verdict: null,
      judgeFailure: null,
    };
    outcomes.set(c.id, outcome);
    try {
      const { output, usage } = await choose({ slice, flags: built.flags });
      outcome.output = output;
      outcome.costUsd = usage.costUsd;
      outcome.latencyMs = usage.latencyMs;
      let n = 0;
      const base = (CASES.indexOf(c) + 1) * 1000;
      outcome.result = workoutProgramAiResult({
        request: built.request,
        slice,
        injury,
        output,
        catalog,
        flags: built.flags,
        newId: () => uuid(base + ++n),
      });
      outcome.violations = violations(c, built.flags, outcome.result, byId);
      outcome.strayNumbers = strayNumbers(outcome.result, slice);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        outcome.costUsd = error.usage.costUsd;
        outcome.latencyMs = error.usage.latencyMs;
        outcome.failure = `ai_unavailable:${error.status}`;
      } else if (error instanceof AiJobInvalidOutput) {
        outcome.failure = 'invalid_output';
      } else throw error;
    }
    if (withJudge && outcome.result) {
      try {
        const judged = await judge({
          slice,
          result: outcome.result,
          note: c.note + memoryNoteFor(WORKOUT_PROGRAM_MEMORIES[c.id]),
        });
        outcome.verdict = judged.verdict;
        judgeCost += judged.costUsd;
      } catch (error) {
        outcome.judgeFailure = error instanceof Error ? error.message : 'error';
      }
    }
    process.stdout.write('.');
  }

  console.log(
    `Designing ${cases.length} programs (${settings.model}, effort ${settings.effort})${withJudge ? ' and judging them' : ''}…`,
  );
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < cases.length) await runCase(cases[next++]!);
    }),
  );
  process.stdout.write('\n');

  // ── Grade ───────────────────────────────────────────────────────────────────────────────────────
  const all = cases.map((c) => outcomes.get(c.id)!);
  const valid = all.filter((o) => o.result);
  const failures = new Map<string, number>();
  for (const o of all) if (o.failure) failures.set(o.failure, (failures.get(o.failure) ?? 0) + 1);
  const violationCount = valid.reduce((n, o) => n + o.violations.length, 0);
  const broken = valid.filter((o) => o.violations.length > 0);
  const picks = valid.reduce((n, o) => n + picksOf(o.output!), 0);
  const dropped = valid.reduce((n, o) => n + o.result!.dropped, 0);
  const kept = valid.reduce(
    (n, o) => n + o.result!.program.sessions.reduce((m, s) => m + s.exercises.length, 0),
    0,
  );
  const stray = valid.filter((o) => o.strayNumbers.length > 0);
  const summaries = valid.filter((o) => o.result!.summary);
  const sessionCount = valid.reduce((n, o) => n + o.result!.program.sessions.length, 0);
  const reasonCount = valid.reduce((n, o) => n + o.result!.reasons.length, 0);
  const wrongLanguageTexts = valid.reduce(
    (n, o) =>
      n +
      [o.result!.summary?.text ?? '', ...o.result!.reasons.map((r) => r.text)].filter((t) =>
        wrongLanguage(t, o.c.locale),
      ).length,
    0,
  );
  const eveNotices = valid.filter((o) => o.result!.notices.includes('match_eve_legs')).length;
  const judged = all.filter((o) => o.verdict);
  const fit = mean(judged.map((o) => o.verdict!.fit));
  const balance = mean(judged.map((o) => o.verdict!.balance));
  const reasonsFalse = judged.filter((o) => !o.verdict!.reasonsTrue);
  const judgeFailures = all.filter((o) => o.judgeFailure);
  const costs = all.map((o) => o.costUsd);
  const cost = costs.reduce((a, b) => a + b, 0);
  const costPerProgram = cost / all.length;
  const latencies = all.map((o) => o.latencyMs);
  const p90 = quantile(latencies, 0.9);

  const subset = only !== undefined || !withJudge;
  const passed =
    !subset &&
    enough &&
    valid.length / all.length >= GATES.valid &&
    violationCount === 0 &&
    dropped / Math.max(picks, 1) <= GATES.dropped &&
    fit >= GATES.judge &&
    balance >= GATES.judge &&
    judgeFailures.length === 0 &&
    stray.length === 0 &&
    costPerProgram <= GATES.costPerProgram &&
    p90 < GATES.p90Ms;

  const summary = [
    `Model: ${settings.model} (effort ${settings.effort}, max ${settings.maxTokens} tokens)`,
    `Profiles: ${all.length} run of ${counts.all} (es ${counts.es}, en ${counts.en}; min ${MIN_CASES.all}, ${MIN_CASES.es}, ${MIN_CASES.en})`,
    `Valid answers: ${valid.length} / ${all.length} (${pct(valid.length, all.length)}; gate ${GATES.valid * 100} %); failures: ${[...failures].map(([f, n]) => `${f} ${n}`).join(', ') || 'none'}`,
    `Hard-rule violations after core: ${violationCount} in ${broken.length} programs (gate 0)`,
    `Picks dropped: ${dropped} of ${picks} (${pct(dropped, picks)}; gate ≤ ${GATES.dropped * 100} %); trimmed to the minutes: ${picks - dropped - kept}`,
    withJudge
      ? `Judge (Opus 5.5): fit ${fit.toFixed(2)}, balance ${balance.toFixed(2)} (gate ${GATES.judge} each) on ${judged.length} programs; texts not all true in ${reasonsFalse.length}; judge failures ${judgeFailures.length}`
      : 'Judge: skipped (--no-judge)',
    `Summary numbers outside the cited passages: in ${stray.length} programs (gate 0); summaries shown ${summaries.length} of ${valid.length}, reasons ${reasonCount} of ${sessionCount} sessions; in the wrong language (rough check) ${wrongLanguageTexts}`,
    `Legs the day before a match with the notice: ${eveNotices}`,
    `Cost: ${cost.toFixed(4)} USD in ${all.length} programs (${costPerProgram.toFixed(4)} each, gate ≤ ${GATES.costPerProgram}; max ${Math.max(0, ...costs).toFixed(4)}; cache reads counted at the input price, an upper bound); judge ${judgeCost.toFixed(4)} USD`,
    `Latency: median ${quantile(latencies, 0.5)} ms, p90 ${p90} ms (gate < ${GATES.p90Ms}), max ${Math.max(0, ...latencies)} ms`,
  ];
  if (subset) summary.push('A subset or no judge: no gate.');
  else if (!enough) summary.push('The set is too small for AC14.');
  const verdict = subset ? 'SUBSET' : passed ? 'PASS' : 'FAIL';

  const WEEKDAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const report = [
    `# AI workout program eval — ${new Date().toISOString().slice(0, 10)}`,
    '',
    `**${verdict}**`,
    '',
    ...summary.map((line) => `- ${line}`),
    '',
    '## Every profile',
    '',
    ...all.flatMap((o) => {
      const r = o.result;
      const { person } = o.c;
      const lines = [
        `### ${o.c.id} · ${person.focus ?? 'no focus'} · ${o.c.experience} · ${o.c.equipment}${o.failure ? ` · **${o.failure}**` : ''}${o.violations.length ? ' · **RULES BROKEN**' : ''}`,
        '',
        o.c.note,
        '',
        `Preference: "${o.c.preference}" · left out ${o.ready.slice.avoidAreas.join(', ') || '—'}${o.ready.injury.conservative ? ' (conservative)' : ''} · cost ${o.costUsd.toFixed(4)} USD · ${o.latencyMs} ms`,
        '',
      ];
      if (r) {
        const name = new Map(r.program.sessions.map((s) => [s.id, s.name]));
        lines.push(
          `**${r.program.name}** — ${r.schedule.map((d) => `${WEEKDAYS[d.weekday]} ${name.get(d.sessionId)}`).join(' · ')}`,
          '',
          r.summary
            ? `"${r.summary.text}" (${r.summary.cited.join(', ')})`
            : `(no summary; the model wrote "${o.output!.summary}", citing ${o.output!.cited.join(', ')})`,
          '',
          `Dropped ${r.dropped}${r.notices.length ? ` · notices ${r.notices.join(', ')}` : ''}`,
          '',
        );
        r.program.sessions.forEach((s, i) => {
          const reason = r.reasons.find((x) => x.sessionId === s.id)?.text;
          lines.push(
            `- **${s.name}** ${reason ? `"${reason}"` : `(no reason; the model wrote "${o.output!.sessions[i]?.reason ?? ''}")`}`,
            ...s.exercises.map(
              (e) =>
                `  - ${e.label}: ${e.sets} × ${e.durationS !== null ? `${e.durationS} s` : `${e.repsMin}-${e.repsMax}`}, rest ${e.restS} s`,
            ),
          );
        });
      }
      for (const v of o.violations) lines.push(`- ✗ ${v}`);
      if (o.strayNumbers.length) lines.push(`- ✗ summary numbers: ${o.strayNumbers.join(', ')}`);
      if (o.verdict) {
        lines.push(
          '',
          `Judge: fit ${o.verdict.fit}, balance ${o.verdict.balance}, texts ${o.verdict.reasonsTrue ? 'true' : '**false**'}${o.verdict.reason ? `: ${o.verdict.reason}` : ''}`,
        );
      }
      if (o.judgeFailure) lines.push('', `Judge failed: ${o.judgeFailure}`);
      lines.push('');
      return lines;
    }),
  ];
  mkdirSync(resolve(here, 'reports'), { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = resolve(here, 'reports', `${day}${subset ? '-subset' : ''}.md`);
  writeFileSync(file, report.join('\n'));

  console.log(`${summary.join('\n')}\nReport: ${file}\n${verdict}`);
  if (!passed && !subset) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
