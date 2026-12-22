import { AiUnavailableError } from '@pt/ai';
import {
  AiJobRunningResponseSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
  CONSENT_VERSION,
  MeResponseSchema,
  WorkoutProgramAiResultSchema,
  WorkoutProgramAiSafetyResponseSchema,
  WorkoutProgramAiSliceSchema,
  type BodyArea,
  type Exercise,
  type MuscleGroup,
  type PlannedActivity,
  type WorkoutProgramAiOutput,
  type WorkoutProgramAiSlice,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  TODAY,
  USER_ID,
  createTestApp,
  profileInput,
  workoutProgramUsage,
  type TestAppOptions,
} from '../../test/fakes';

/** `POST /me/workout-programs/ai` (spec 030) and the `workout_program` job it starts (spec 028). */

const EMAIL = 'ana@example.com';
const REQUEST_ID = 'c0000000-0000-4000-8000-000000000001';

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

// ── A small catalog with load areas ──────────────────────────────────────────────────────────────

let next = 1;
const exercise = (
  key: string,
  primaryMuscles: MuscleGroup[],
  loadAreas: BodyArea[],
  tracking: Exercise['tracking'] = 'weight_reps',
): Exercise => ({
  id: `e2000000-0000-4000-8000-${String(next++).padStart(12, '0')}`,
  key,
  origin: 'catalog',
  nameEs: `es ${key}`,
  nameEn: `en ${key}`,
  synonymsEs: [],
  synonymsEn: [],
  tracking,
  category: tracking === 'distance_duration' ? 'cardio' : 'strength',
  primaryMuscles,
  secondaryMuscles: [],
  equipment: ['barbell'],
  loadAreas,
  popularity: 5,
  source: 'free-exercise-db',
});

function programCatalog(): Exercise[] {
  return [
    exercise('press-banca', ['chest'], ['shoulder', 'elbow']),
    exercise('remo-barra', ['back'], ['elbow', 'lower_back']),
    exercise('press-militar', ['shoulders'], ['shoulder']),
    exercise('jalon-pecho', ['back'], ['shoulder']),
    exercise('curl-barra', ['biceps'], ['elbow']),
    exercise('triceps-polea', ['triceps'], ['elbow']),
    exercise('elevaciones-laterales', ['shoulders'], ['shoulder']),
    exercise('plancha', ['core'], [], 'duration'),
    exercise('sentadilla', ['quads'], ['knee', 'hip']),
    exercise('prensa', ['quads'], ['knee']),
    exercise('peso-muerto-rumano', ['hamstrings'], ['lower_back', 'hip']),
    exercise('hip-thrust', ['glutes'], ['hip']),
    exercise('curl-femoral', ['hamstrings'], ['knee']),
    exercise('gemelos', ['calves'], ['ankle_foot']),
    exercise('crunch', ['core'], ['neck'], 'reps'),
    exercise('cinta', ['quads'], ['knee'], 'distance_duration'),
  ];
}

const GYM: PlannedActivity = {
  kind: 'strength',
  label: null,
  sessionsPerWeek: 3,
  minutesPerSession: 60,
  intensity: 'moderate',
  days: [
    { weekday: 1, startMinute: 1110, isMatch: false },
    { weekday: 3, startMinute: 1110, isMatch: false },
    { weekday: 5, startMinute: null, isMatch: false },
  ],
};

// ── Setup ─────────────────────────────────────────────────────────────────────────────────────────

/** A consented user with a profile and a strength activity, on the lab list unless `lab: false`. */
async function setup(
  options: TestAppOptions & { lab?: boolean; profile?: Parameters<typeof profileInput>[0] } = {},
) {
  const t = await createTestApp(options);
  t.store.invites.add(EMAIL);
  if (options.lab !== false) t.store.labInvites.add(EMAIL);
  t.store.exerciseCatalog = programCatalog();
  expect(
    (await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION })).status,
  ).toBe(204);
  const res = await t.call(
    'PUT',
    '/me/profile',
    profileInput({ plannedActivities: [GYM], trainingFocus: 'hypertrophy', ...options.profile }),
  );
  expect(res.status).toBe(200);
  return { ...t, labToken: await t.tokens.sign({ email: EMAIL }) };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const body = (over: object = {}) => ({
  experience: 'intermediate',
  equipment: 'full_gym',
  injury: null,
  preference: 'quiero mejorar en press de banca',
  locale: 'es',
  localDate: TODAY,
  clientRequestId: REQUEST_ID,
  ...over,
});

const start = (t: Setup, over: object = {}, bearer: string | null = t.labToken) =>
  t.call('POST', '/me/workout-programs/ai', body(over), bearer);

const pick = (key: string) => ({
  key,
  sets: 3,
  repsMin: key === 'plancha' ? null : 8,
  repsMax: key === 'plancha' ? null : 12,
  durationS: key === 'plancha' ? 40 : null,
  restS: 90,
});

/** The model's answer: an upper and a lower session from the allowed list, cited summary. */
function twoSessions(slice: WorkoutProgramAiSlice): WorkoutProgramAiOutput {
  const allowed = new Set(slice.exercises.map((e) => e.key));
  const keep = (keys: string[]) => keys.filter((k) => allowed.has(k)).map(pick);
  return {
    name: 'Torso y pierna',
    summary: 'Cada músculo trabaja 2 días por semana [g-frequency-01].',
    cited: [],
    sessions: [
      {
        name: 'Torso',
        reason: 'Empuje y tirón juntos',
        exercises: keep(['press-banca', 'remo-barra', 'press-militar', 'jalon-pecho']),
      },
      {
        name: 'Pierna',
        reason: 'Cadena anterior y posterior',
        exercises: keep(['peso-muerto-rumano', 'hip-thrust', 'gemelos', 'plancha']),
      },
    ],
    schedule: [
      { weekday: 1, session: 1 },
      { weekday: 3, session: 2 },
      { weekday: 5, session: 1 },
    ],
  };
}

async function jobOf(t: Setup, jobId: string) {
  const res = await t.call('GET', `/me/ai-jobs/${jobId}`, undefined, t.labToken);
  expect(res.status).toBe(200);
  return AiJobStartResponseSchema.parse(await res.json()).job;
}

const KNEE = { bothering: true, areas: ['knee'], signs: [], willSeeProfessional: null };

// ── Tests ─────────────────────────────────────────────────────────────────────────────────────────

describe('POST /me/workout-programs/ai (spec 030 AC4–AC9, AC15)', () => {
  it('answers 202 with the job; the model sees the slice; core gives the result', async () => {
    const t = await setup();
    t.workoutProgram.answer = twoSessions;
    const res = await start(t);
    expect(res.status).toBe(202);
    const { job } = AiJobStartResponseSchema.parse(await res.json());
    expect(job).toMatchObject({ kind: 'workout_program', status: 'running' });
    await t.settle();

    // AC15: what the model saw is the stored snapshot, without personal data.
    const [call] = t.workoutProgram.calls;
    const slice = WorkoutProgramAiSliceSchema.parse(call?.slice);
    expect(call?.flags).toEqual([]);
    expect(slice.preference).toBe('quiero mejorar en press de banca');
    expect(slice.gym.days.map((d) => d.weekday)).toEqual([1, 3, 5]);
    expect(slice.exercises.map((e) => e.key)).not.toContain('cinta');
    expect(JSON.stringify(slice)).not.toMatch(/ana@example|1991|"weightKg"|"birthDate"|"sex"/);
    const stored = t.store.aiJobs.jobs[0];
    expect(stored?.snapshot).toEqual(slice);
    expect(stored?.input).toMatchObject({ experience: 'intermediate', injury: null });
    expect(stored?.input).not.toHaveProperty('clientRequestId');

    // AC9, AC10: the result is the program core checked and placed.
    const done = await jobOf(t, job.id);
    expect(done).toMatchObject({ status: 'succeeded', failure: null });
    const result = WorkoutProgramAiResultSchema.parse(done.result);
    expect(result.program.name).toBe('Torso y pierna');
    expect(result.program.sessions.map((s) => s.name)).toEqual(['Torso', 'Pierna']);
    expect(result.program.sessions[0]?.exercises[0]?.label).toBe('es press-banca');
    expect(result.schedule.map((d) => d.weekday)).toEqual([1, 3, 5]);
    expect(result.summary).toEqual({
      text: 'Cada músculo trabaja 2 días por semana.',
      cited: ['g-frequency-01'],
    });
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([
      { feature: 'workout_program', status: 'ok', jobId: job.id },
    ]);
  });

  it('leaves out the exercises of a painful area, and passes the flags to the guideline tool (AC7)', async () => {
    const t = await setup({ profile: { injuries: 'rodilla' } });
    // A memory never brings an avoided exercise back (spec 032 AC14, AC16).
    t.store.memory.remember(USER_ID, [
      { category: 'training', text: 'Te encanta la prensa' },
      { category: 'food', text: 'Te gusta el picante' },
    ]);
    t.workoutProgram.answer = (slice) => {
      const out = twoSessions(slice);
      // The model insists on a knee exercise: core drops it.
      out.sessions[1]!.exercises.push(pick('prensa'));
      return out;
    };
    const { job } = AiJobStartResponseSchema.parse(await (await start(t, { injury: KNEE })).json());
    await t.settle();
    const slice = WorkoutProgramAiSliceSchema.parse(t.workoutProgram.calls[0]?.slice);
    expect(slice.avoidAreas).toEqual(['knee']);
    expect(slice.memories).toEqual([{ category: 'training', text: 'Te encanta la prensa' }]);
    expect(slice.exercises.map((e) => e.key)).not.toContain('sentadilla');
    expect(t.workoutProgram.calls[0]?.flags).toContain('injury');
    const result = WorkoutProgramAiResultSchema.parse((await jobOf(t, job.id)).result);
    expect(result.injury).toMatchObject({ outcome: 'clear', areas: ['knee'] });
    expect(result.dropped).toBe(1);
    const knee = new Set(
      programCatalog()
        .filter((e) => e.loadAreas.includes('knee'))
        .map((e) => e.key),
    );
    const labels = result.program.sessions.flatMap((s) => s.exercises.map((e) => e.label));
    expect(labels.some((l) => knee.has(l.replace('es ', '')))).toBe(false);
    // The warning answers stay in the job's input only.
    expect(t.store.aiJobs.jobs[0]?.input).toMatchObject({ injury: KNEE });
  });

  it('answers 400 injury_screen_required without the screen, and 403 for a stop (AC6)', async () => {
    const t = await setup({ profile: { injuries: 'espalda' } });
    const missing = await start(t);
    expect(missing.status).toBe(400);
    expect((await errorOf(missing)).code).toBe('injury_screen_required');
    const asks = await start(t, { injury: { ...KNEE, signs: ['swelling'] } });
    expect((await errorOf(asks)).code).toBe('injury_screen_required');
    const stop = await start(t, {
      injury: {
        bothering: true,
        areas: ['lower_back'],
        signs: ['nerve'],
        willSeeProfessional: null,
      },
    });
    expect(stop.status).toBe(403);
    expect((await errorOf(stop)).code).toBe('programs_unavailable');
    expect(t.store.aiJobs.jobs).toEqual([]);
  });

  it('fails the job with invalid_output when core finds the answer invalid (AC13)', async () => {
    const t = await setup();
    t.workoutProgram.answer = () => ({
      name: 'X',
      summary: '',
      cited: [],
      sessions: [{ name: 'A', reason: '', exercises: ['x', 'y', 'press-banca'].map(pick) }],
      schedule: [],
    });
    const { job } = AiJobStartResponseSchema.parse(await (await start(t)).json());
    await t.settle();
    expect(await jobOf(t, job.id)).toMatchObject({ status: 'failed', failure: 'invalid_output' });
  });

  it('fails the job with ai_unavailable and records the failed call (AC13)', async () => {
    const t = await setup();
    t.workoutProgram.answer = new AiUnavailableError(
      'error',
      workoutProgramUsage('error'),
      'workout_program: time-out',
    );
    const { job } = AiJobStartResponseSchema.parse(await (await start(t)).json());
    await t.settle();
    expect(await jobOf(t, job.id)).toMatchObject({ status: 'failed', failure: 'ai_unavailable' });
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([
      { feature: 'workout_program', status: 'error', jobId: job.id },
    ]);
  });

  it('answers 409 job_running with the running job to a second start', async () => {
    const t = await setup();
    let release: () => void = () => undefined;
    t.deps.chooseWorkoutProgram = async (input) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { output: twoSessions(input.slice), usage: workoutProgramUsage() };
    };
    const first = AiJobStartResponseSchema.parse(await (await start(t)).json()).job;
    const res = await start(t, { clientRequestId: 'c0000000-0000-4000-8000-000000000002' });
    expect(res.status).toBe(409);
    expect(AiJobRunningResponseSchema.parse(await res.json())).toMatchObject({
      code: 'job_running',
      job: { id: first.id },
    });
    release();
    await t.settle();
  });

  it('answers 429 ai_cap_reached once the day’s AI program is used (beta_premium: 1)', async () => {
    const t = await setup({ lab: false, premiumAiAccess: 'beta' });
    t.workoutProgram.answer = twoSessions;
    expect((await start(t)).status).toBe(202);
    await t.settle();
    const res = await start(t, { clientRequestId: 'c0000000-0000-4000-8000-000000000003' });
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('ai_cap_reached');
  });

  it('gives the safety reply to a preference with a safety term: no job, no use (spec 021 D8)', async () => {
    const t = await setup();
    t.workoutProgram.answer = twoSessions;
    const res = await start(t, {
      preference: 'entrenar para vomitar después de cenar a propósito',
    });
    expect(res.status).toBe(200);
    expect(WorkoutProgramAiSafetyResponseSchema.parse(await res.json())).toEqual({
      status: 'safety',
      kind: 'support',
      flagsChanged: true,
    });
    expect(t.store.aiJobs.jobs).toEqual([]);
    expect(t.workoutProgram.calls).toEqual([]);
    const me = MeResponseSchema.parse(await (await t.call('GET', '/me')).json());
    expect(me.profile?.safetyFlags).toContain('ed_soft_stop');
    // Then programs are not offered (AC4).
    const again = await start(t, { preference: '' });
    expect(again.status).toBe(403);
    expect((await errorOf(again)).code).toBe('programs_unavailable');
  });

  it('answers 403 programs_unavailable in pregnancy, before the cap (AC4)', async () => {
    const t = await setup({ profile: { healthFlags: ['pregnancy'] } });
    const res = await start(t);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('programs_unavailable');
  });

  it('answers 403 not_entitled on a plan without AI programs, before anything else', async () => {
    const t = await setup({ lab: false, profile: { healthFlags: ['pregnancy'] } });
    const res = await start(t);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('not_entitled');
  });

  it('answers 400 without a strength activity, or with a long preference', async () => {
    const t = await setup({ profile: { plannedActivities: [] } });
    const none = await start(t);
    expect(none.status).toBe(400);
    expect((await errorOf(none)).fields).toEqual({ plannedActivities: 'no_strength' });
    const long = await start(t, { preference: 'a'.repeat(201) });
    expect((await errorOf(long)).code).toBe('validation_error');
  });

  it('answers 401 without a session and 403 without the consent', async () => {
    const t = await setup();
    expect((await start(t, {}, null)).status).toBe(401);
    const fresh = await createTestApp();
    const res = await fresh.call('POST', '/me/workout-programs/ai', body());
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});
