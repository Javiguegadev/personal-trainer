import { randomUUID } from 'node:crypto';
import { AiUnavailableError } from '@pt/ai';
import {
  AdaptationDecisionResponseSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
  CONSENT_VERSION,
  ExportResponseSchema,
  TrainingAdaptationAiResultSchema,
  TrainingAdaptationAiSliceSchema,
  TrainingAdaptationResponseSchema,
  type Exercise,
  type Program,
  type TrainingAdaptationAiOutput,
  type TrainingAdaptationAiSlice,
  type Workout,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { describe, expect, it } from 'vitest';
import {
  OTHER_USER_ID,
  TODAY,
  USER_ID,
  adaptationUsage,
  createTestApp,
  profileInput,
  type TestAppOptions,
} from '../../test/fakes';
import { linked, workout } from '../../test/pro-fixtures';

/** Adaptive training (spec 031): the weekly proposal, its explanation job and the user's decision. */

const EMAIL = 'ana@example.com';
/** Today is Wednesday 2026-11-11: the reviewed week is 2–8 November. */
const WEEK = '2026-11-02';
const BASE = '/me/training-adaptation';
const PRESS = 'e3000000-0000-4000-8000-000000000001';
const ROW = 'e3000000-0000-4000-8000-000000000002';
const INCLINE = 'e3000000-0000-4000-8000-000000000003';
const SESSION = 'e3000000-0000-4000-8000-000000000010';
const PROGRAM = 'e3000000-0000-4000-8000-000000000011';

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

const exercise = (id: string, key: string, over: Partial<Exercise> = {}): Exercise => ({
  id,
  key,
  origin: 'catalog',
  nameEs: `es ${key}`,
  nameEn: `en ${key}`,
  synonymsEs: [],
  synonymsEn: [],
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  equipment: ['barbell'],
  loadAreas: ['shoulder'],
  popularity: 5,
  source: 'free-exercise-db',
  ...over,
});
const CATALOG = [
  exercise(PRESS, 'press-banca'),
  exercise(ROW, 'remo-barra', { primaryMuscles: ['back'], loadAreas: ['lower_back'] }),
  exercise(INCLINE, 'press-inclinado'),
];

const programExercise = (exerciseId: string, label: string) => ({
  exerciseId,
  label,
  tracking: 'weight_reps' as const,
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  durationS: null,
  restS: 120,
});
const program = (): Program => ({
  id: PROGRAM,
  name: 'Mi rutina',
  origin: 'user',
  templateKey: null,
  aiJobId: null,
  sessions: [
    {
      id: SESSION,
      name: 'Torso',
      exercises: [programExercise(PRESS, 'es press-banca'), programExercise(ROW, 'es remo-barra')],
    },
  ],
  recordedAt: '2026-10-01T10:00:00.000Z',
});

type Sets = [kg: number, reps: number];
const logged = (date: string, press: Sets, row: Sets, over: Partial<Workout> = {}): Workout => ({
  ...workout(date),
  programSessionId: SESSION,
  exercises: (
    [
      [PRESS, 'es press-banca', press],
      [ROW, 'es remo-barra', row],
    ] as const
  ).map(([exerciseId, label, [weightKg, reps]]) => ({
    exerciseId,
    label,
    tracking: 'weight_reps' as const,
    sets: [1, 2, 3].map((setNumber) => ({
      setNumber,
      reps,
      weightKg,
      durationS: null,
      distanceM: null,
      restS: null,
    })),
  })),
  ...over,
});

const DAYS = ['2026-10-27', '2026-10-30', '2026-11-03', '2026-11-06'];
/** The press reaches the top of its range; the row is still climbing. */
const RAISING = DAYS.map((d, i) => logged(d, [60, 12], [50, 8 + i]));
/** The press has not moved for four weeks: eight sessions of 60 kg × 10. */
const STALLED = [0, 1, 2, 3]
  .flatMap((w) => [1, 4].map((d) => addDays('2026-10-12', 7 * w + d)))
  .map((d, i) => logged(d, [60, 10], [40 + i, 9]));

async function setup(
  options: TestAppOptions & {
    lab?: boolean;
    profile?: Parameters<typeof profileInput>[0];
    workouts?: Workout[];
    withProgram?: boolean;
  } = {},
) {
  const t = await createTestApp(options);
  t.store.invites.add(EMAIL);
  if (options.lab !== false) t.store.labInvites.add(EMAIL);
  t.store.exerciseCatalog = CATALOG;
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  const saved = await t.call('PUT', '/me/profile', profileInput(options.profile));
  expect(saved.status).toBe(200);
  if (options.withProgram !== false) await t.store.upsertProgram(USER_ID, program());
  for (const w of options.workouts ?? RAISING) await t.store.upsertWorkout(USER_ID, w);
  return { ...t, labToken: await t.tokens.sign({ email: EMAIL }) };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const get = (t: Setup, token: string | null = t.labToken) =>
  t.call('GET', `${BASE}?today=${TODAY}`, undefined, token);
const read = async (t: Setup) => {
  const res = await get(t);
  expect(res.status).toBe(200);
  return TrainingAdaptationResponseSchema.parse(await res.json());
};
const explain = (t: Setup, over: object = {}, week = WEEK, token: string | null = t.labToken) =>
  t.call(
    'POST',
    `${BASE}/${week}/explain`,
    { clientRequestId: randomUUID(), locale: 'es', ...over },
    token,
  );
const decide = (t: Setup, body: object, week = WEEK, token: string | null = t.labToken) =>
  t.call('POST', `${BASE}/${week}/decision`, { today: TODAY, locale: 'es', ...body }, token);
const accept = (t: Setup, changeIds: string[]) => decide(t, { decision: 'accept', changeIds });
const undo = (t: Setup, week = WEEK, token: string | null = t.labToken) =>
  t.call('DELETE', `${BASE}/${week}/decision`, undefined, token);
const decided = async (res: Response) => {
  expect(res.status).toBe(200);
  return AdaptationDecisionResponseSchema.parse(await res.json());
};
const pressOf = (p: Program | null) => p?.sessions[0]?.exercises[0];

const words = (slice: TrainingAdaptationAiSlice): TrainingAdaptationAiOutput => ({
  summary: 'Esta semana subes donde ya llegas al tope de repeticiones.',
  cited: [],
  reasons: slice.changes.map(({ ref }) => ({ ref, text: 'Lo has hecho bien varias sesiones.' })),
  swaps: slice.changes
    .filter((c) => c.kind === 'swap')
    .map(({ ref, candidates }) => ({ ref, key: candidates[0]?.key ?? null })),
});

// ── GET ──────────────────────────────────────────────────────────────────────────────────────────

describe('GET /me/training-adaptation (spec 031 AC1–AC6)', () => {
  it('computes the proposal of the last complete week once and keeps it', async () => {
    const t = await setup();
    const first = await read(t);
    expect(first).toMatchObject({ deload: null, managedByProfessional: false });
    expect(first.adaptation).toMatchObject({
      weekStart: WEEK,
      programId: PROGRAM,
      status: 'proposed',
      changes: [{ kind: 'raise_weight', id: PRESS, fromKg: 60, toKg: 62.5, reps: 8 }],
      aiJobId: null,
      texts: null,
    });
    await t.store.upsertWorkout(USER_ID, logged('2026-11-10', [40, 6], [40, 6]));
    expect(await read(t)).toEqual(first);
    expect(t.store.adaptations.rows).toHaveLength(1);
  });

  it('answers null without a routine or with fewer than three sessions, and stores nothing', async () => {
    const few = await setup({ workouts: RAISING.slice(3) });
    expect((await read(few)).adaptation).toBeNull();
    const none = await setup({ withProgram: false });
    expect((await read(none)).adaptation).toBeNull();
    expect([...few.store.adaptations.rows, ...none.store.adaptations.rows]).toEqual([]);
  });

  it('gives no proposal while a professional has the training scope (AC6)', async () => {
    const t = await setup();
    await linked(t, ['training']);
    expect(await read(t)).toEqual({
      adaptation: null,
      deload: null,
      managedByProfessional: true,
    });
    expect(t.store.adaptations.rows).toEqual([]);
  });

  it('keeps the proposal with a professional of nutrition only', async () => {
    const t = await setup();
    await linked(t, ['nutrition']);
    expect((await read(t)).adaptation?.changes).toHaveLength(1);
  });

  it('answers 400, 401 and 403', async () => {
    const t = await setup();
    expect((await t.call('GET', `${BASE}?today=2026-10-01`, undefined, t.labToken)).status).toBe(
      400,
    );
    expect((await get(t, null)).status).toBe(401);
    const beta = await setup({ lab: false });
    const refused = await get(beta);
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).code).toBe('not_entitled');
  });

  it('answers 403 programs_unavailable on every route for a profile without programs (AC15)', async () => {
    const t = await setup();
    t.store.rows(USER_ID).profile!.safetyFlags = ['pregnancy'];
    for (const res of [
      await get(t),
      await explain(t),
      await decide(t, { decision: 'reject' }),
      await undo(t),
    ]) {
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe('programs_unavailable');
    }
  });
});

// ── Explain ──────────────────────────────────────────────────────────────────────────────────────

describe('POST /me/training-adaptation/{weekStart}/explain (AC7, AC8, AC18)', () => {
  it('runs one job a week, keeps its texts and pick, and sends no personal data', async () => {
    const t = await setup({ workouts: STALLED });
    const { adaptation } = await read(t);
    expect(adaptation?.changes).toMatchObject([
      { kind: 'swap', id: PRESS, to: null, candidates: [{ exerciseId: INCLINE }] },
    ]);
    t.adaptationModel.answer = words;
    const res = await explain(t);
    expect(res.status).toBe(202);
    const { job } = AiJobStartResponseSchema.parse(await res.json());
    await t.settle();

    const slice = TrainingAdaptationAiSliceSchema.parse(t.adaptationModel.calls[0]?.slice);
    expect(JSON.stringify(slice)).not.toMatch(
      /ana@example|1991|birthDate|bodyWeight|injur|sleep|\d{4}-\d{2}-\d{2}/i,
    );
    const stored = t.store.aiJobs.jobs[0];
    expect(stored?.snapshot).toEqual(slice);
    expect(stored?.input).toEqual({ weekStart: WEEK, locale: 'es' });
    expect(TrainingAdaptationAiResultSchema.parse(stored?.result).picks).toEqual([
      { changeId: PRESS, to: { exerciseId: INCLINE, label: 'es press-inclinado' } },
    ]);

    const after = (await read(t)).adaptation;
    expect(after).toMatchObject({
      aiJobId: job.id,
      changes: [{ kind: 'swap', to: { exerciseId: INCLINE } }],
      texts: { reasons: [{ changeId: PRESS }] },
    });
    expect(after?.texts?.summary?.text).toContain('Esta semana subes');

    // A second start of the week answers the same job, without another call.
    const again = AiJobStartResponseSchema.parse(await (await explain(t)).json());
    expect(again.job.id).toBe(job.id);
    expect(again.job.status).toBe('succeeded');
    expect(t.adaptationModel.calls).toHaveLength(1);
    expect(t.store.rows(USER_ID).aiUsage).toMatchObject([
      { feature: 'training_adaptation', status: 'ok', jobId: job.id },
    ]);
  });

  it('leaves the proposal without texts when the model fails, and does not try again', async () => {
    const t = await setup();
    await read(t);
    t.adaptationModel.answer = new AiUnavailableError('error', adaptationUsage('error'), 'down');
    expect((await explain(t)).status).toBe(202);
    await t.settle();
    expect((await read(t)).adaptation).toMatchObject({ status: 'proposed', texts: null });
    const again = AiJobStartResponseSchema.parse(await (await explain(t)).json());
    expect(again.job).toMatchObject({ status: 'failed', failure: 'ai_unavailable' });
    expect(t.adaptationModel.calls).toHaveLength(1);
  });

  it('does not write the words of a job on a proposal decided meanwhile', async () => {
    const t = await setup();
    await read(t);
    t.adaptationModel.answer = (slice) => {
      // "Ahora no" while the model writes.
      t.store.adaptations.rows[0]!.status = 'rejected';
      return words(slice);
    };
    await explain(t);
    await t.settle();
    expect((await read(t)).adaptation).toMatchObject({ status: 'rejected', texts: null });
  });

  it('answers 400, 401, 403 and 404', async () => {
    const t = await setup();
    expect((await explain(t)).status).toBe(404);
    expect((await explain(t, {}, '2026-11-03')).status).toBe(400);
    expect((await explain(t, { locale: 'fr' })).status).toBe(400);
    expect((await explain(t, {}, WEEK, null)).status).toBe(401);
    expect((await explain(await setup({ lab: false }))).status).toBe(403);
    await read(t);
    await decide(t, { decision: 'reject' });
    expect((await explain(t)).status).toBe(404);
  });
});

// ── Decision and undo ────────────────────────────────────────────────────────────────────────────

describe('the decision (AC10, AC12–AC14)', () => {
  it('applies the change to the routine; the undo gives back what was there', async () => {
    const t = await setup();
    await read(t);
    const { adaptation, program: written, deload } = await decided(await accept(t, [PRESS]));
    expect(adaptation).toMatchObject({ status: 'accepted', appliedIds: [PRESS] });
    expect(deload).toBeNull();
    expect(pressOf(written)?.next).toMatchObject({ weightKg: 62.5, reps: 8, durationS: null });
    expect(written?.sessions[0]?.exercises[1]).not.toHaveProperty('next');
    expect(await t.store.getProgram(USER_ID)).toEqual(written);

    const twice = await accept(t, [PRESS]);
    expect(twice.status).toBe(409);
    expect((await errorOf(twice)).code).toBe('adaptation_decided');

    const back = await decided(await undo(t));
    expect(back.adaptation).toMatchObject({ status: 'proposed', appliedIds: [], decidedAt: null });
    expect(back.program?.sessions).toEqual(program().sessions);
    // Open again: it can be decided again.
    await decided(await accept(t, [PRESS]));
  });

  it('writes nothing on "Ahora no", which can be undone too', async () => {
    const t = await setup();
    await read(t);
    const res = await decided(await decide(t, { decision: 'reject' }));
    expect(res.adaptation).toMatchObject({ status: 'rejected', appliedIds: [] });
    expect(res.program).toEqual(program());
    expect((await decided(await undo(t))).adaptation.status).toBe('proposed');
  });

  it('applies the picked swap only', async () => {
    const t = await setup({ workouts: STALLED });
    await read(t);
    // Without a pick the swap cannot be applied.
    expect((await accept(t, [PRESS])).status).toBe(409);
    t.adaptationModel.answer = words;
    await explain(t);
    await t.settle();
    const { program: written } = await decided(await accept(t, [PRESS]));
    expect(pressOf(written)).toMatchObject({ exerciseId: INCLINE, label: 'es press-inclinado' });
  });

  it('starts a lighter week of seven days from today (AC12)', async () => {
    const t = await setup({ workouts: RAISING.map((w) => ({ ...w, sessionRpe: 9 })) });
    for (const localDate of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) {
      await t.store.upsertCheckin(USER_ID, {
        localDate,
        sleepMinutes: 300,
        stress: 'high',
        workShift: null,
        shiftStartMinute: null,
        shiftEndMinute: null,
        source: 'manual',
        recordedAt: `${localDate}T08:00:00.000Z`,
      });
    }
    expect((await read(t)).adaptation?.changes).toEqual([{ kind: 'deload', id: 'deload' }]);
    const week = { from: TODAY, to: '2026-11-17' };
    expect((await decided(await accept(t, ['deload']))).deload).toEqual(week);
    expect((await read(t)).deload).toEqual(week);
    expect((await decided(await undo(t))).deload).toBeNull();
  });

  it('answers adaptation_stale when the routine or the proposal is no longer the same (AC14)', async () => {
    const t = await setup();
    await read(t);
    const edited = program();
    edited.sessions[0]!.exercises[0]!.repsMax = 10;
    await t.store.upsertProgram(USER_ID, { ...edited, recordedAt: '2026-11-11T09:00:00.000Z' });
    const changed = await accept(t, [PRESS]);
    expect(changed.status).toBe(409);
    expect((await errorOf(changed)).code).toBe('adaptation_stale');
    expect((await read(t)).adaptation?.status).toBe('proposed');
    expect((await accept(t, [ROW])).status).toBe(409);

    // An undo after an edit of the routine would lose that edit.
    const other = await setup();
    await read(other);
    const { program: written } = await decided(await accept(other, [PRESS]));
    await other.store.upsertProgram(USER_ID, {
      ...written!,
      name: 'Otra',
      recordedAt: '2026-11-11T12:00:00.000Z',
    });
    const late = await undo(other);
    expect(late.status).toBe(409);
    expect((await errorOf(late)).code).toBe('adaptation_stale');
  });

  it('answers 400, 401, 403 and 404', async () => {
    const t = await setup();
    expect((await accept(t, [PRESS])).status).toBe(404);
    expect((await undo(t)).status).toBe(404);
    await read(t);
    expect((await accept(t, [])).status).toBe(400);
    expect((await decide(t, { decision: 'reject', today: '2026-10-01' })).status).toBe(400);
    expect((await decide(t, { decision: 'reject' }, '2026-11-03')).status).toBe(400);
    expect((await undo(t, '2026-11-03')).status).toBe(400);
    expect((await undo(t)).status).toBe(409);
    expect((await decide(t, { decision: 'reject' }, WEEK, null)).status).toBe(401);
    expect((await undo(t, WEEK, null)).status).toBe(401);
    const beta = await setup({ lab: false });
    expect((await decide(beta, { decision: 'reject' })).status).toBe(403);
    expect((await undo(beta)).status).toBe(403);
    // Another user's proposal does not exist for this one.
    t.store.adaptations.rows.forEach((r) => (r.userId = OTHER_USER_ID));
    expect((await decide(t, { decision: 'reject' })).status).toBe(404);
  });
});

describe('the data of the account (AC18)', () => {
  it('exports the proposals and deletes them with the account', async () => {
    const t = await setup();
    await read(t);
    await decided(await accept(t, [PRESS]));
    const res = await t.call('GET', '/me/export', undefined, t.labToken);
    const exported = ExportResponseSchema.parse(await res.json());
    expect(exported.trainingAdaptations).toMatchObject([
      { weekStart: WEEK, status: 'accepted', appliedIds: [PRESS], deload: null },
    ]);
    expect((await t.call('DELETE', '/me', undefined, t.labToken)).status).toBe(204);
    expect(t.store.adaptations.rows).toEqual([]);
  });
});
