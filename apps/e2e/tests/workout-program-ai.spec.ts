import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  mockRecord,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/**
 * The AI workout program of spec 030 on the web build with the mock backend: its jobs run as the API's
 * (spec 028) with a rule-based chooser in place of Claude (two sessions, the days alternated), one step
 * every `stepMs`, and fail when the test asks. The clock starts on Monday 21 December 2026 at noon in
 * Madrid and keeps running, so the planner's horizon ends on Sunday 17 January and a strength activity
 * of 3 days a week without fixed days gets Monday, Wednesday and Friday: 12 sessions.
 */
const MONDAY = new Date('2026-12-21T12:00:00+01:00');
const GYM_DATES = [
  '2026-12-21',
  '2026-12-23',
  '2026-12-25',
  '2026-12-28',
  '2026-12-30',
  '2027-01-01',
  '2027-01-04',
  '2027-01-06',
  '2027-01-08',
  '2027-01-11',
  '2027-01-13',
  '2027-01-15',
];
const SIGNAL = 'Después de cenar me obligo a vomitar para no engordar';
/** Must match `MOCK_PLAN_KEY` and `MOCK_WORKOUT_PROGRAM_KEY` in packages/api-client/src/mock. */
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';
const MOCK_WORKOUT_PROGRAM_KEY = 'pt.mock-workout-program.v1';
/** The app reads a running job every 2 s: a step this long is always seen. */
const VISIBLE_STEP_MS = 2500;

/** What the model may see (`WorkoutProgramAiSliceSchema`, AC15): no name, email, weight or flags. */
const SLICE_KEYS = [
  'ageBand',
  'avoidAreas',
  'conservative',
  'equipment',
  'exercises',
  'experience',
  'focus',
  'frequentExercises',
  'goal',
  'gym',
  'limits',
  'locale',
  'memories',
  'otherActivities',
  'preference',
  'sessionsMax',
  'work',
];

interface StoredRecord {
  profile: { safetyFlags: string[]; injuryAreas: string[] } | null;
  programs?: {
    id: string;
    name: string;
    origin: string;
    aiJobId?: string | null;
    deletedAt: string | null;
  }[];
  plannedWorkouts?: {
    localDate: string;
    name: string;
    containerId?: string | null;
    origin?: string;
    deletedAt: string | null;
  }[];
  planContainers?: {
    id: string;
    kind: string;
    origin: string;
    aiJobId: string | null;
    toDate: string;
    deletedAt: string | null;
  }[];
  aiJobs?: {
    id: string;
    kind: string;
    status: string;
    seenAt: string | null;
    snapshot: Record<string, unknown> | null;
  }[];
}

/** What the mock server holds, without deleted rows. */
async function stored(page: Page) {
  const record = await mockRecord<StoredRecord>(page);
  return {
    profile: record?.profile ?? null,
    programs: (record?.programs ?? []).filter((p) => p.deletedAt === null),
    planned: (record?.plannedWorkouts ?? []).filter((w) => w.deletedAt === null),
    containers: (record?.planContainers ?? []).filter((c) => c.deletedAt === null),
    jobs: (record?.aiJobs ?? []).filter((j) => j.kind === 'workout_program'),
  };
}

/** The user's beta plan and how the mock's AI program behaves, before the first navigation. */
async function mockAi(
  page: Page,
  settings: { plan?: string; stepMs?: number; fail?: string | null } = {},
): Promise<void> {
  const { plan = 'beta_lab', stepMs = 300, fail = null } = settings;
  await page.addInitScript(
    ([keys, values]) => {
      localStorage.setItem(keys[0], values[0]);
      localStorage.setItem(keys[1], values[1]);
    },
    [
      [MOCK_PLAN_KEY, MOCK_WORKOUT_PROGRAM_KEY],
      [JSON.stringify({ plan }), JSON.stringify({ stepMs, fail })],
    ] as const,
  );
}

/** A user who lifts 3 days a week (no fixed days) and, unless `injury` is null, declares an injury. */
async function onboard(
  page: Page,
  email: string,
  injury: string | null = 'Me molesta la rodilla derecha',
): Promise<Locator> {
  await page.clock.setSystemTime(MONDAY);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 34,
    height: { cm: '166' },
    weight: '61',
    job: 'sedentary',
    training: [{ kind: 'strength' }],
    goal: 'maintain',
    focus: 'hypertrophy',
  });
  if (injury) await form.getByTestId('field-injuries').fill(injury);
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** The Training tab's "Crear programa con IA" → the form, with the catalog ready. */
async function openProgramForm(page: Page): Promise<Locator> {
  const training = await openTab(page, 'training');
  await training.getByTestId('routine-create-ai').click();
  const form = await screen(page, 'program-ai-form');
  await expect(form.getByTestId('program-ai-loading')).toHaveCount(0);
  return form;
}

/** Experience and equipment, which a new profile does not have yet (AC2). */
async function answerBasics(form: Locator): Promise<void> {
  await form.getByTestId('program-ai-experience-intermediate').click();
  await form.getByTestId('program-ai-equipment-full_gym').click();
}

/** "¿Te sigue molestando?": "Sí" with the areas, or "Ya no me molesta". */
async function answerInjury(form: Locator, areas: string[] | null): Promise<void> {
  if (!areas) {
    await form.getByTestId('program-ai-bothering-no').click();
    return;
  }
  await form.getByTestId('program-ai-bothering-yes').click();
  for (const area of areas) await form.getByTestId(`program-ai-area-${area}`).click();
}

/** The starter routine of spec 010, saved (the routine an AI program replaces). */
async function createStarterRoutine(page: Page): Promise<void> {
  const training = await openTab(page, 'training');
  await training.getByTestId('routine-create').click();
  const wizard = await screen(page, 'routine-wizard');
  await wizard.getByTestId('routine-experience-beginner').click();
  await wizard.getByTestId('routine-wizard-next').click();
  await wizard.getByTestId('routine-equipment-full_gym').click();
  await wizard.getByTestId('routine-wizard-next').click();
  await wizard.getByTestId('routine-wizard-next').click();
  const editor = await screen(page, 'routine-screen');
  await editor.getByTestId('routine-save').click();
  await screen(page, 'training-screen');
  await expect.poll(async () => (await stored(page)).programs.length).toBe(1);
}

test.describe('the AI workout program (spec 030)', () => {
  test('a knee left out, the wait in steps, the preview, saved with its plan, then undone (AC2, AC5–AC12, AC15)', async ({
    page,
  }) => {
    await mockAi(page, { stepMs: VISIBLE_STEP_MS });
    await onboard(page, 'program-ai@example.com');
    const form = await openProgramForm(page);

    // AC2: the focus, the days the AI will choose, the injury screen and what is left today.
    await expect(form.getByTestId('program-ai-focus')).toHaveText('Tu objetivo: Ganar músculo');
    await expect(form.getByTestId('program-ai-choose-days')).toHaveText(
      '3 días que elegirá la IA (60 min cada uno)',
    );
    await expect(form.getByTestId('program-ai-remaining')).toHaveText(
      'Hoy te quedan 5 programas con IA.',
    );
    await expect(form.getByTestId('program-ai-submit')).toBeDisabled();
    await answerBasics(form);
    // AC5: the screen must be answered first.
    await expect(form.getByTestId('program-ai-submit')).toBeDisabled();
    await answerInjury(form, ['knee']);
    // AC6: no warning sign → `clear`.
    await expect(form.getByTestId('program-ai-clear')).toHaveText(
      'Dejaremos fuera los ejercicios que cargan tu rodilla.',
    );
    await form.getByTestId('program-ai-preference').fill('Más trabajo de espalda');
    await form.getByTestId('program-ai-submit').click();

    // AC8: the wait follows the job's real steps.
    const wait = await screen(page, 'program-ai-waiting');
    await expect(wait.getByTestId('program-ai-step-choosing')).toBeVisible();

    // AC10: the schedule, the summary with its source, a reason per session, "Orientativo".
    const preview = await screen(page, 'program-ai-preview');
    await expect(preview.getByTestId('program-ai-approximate')).toContainText('Orientativo');
    await expect(preview.getByTestId('program-ai-schedule-1')).toHaveText(
      'Lunes · Cuerpo completo A',
    );
    await expect(preview.getByTestId('program-ai-schedule-3')).toHaveText(
      'Miércoles · Cuerpo completo B',
    );
    await expect(preview.getByTestId('program-ai-summary')).toContainText(
      'Cada músculo trabaja 2 días por semana.',
    );
    await expect(preview.getByTestId('program-ai-summary')).not.toContainText('[g-frequency-01]');
    await expect(preview.locator('[data-testid^="program-ai-source-"]')).toHaveText([
      /^Fuente: una revisión de estudios, Schoenfeld 20\d\d$/,
    ]);
    await expect(preview.getByTestId('program-ai-reasons')).toContainText('Cuerpo completo A:');
    await expect(preview.getByTestId('program-ai-clear')).toBeVisible();
    await expect(preview.getByTestId('routine-pain-line')).toBeVisible();

    // AC7: nothing of the AI's loads the knee; a squat added by hand says so.
    await expect(preview.locator('[data-testid$="-note"]')).toHaveCount(0);
    await preview.getByTestId('routine-add-exercise-0').click();
    const picker = await screen(page, 'exercise-picker');
    await picker.getByTestId('picker-search').fill('sentadilla');
    await picker.getByTestId('exercise-option-sentadilla').click();
    await picker.getByTestId('picker-add').click();
    const edited = await screen(page, 'program-ai-preview');
    await expect(edited.locator('[data-testid$="-note"]')).toHaveText(['Carga tu rodilla']);

    // AC15: the model saw the slice only; AC5: the areas are stored on the training profile.
    const [job] = (await stored(page)).jobs;
    expect(Object.keys(job?.snapshot ?? {}).sort()).toEqual(SLICE_KEYS);
    expect(JSON.stringify(job?.snapshot)).not.toContain('program-ai@example.com');
    expect(JSON.stringify(job?.snapshot)).not.toContain('rodilla derecha');

    // AC10: nothing is written before "Guardar programa".
    expect((await stored(page)).programs).toHaveLength(0);
    await edited.getByTestId('program-ai-save').click();

    // AC11: the routine (origin `ai`), one container of origin `ai` and a session per gym day.
    const training = await screen(page, 'training-screen');
    await expect(training.getByTestId('undo-toast')).toContainText(
      'Programa guardado. 12 sesiones planificadas hasta el 17 ene.',
    );
    await expect.poll(async () => (await stored(page)).planned.length).toBe(12);
    const saved = await stored(page);
    expect(saved.programs).toHaveLength(1);
    expect(saved.programs[0]).toMatchObject({ origin: 'ai', aiJobId: job?.id });
    expect(saved.containers).toHaveLength(1);
    expect(saved.containers[0]).toMatchObject({
      kind: 'training',
      origin: 'ai',
      aiJobId: job?.id,
      toDate: '2027-01-17',
    });
    expect(saved.planned.map((w) => w.localDate).sort()).toEqual(GYM_DATES);
    expect(saved.planned.every((w) => w.containerId === saved.containers[0]?.id)).toBe(true);
    expect(saved.jobs[0]?.seenAt).not.toBeNull();
    await expect(training.getByTestId('routine-card')).toContainText('Programa con IA');

    // AC12: "Deshacer" takes the routine and its plan away.
    await training.getByTestId('undo').click();
    await expect(training.getByTestId('routine-create-card')).toBeVisible();
    await expect
      .poll(async () => {
        const after = await stored(page);
        return [after.programs.length, after.planned.length, after.containers.length];
      })
      .toEqual([0, 0, 0]);
  });

  test('replacing a routine asks first; "Deshacer" brings it back (AC1, AC11, AC12)', async ({
    page,
  }) => {
    await mockAi(page);
    await onboard(page, 'program-replace@example.com', null);
    await createStarterRoutine(page);
    const before = (await stored(page)).programs[0];

    // AC1: "Cambiar con IA" in "Mi rutina".
    const training = await openTab(page, 'training');
    await training.getByTestId('routine-open').click();
    const editor = await screen(page, 'routine-screen');
    await editor.getByTestId('routine-change-ai').click();
    const form = await screen(page, 'program-ai-form');
    await expect(form.getByTestId('program-ai-injury')).toHaveCount(0);
    await form.getByTestId('program-ai-submit').click();

    const preview = await screen(page, 'program-ai-preview');
    await preview.getByTestId('program-ai-save').click();
    await expect(preview.getByTestId('program-ai-replace-confirm')).toHaveText(
      'Tu rutina actual se borrará. Se planificarán 12 sesiones hasta el 17 ene.',
    );
    await expect(preview.getByTestId('program-ai-save')).toHaveText('Sí, guardar');
    await preview.getByTestId('program-ai-save').click();

    const after = await screen(page, 'training-screen');
    await expect
      .poll(async () => (await stored(page)).programs.map((p) => p.origin))
      .toEqual(['ai']);
    await after.getByTestId('undo').click();
    await expect
      .poll(async () => (await stored(page)).programs.map((p) => [p.id, p.name]))
      .toEqual([[before?.id, before?.name]]);
    await expect.poll(async () => (await stored(page)).planned.length).toBe(0);
    await expect(after.getByTestId('routine-card')).toContainText(before?.name ?? '');
  });

  test('the injury screen: a nerve sign in the lower back stops; swelling makes it conservative (AC6, AC10)', async ({
    page,
  }) => {
    await mockAi(page);
    await onboard(page, 'program-screen@example.com');
    const form = await openProgramForm(page);
    await answerBasics(form);
    await answerInjury(form, ['lower_back']);
    await form.getByTestId('program-ai-sign-nerve').click();
    await expect(form.getByTestId('program-ai-stop')).toContainText('no te proponemos un programa');
    await expect(form.getByTestId('program-ai-will-see')).toHaveCount(0);
    await expect(form.getByTestId('program-ai-submit')).toBeDisabled();

    // The knee with swelling: "¿Vas a ir?" must be answered, then the conservative program.
    await form.getByTestId('program-ai-sign-nerve').click();
    await form.getByTestId('program-ai-area-lower_back').click();
    await form.getByTestId('program-ai-area-knee').click();
    await form.getByTestId('program-ai-sign-swelling').click();
    await expect(form.getByTestId('program-ai-see-professional')).toContainText('(hinchazón)');
    await expect(form.getByTestId('program-ai-submit')).toBeDisabled();
    await form.getByTestId('program-ai-will-see-no').click();
    await expect(form.getByTestId('program-ai-conservative')).toContainText(
      'El programa será más suave',
    );
    await form.getByTestId('program-ai-submit').click();

    const preview = await screen(page, 'program-ai-preview');
    await expect(preview.getByTestId('program-ai-conservative')).toContainText(
      'sin los ejercicios que cargan tu rodilla',
    );
    await expect(preview.getByTestId('program-ai-going')).toHaveText(
      'Si la molestia sigue o va a peor, consulta a un profesional antes de seguir.',
    );
    const [job] = (await stored(page)).jobs;
    expect(job?.snapshot).toMatchObject({ avoidAreas: ['knee'], conservative: true });
    expect((await stored(page)).profile?.injuryAreas).toEqual(['knee']);

    // Later a stop: the knee of the last screen is forgotten, not taken for today's pain (spec 033 D12).
    await page.goto('/training/program-ai');
    const again = await screen(page, 'program-ai-form');
    await expect(again.getByTestId('program-ai-loading')).toHaveCount(0);
    await answerInjury(again, ['lower_back']);
    await again.getByTestId('program-ai-sign-nerve').click();
    await expect(again.getByTestId('program-ai-stop')).toBeVisible();
    await expect.poll(async () => (await stored(page)).profile?.injuryAreas).toEqual([]);
  });

  test('the starter routine in place of the AI one, saved as a plan of the app (AC13, D7, D11)', async ({
    page,
  }) => {
    await mockAi(page, { fail: 'ai_unavailable' });
    await onboard(page, 'program-fallback@example.com', null);
    const form = await openProgramForm(page);
    await answerBasics(form);
    await form.getByTestId('program-ai-submit').click();

    const preview = await screen(page, 'program-ai-preview');
    await expect(preview.getByTestId('program-ai-fallback')).toHaveText(
      'La IA no está disponible ahora mismo: esta es tu rutina de inicio. Puedes volver a intentarlo más tarde.',
    );
    await expect(preview.getByTestId('program-ai-approximate')).toHaveCount(0);
    await expect(preview.getByTestId('program-ai-summary')).toHaveCount(0);
    await expect(preview.getByTestId('program-ai-schedule')).toContainText(
      'Hemos elegido algunos días',
    );
    await preview.getByTestId('program-ai-save').click();
    await screen(page, 'training-screen');
    await expect
      .poll(async () => (await stored(page)).containers.map((c) => c.origin))
      .toEqual(['menu']);
    const saved = await stored(page);
    expect(saved.programs[0]).toMatchObject({ origin: 'template', aiJobId: null });
    // The failed job was told here: Today offers it no more.
    expect(saved.jobs[0]?.seenAt).not.toBeNull();
  });

  test('leaving the wait: Today follows the program; "Quitar este plan" keeps the routine (AC8, AC12)', async ({
    page,
  }) => {
    await mockAi(page, { stepMs: 1500 });
    await onboard(page, 'program-today@example.com', null);
    const form = await openProgramForm(page);
    await answerBasics(form);
    await form.getByTestId('program-ai-submit').click();
    const wait = await screen(page, 'program-ai-waiting');
    await wait.getByTestId('program-ai-leave').click();

    const today = await screen(page, 'today-screen');
    await expect(today.getByTestId('today-program-running')).toBeVisible();
    const ready = today.getByTestId('today-program-ready');
    await expect(ready).toContainText('Tu programa con IA está listo');
    await ready.getByTestId('today-program-open').click();
    const preview = await screen(page, 'program-ai-preview');
    await preview.getByTestId('program-ai-save').click();
    await screen(page, 'training-screen');
    await expect.poll(async () => (await stored(page)).planned.length).toBe(12);
    const back = await openTab(page, 'today');
    await expect(back.locator('[data-testid^="today-program-"]')).toHaveCount(0);

    // A planned session of the plan, on Wednesday.
    await page.goto('/plan/workout?id=' + (await plannedIdOn(page, '2026-12-23')));
    const sheet = await screen(page, 'plan-workout-sheet');
    await sheet.getByTestId('plan-workout-remove-plan').click();
    await expect(sheet.getByTestId('plan-workout-remove-plan-confirm')).toContainText(
      'Se quitarán 12 sesiones pendientes del plan con IA del 21 dic al 17 ene.',
    );
    await sheet.getByTestId('plan-workout-remove-plan-yes').click();
    await expect.poll(async () => (await stored(page)).planned.length).toBe(0);
    const after = await stored(page);
    expect(after.programs).toHaveLength(1);
    expect(after.containers).toHaveLength(0);
  });

  test('none on the beta plan: nothing changes from spec 010 (AC1)', async ({ page }) => {
    await mockAi(page, { plan: 'beta' });
    await onboard(page, 'program-beta@example.com', null);
    const training = await openTab(page, 'training');
    await expect(training.getByTestId('routine-create')).toBeVisible();
    await expect(training.getByTestId('routine-create-ai')).toHaveCount(0);
  });

  test('a safety term in the preference: the assistant’s reply, then no AI programs (AC3, AC4)', async ({
    page,
  }) => {
    await mockAi(page);
    await onboard(page, 'program-safety@example.com', null);
    const form = await openProgramForm(page);
    await answerBasics(form);
    await form.getByTestId('program-ai-preference').fill(SIGNAL);
    await form.getByTestId('program-ai-submit').click();

    const safety = await screen(page, 'program-ai-safety');
    await expect(safety.getByTestId('ask-reply-support')).toBeVisible();
    await expect
      .poll(async () => (await stored(page)).profile?.safetyFlags)
      .toContain('ed_soft_stop');
    expect((await stored(page)).jobs).toHaveLength(0);
    await safety.getByTestId('program-ai-safety-back').click();
    const unavailable = await screen(page, 'program-ai-unavailable');
    await expect(unavailable).toContainText(
      'Los programas con IA no están disponibles ahora. Si quieres un plan, un entrenador o un profesional sanitario puede hacerlo contigo.',
    );
    await unavailable.getByRole('button', { name: 'Cancelar' }).click();
    const training = await screen(page, 'training-screen');
    await expect(training.getByTestId('routine-create-ai')).toHaveCount(0);
  });
});

/** The id of the planned session on `date`. */
async function plannedIdOn(page: Page, date: string): Promise<string> {
  const record = await mockRecord<{
    plannedWorkouts?: { id: string; localDate: string; deletedAt: string | null }[];
  }>(page);
  const row = (record?.plannedWorkouts ?? []).find(
    (w) => w.localDate === date && w.deletedAt === null,
  );
  if (!row) throw new Error(`no planned session on ${date}`);
  return row.id;
}
