import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  hasSavedAccount,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
} from './app';

/**
 * The weekly training proposal of spec 031 on the web build with the mock backend: the changes come from
 * `@pt/core`, and fixed texts take Claude's place in the job. A routine with one session and four weeks
 * of it (Tuesdays and Fridays) are written into the mock server; today is Monday 21 December 2026, so
 * the reviewed week is 14 to 20 December.
 */
const MONDAY = new Date('2026-12-21T12:00:00+01:00');
const DATES = [
  '2026-11-24',
  '2026-11-27',
  '2026-12-01',
  '2026-12-04',
  '2026-12-08',
  '2026-12-11',
  '2026-12-15',
  '2026-12-18',
];
/** Must match the keys of packages/api-client/src/mock. */
const MOCK_DB_KEY = 'pt.mock-db.v26';
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';
const MOCK_ADAPTATION_KEY = 'pt.mock-training-adaptation.v1';

/** Exercises of the mock catalog. */
const exerciseId = (n: number) => `00000000-0000-4000-a000-${n.toString(16).padStart(12, '0')}`;
const PRESS = { id: exerciseId(1), label: 'Press de banca' };
const ROW = { id: exerciseId(12), label: 'Remo con barra' };
const SQUAT = { id: exerciseId(31), label: 'Sentadilla' };

interface StoredRecord {
  programs: {
    sessions: {
      exercises: { label: string; next?: { weightKg: number | null } | null }[];
    }[];
  }[];
  trainingAdaptations: { status: string; appliedIds: string[] }[];
  aiJobs: { kind: string; snapshot: Record<string, unknown> }[];
}

interface History {
  /** Weight and reps of every set, by exercise: the same in every session, or the reps of each one. */
  lifts: { id: string; label: string; weightKg: number; reps: number | number[] }[];
  rpe?: number;
  /** Days of the reviewed week with 5 h of sleep and high stress. */
  tiredDays?: number;
}

/** The press is stalled in the middle of its range; the row and the squat reach the top. */
const PROGRESS: History = {
  lifts: [
    { ...PRESS, weightKg: 60, reps: 10 },
    { ...ROW, weightKg: 50, reps: 12 },
    { ...SQUAT, weightKg: 80, reps: 12 },
  ],
};

async function seed(page: Page, history: History): Promise<void> {
  await page.evaluate(
    ({ key, dates, h }) => {
      interface Row {
        profile: { equipmentAccess: string | null; trainingExperience: string | null };
        programs: unknown[];
        workouts: unknown[];
        checkins: unknown[];
      }
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, Row>;
      const record = Object.values(db)[0]!;
      record.profile.equipmentAccess = 'full_gym';
      record.profile.trainingExperience = 'intermediate';
      const sessionId = crypto.randomUUID();
      record.programs = [
        {
          id: crypto.randomUUID(),
          name: 'Mi rutina',
          origin: 'user',
          templateKey: null,
          aiJobId: null,
          sessions: [
            {
              id: sessionId,
              name: 'Cuerpo completo',
              exercises: h.lifts.map((l) => ({
                exerciseId: l.id,
                label: l.label,
                tracking: 'weight_reps',
                sets: 3,
                repsMin: 8,
                repsMax: 12,
                durationS: null,
                restS: 120,
              })),
            },
          ],
          recordedAt: '2026-11-20T10:00:00.000Z',
          deletedAt: null,
        },
      ];
      record.workouts = dates.map((localDate, day) => ({
        id: crypto.randomUUID(),
        localDate,
        kind: 'gym',
        activity: null,
        name: 'Cuerpo completo',
        startedAt: `${localDate}T17:00:00.000Z`,
        minutes: 60,
        sessionRpe: h.rpe ?? null,
        inputMethod: 'program',
        programSessionId: sessionId,
        plannedWorkoutId: null,
        exercises: h.lifts.map((l) => ({
          exerciseId: l.id,
          label: l.label,
          tracking: 'weight_reps',
          sets: [1, 2, 3].map((setNumber) => ({
            setNumber,
            reps: typeof l.reps === 'number' ? l.reps : l.reps[day],
            weightKg: l.weightKg,
            durationS: null,
            distanceM: null,
            restS: null,
          })),
        })),
        importPlatform: null,
        originName: null,
        recordedAt: `${localDate}T18:00:00.000Z`,
        deleted: false,
      }));
      record.checkins = Array.from({ length: h.tiredDays ?? 0 }, (_, i) => ({
        localDate: `2026-12-${14 + i}`,
        sleepMinutes: 300,
        stress: 'high',
        workShift: null,
        shiftStartMinute: null,
        shiftEndMinute: null,
        source: 'manual',
        recordedAt: `2026-12-${14 + i}T08:00:00.000Z`,
        deletedAt: null,
      }));
      localStorage.setItem(key, JSON.stringify(db));
    },
    { key: MOCK_DB_KEY, dates: DATES, h: history },
  );
}

/** An account with its history, on Today. */
async function openWithHistory(
  page: Page,
  email: string,
  history: History,
  mock: { plan?: string; stepMs?: number; fail?: string | null } = {},
): Promise<Locator> {
  const { plan = 'beta_premium', stepMs = 200, fail = null } = mock;
  await page.addInitScript(
    (entries) => entries.forEach(([key, value]) => localStorage.setItem(key!, value!)),
    [
      [MOCK_PLAN_KEY, JSON.stringify({ plan })],
      [MOCK_ADAPTATION_KEY, JSON.stringify({ stepMs, fail })],
    ],
  );
  await page.clock.setSystemTime(MONDAY);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 34,
    height: { cm: '166' },
    weight: '61',
    job: 'sedentary',
    training: [{ kind: 'strength', timesPerWeek: 2 }],
    goal: 'maintain',
    focus: 'hypertrophy',
  });
  await form.getByTestId('form-continue').click();
  await confirmSummary(page);
  await expect.poll(() => hasSavedAccount(page)).toBe(true);
  await seed(page, history);
  await page.goto('/');
  return screen(page, 'today-screen');
}

async function openProposal(page: Page, tab: Locator): Promise<Locator> {
  await tab.getByTestId('adaptation-open').click();
  return screen(page, 'adaptation-screen');
}

async function stored(page: Page): Promise<StoredRecord> {
  return (await mockRecord<StoredRecord>(page))!;
}

const change = (proposal: Locator, id: string, part = '') =>
  proposal.getByTestId(`adaptation-change-${id}${part}`);

/** Back to Today, the Training tab, "Empezar" on the routine's next session. */
async function startRoutine(page: Page, proposal: Locator): Promise<Locator> {
  await proposal.getByTestId('back-link').click();
  await screen(page, 'today-screen');
  const training = await openTab(page, 'training');
  await training.getByTestId('routine-start').click();
  return screen(page, 'session-screen');
}

test.describe('the weekly training proposal (spec 031)', () => {
  test('explained by the job, one change unticked, the rest applied; the session starts with the new weight (AC1, AC2, AC7, AC8, AC10, AC11, AC18)', async ({
    page,
  }) => {
    const today = await openWithHistory(page, 'adapt-apply@example.com', PROGRESS);
    await expect(today.getByTestId('adaptation-card-line')).toHaveText('3 cambios propuestos');
    const proposal = await openProposal(page, today);

    await expect(change(proposal, SQUAT.id)).toContainText('Sentadilla: 80 kg → 82,5 kg');
    await expect(change(proposal, ROW.id, '-tick')).toHaveAttribute('aria-checked', 'true');
    await expect(proposal.getByTestId('adaptation-summary')).toContainText('poco a poco');
    await expect(change(proposal, ROW.id, '-reason')).toContainText('un paso más de carga');
    // The pick arrives with the job, unticked.
    await expect(change(proposal, PRESS.id)).toContainText('Cambiar Press de banca por');
    await expect(change(proposal, PRESS.id, '-tick')).toHaveAttribute('aria-checked', 'false');

    await change(proposal, ROW.id, '-tick').click();
    await expect(proposal.getByTestId('adaptation-apply')).toHaveText('Aplicar 1 cambio');
    await proposal.getByTestId('adaptation-apply').click();
    await expect(proposal.getByTestId('adaptation-outcome')).toHaveText('Cambios aplicados');
    await expect(change(proposal, ROW.id)).toHaveCount(0);

    const record = await stored(page);
    expect(record.trainingAdaptations[0]).toMatchObject({
      status: 'accepted',
      appliedIds: [SQUAT.id],
    });
    const jobs = record.aiJobs.filter((j) => j.kind === 'training_adaptation');
    expect(jobs).toHaveLength(1);
    expect(Object.keys(jobs[0]!.snapshot).sort()).toEqual([
      'ageBand',
      'changes',
      'experience',
      'focus',
      'goal',
      'locale',
      'meanRpe',
      'memories',
      'tiredDays',
      'tiredSigns',
    ]);

    const session = await startRoutine(page, proposal);
    await expect(session.getByTestId('exercise-2-goal')).toHaveText('Objetivo: 82,5 kg · 8 reps');
    await expect(session.getByTestId('exercise-1-goal')).toHaveCount(0);
    await expect(session.getByTestId('exercise-2-set-0-weight')).toHaveAttribute(
      'placeholder',
      '82,5',
    );
  });

  test('"Deshacer" gives the routine back and opens the proposal again (AC13)', async ({
    page,
  }) => {
    const today = await openWithHistory(page, 'adapt-undo@example.com', PROGRESS);
    const proposal = await openProposal(page, today);
    await proposal.getByTestId('adaptation-apply').click();
    await expect(proposal.getByTestId('adaptation-outcome')).toBeVisible();
    await proposal.getByTestId('undo').click();
    await expect(proposal.getByTestId('adaptation-apply')).toHaveText('Aplicar 2 cambios');
    const record = await stored(page);
    expect(record.trainingAdaptations[0]!.status).toBe('proposed');
    expect(record.programs[0]!.sessions[0]!.exercises.every((e) => !e.next)).toBe(true);
  });

  test('a failed job keeps the fixed words and the changes can be applied; the stall links to the routine (AC8, AC9)', async ({
    page,
  }) => {
    const today = await openWithHistory(page, 'adapt-fail@example.com', PROGRESS, {
      fail: 'ai_unavailable',
    });
    const proposal = await openProposal(page, today);
    await expect(change(proposal, PRESS.id)).toContainText('sesiones sin subir en Press de banca');
    await expect(proposal.getByTestId('adaptation-waiting')).toHaveCount(0);
    await expect(proposal.getByTestId('adaptation-error')).toHaveCount(0);
    await expect(change(proposal, ROW.id, '-reason')).toContainText('arriba del rango');
    await expect(proposal.getByTestId('adaptation-apply')).toHaveText('Aplicar 2 cambios');
    await expect(proposal.getByTestId('adaptation-apply')).toBeEnabled();
    await change(proposal, PRESS.id, '-routine').click();
    await screen(page, 'routine-screen');
  });

  test('two tiredness signs propose a lighter week, and the session starts lighter until "Entrenar normal" (AC2, AC12)', async ({
    page,
  }) => {
    const today = await openWithHistory(page, 'adapt-deload@example.com', {
      ...PROGRESS,
      rpe: 10,
      tiredDays: 4,
    });
    await expect(today.getByTestId('adaptation-card-line')).toHaveText(
      'Te proponemos una semana más suave',
    );
    const proposal = await openProposal(page, today);
    // The AI's words never hide what the lighter week takes away.
    await expect(proposal.getByTestId('adaptation-summary')).toBeVisible();
    await expect(change(proposal, 'deload', '-reason')).toContainText(
      'una serie menos por ejercicio y un 10 % menos de peso',
    );
    await proposal.getByTestId('adaptation-apply').click();
    await expect(proposal.getByTestId('adaptation-outcome')).toBeVisible();

    const session = await startRoutine(page, proposal);
    await expect(session.getByTestId('session-deload')).toContainText('Semana suave hasta el 27');
    const weight = session.getByTestId('exercise-2-set-0-weight');
    // 80 kg less 10 %, rounded down to a step.
    await expect(weight).toHaveAttribute('placeholder', '70');
    await expect(session.getByTestId('exercise-2-set-2')).toHaveCount(0);
    await session.getByTestId('readiness-train-normally').click();
    await expect(session.getByTestId('session-deload')).toHaveCount(0);
    await expect(weight).toHaveAttribute('placeholder', '80');
    await expect(session.getByTestId('exercise-2-set-2')).toBeVisible();
  });

  test('a week with little sleep raises nothing and says why; "Ahora no" changes nothing (AC5, AC10)', async ({
    page,
  }) => {
    const today = await openWithHistory(page, 'adapt-tired@example.com', {
      ...PROGRESS,
      tiredDays: 3,
    });
    const proposal = await openProposal(page, today);
    await expect(
      proposal.getByTestId('adaptation-reason-raises_blocked_sleep_stress'),
    ).toBeVisible();
    await expect(change(proposal, SQUAT.id)).toHaveCount(0);
    await expect(proposal.getByTestId('adaptation-apply')).toBeDisabled();
    await proposal.getByTestId('adaptation-reject').click();
    await expect(proposal.getByTestId('adaptation-outcome')).toHaveText('No se ha cambiado nada');
    expect((await stored(page)).trainingAdaptations[0]!.status).toBe('rejected');
  });

  test('nothing to change: "Sigue igual esta semana" until "Entendido" (AC3)', async ({ page }) => {
    const today = await openWithHistory(page, 'adapt-same@example.com', {
      ...PROGRESS,
      lifts: [{ ...PRESS, weightKg: 60, reps: [8, 8, 9, 9, 10, 10, 11, 11] }],
    });
    const card = today.getByTestId('adaptation-card');
    await expect(card).toContainText('Sigue igual esta semana');
    await card.getByTestId('adaptation-dismiss').click();
    await expect(card).toHaveCount(0);
    await page.reload();
    const again = await screen(page, 'today-screen');
    await expect(again.getByTestId('water-card')).toBeVisible();
    await expect(again.getByTestId('adaptation-card')).toHaveCount(0);
  });

  test('offline the proposal shows and the decision waits for a connection (AC16)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    const today = await openWithHistory(page, 'adapt-offline@example.com', PROGRESS);
    await expect(today.getByTestId('adaptation-card')).toBeVisible();
    await setOffline(page, true);
    const proposal = await openProposal(page, today);
    await expect(change(proposal, SQUAT.id)).toBeVisible();
    await expect(proposal.getByTestId('adaptation-needs-connection')).toBeVisible();
    await expect(proposal.getByTestId('adaptation-apply')).toBeDisabled();
    await setOffline(page, false);
    await expect(proposal.getByTestId('adaptation-apply')).toBeEnabled();
  });

  test('the beta plan sees no card (AC1)', async ({ page }) => {
    const today = await openWithHistory(page, 'adapt-beta@example.com', PROGRESS, { plan: 'beta' });
    await expect(today.getByTestId('water-card')).toBeVisible();
    await expect(today.getByTestId('adaptation-card')).toHaveCount(0);
    const training = await openTab(page, 'training');
    await expect(training.getByTestId('routine-card')).toBeVisible();
    await expect(training.getByTestId('adaptation-card')).toHaveCount(0);
  });
});
