import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  challengesStored,
  confirmSummary,
  fillForm,
  mockRecord,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/**
 * The coach (spec 033) on the web build with the mock backend: scripted readings take Claude's place
 * (`packages/api-client/src/mock/coach.ts`), with the real tools and answer checks of `@pt/core` over the
 * mock's own data. The clock starts on Monday 30 November 2026 at noon in Madrid: the cap counts per UTC
 * day.
 */
const MONDAY = new Date('2026-11-30T12:00:00+01:00');
const UTC_DAY = '2026-11-30';
/** Must match the keys of packages/api-client/src/mock. */
const MOCK_DB_KEY = 'pt.mock-db.v27';
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';

/** Press de banca, in the mock catalog. */
const PRESS_ID = '00000000-0000-4000-a000-000000000001';
/** A session in each of the last four finished weeks. */
const WORKOUT_DATES = ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'];

const CAP_SPENT = 'Has usado tus 5 respuestas del coach de hoy. Sigue el asistente.';

interface StoredRecord {
  aiUsage: { feature: string; createdAt: string }[];
  mealItems: unknown[];
  aiJobs: unknown[];
}

async function calls(page: Page, feature: 'coach' | 'assistant'): Promise<number> {
  const record = await mockRecord<StoredRecord>(page);
  return record?.aiUsage.filter((u) => u.feature === feature).length ?? 0;
}

async function onboard(page: Page, email: string, plan?: 'beta_premium'): Promise<Locator> {
  await page.clock.setSystemTime(MONDAY);
  if (plan) {
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
      MOCK_PLAN_KEY,
      JSON.stringify({ plan }),
    ] as const);
  }
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 35,
    height: { cm: '178' },
    weight: '80',
    job: 'standing',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** Writes four weeks of gym sessions and `coachCalls` answers of today into the mock server. */
async function seed(page: Page, coachCalls: number): Promise<void> {
  await challengesStored(page);
  await page.evaluate(
    ({ key, dates, id, count, day }) => {
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<
        string,
        { workouts: unknown[]; aiUsage: unknown[] }
      >;
      const record = Object.values(db)[0]!;
      record.workouts = dates.map((localDate, week) => ({
        id: crypto.randomUUID(),
        localDate,
        kind: 'gym',
        activity: null,
        name: 'Empuje',
        startedAt: `${localDate}T17:00:00.000Z`,
        minutes: 45 + week * 5,
        sessionRpe: 7,
        inputMethod: 'manual',
        programSessionId: null,
        plannedWorkoutId: null,
        exercises: [
          {
            exerciseId: id,
            label: 'Press de banca',
            tracking: 'weight_reps',
            sets: [1, 2, 3].map((setNumber) => ({
              setNumber,
              reps: 10,
              weightKg: 60,
              durationS: null,
              distanceM: null,
              restS: null,
            })),
          },
        ],
        importPlatform: null,
        originName: null,
        recordedAt: `${localDate}T18:00:00.000Z`,
        deleted: false,
      }));
      for (let i = 0; i < count; i++) {
        record.aiUsage.push({
          feature: 'coach',
          model: 'claude-opus-5-6',
          inputTokens: 20_000,
          outputTokens: 700,
          createdAt: `${day}T09:00:00.000Z`,
        });
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    { key: MOCK_DB_KEY, dates: WORKOUT_DATES, id: PRESS_ID, count: coachCalls, day: UTC_DAY },
  );
  await page.goto('/');
}

async function openAsk(page: Page): Promise<Locator> {
  const today = await screen(page, 'today-screen');
  await today.getByTestId('today-ask').click();
  return screen(page, 'ask-screen');
}

const lastEntry = (ask: Locator) => ask.locator('[data-testid^="ask-entry-"]').last();

async function send(ask: Locator, question: string): Promise<Locator> {
  await ask.getByTestId('ask-field').fill(question);
  await ask.getByTestId('ask-send').click();
  const entry = lastEntry(ask);
  await expect(entry.getByTestId('ask-question')).toHaveText(question);
  return entry;
}

async function askTyped(ask: Locator, question: string): Promise<Locator> {
  const entry = await send(ask, question);
  await expect(entry.getByTestId('ask-sending')).toBeHidden();
  return entry;
}

test.describe('the coach (spec 033)', () => {
  test('its suggestions, the real steps, an answer with its label, a food chip and a menu request (AC1, AC14–AC17)', async ({
    page,
  }) => {
    await onboard(page, 'coach@example.com', 'beta_premium');
    await seed(page, 0);
    let ask = await openAsk(page);

    // AC17: the intro says what the coach adds, and its questions come first.
    await expect(ask.getByTestId('ask-coach-intro')).toContainText('tus últimas 12 semanas');
    await expect(ask.locator('[data-testid^="ask-suggestion-"]')).toHaveText([
      '¿Cómo he progresado estas semanas?',
      '¿Qué alimentos me ayudan a llegar a la proteína?',
      '¿Entreno bastante cada músculo?',
      '¿Por qué tengo este objetivo?',
    ]);
    await expect(ask.getByTestId('ask-coach-remaining')).toHaveCount(0);

    // AC16: the last weeks open Progress.
    await ask.getByTestId('ask-suggestion-coach_progress').click();
    let entry = lastEntry(ask);
    await expect(entry.getByTestId('ask-answer')).toContainText('minutos de entreno por semana');
    await expect(entry.getByTestId('ask-coach-label')).toHaveText('Coach');
    await expect(entry.getByTestId('ask-ref-history')).toHaveText('Tus últimas semanas');

    // AC15: the line follows what the coach does.
    entry = await send(ask, '¿Qué puedo cenar con más proteína? [lento]');
    await expect(entry.getByTestId('ask-step-reading')).toHaveText('Leyendo tus datos…');
    await expect(entry.getByTestId('ask-step-foods')).toHaveText('Buscando alimentos…');
    await expect(entry.getByTestId('ask-step-writing')).toHaveText('Preparando la respuesta…');
    await expect(entry.getByTestId('ask-answer')).toContainText('g de proteína por 100 g');
    await expect(entry.getByTestId('ask-action-open_menu')).toHaveText('Proponer menú');

    // AC16: a food opens on its portion; cancelling comes back, and nothing is logged.
    const food = entry.locator('[data-testid^="ask-food-"]').first();
    const name = await food.innerText();
    await food.click();
    const sheet = await screen(page, 'portion-sheet');
    await expect(sheet).toContainText(name);
    await sheet.getByTestId('portion-cancel').click();
    ask = await screen(page, 'ask-screen');
    expect((await mockRecord<StoredRecord>(page))?.mealItems).toHaveLength(0);

    // AC16: an exercise opens its page.
    entry = await askTyped(ask, 'Dame una alternativa a press de banca');
    const exercise = entry.locator('[data-testid^="ask-exercise-"]').first();
    const exerciseName = await exercise.innerText();
    await exercise.click();
    const page2 = await screen(page, 'exercise-screen');
    await expect(page2).toContainText(exerciseName);
    await page2.getByTestId('back-link').click();
    ask = await screen(page, 'ask-screen');

    // AC18: three answers used, two left.
    await expect(ask.getByTestId('ask-coach-remaining')).toHaveText(
      'Te quedan 2 respuestas del coach hoy.',
    );

    // AC14: a menu is made on its screen; the chat creates nothing.
    entry = await askTyped(ask, 'Hazme un menú para la semana');
    await expect(entry.getByTestId('ask-reply-out_of_scope')).toContainText('«Proponer menú»');
    await entry.getByTestId('ask-action-open_menu').click();
    await screen(page, 'meal-plan-form');
    expect((await mockRecord<StoredRecord>(page))?.aiJobs).toHaveLength(0);
    expect(await calls(page, 'assistant')).toBe(0);
  });

  test('the cap spent, and a spent budget: the assistant goes on and says so once (AC2, AC18)', async ({
    page,
  }) => {
    await onboard(page, 'coach-cap@example.com', 'beta_premium');
    await seed(page, 4);
    const ask = await openAsk(page);
    await expect(ask.getByTestId('ask-coach-remaining')).toHaveText(
      'Te queda 1 respuesta del coach hoy.',
    );

    let entry = await askTyped(ask, '¿Cuánta proteína necesito? [presupuesto]');
    await expect(entry.getByTestId('ask-coach-budget')).toHaveText(
      'El coach descansa hasta mañana. Sigue el asistente.',
    );
    await expect(entry.getByTestId('ask-answer')).toBeVisible();
    await expect(entry.getByTestId('ask-coach-label')).toHaveCount(0);

    entry = await askTyped(ask, '¿Me ayuda la creatina?');
    await expect(entry.getByTestId('ask-coach-label')).toBeVisible();
    await expect(entry.getByTestId('ask-notice-caution')).toHaveText(
      'Habla con tu médico o con un dietista-nutricionista antes de tomarlo.',
    );
    await expect(ask.getByTestId('ask-coach-remaining')).toHaveText(
      'Hoy no te quedan respuestas del coach. Contesta el asistente.',
    );
    await expect(ask.locator('[data-testid^="ask-suggestion-coach_"]')).toHaveCount(0);

    entry = await askTyped(ask, '¿Cuánta proteína necesito?');
    await expect(entry.getByTestId('ask-coach-cap')).toHaveText(CAP_SPENT);
    await expect(entry.getByTestId('ask-answer')).toBeVisible();
    entry = await askTyped(ask, '¿Cuánto descanso entre series?');
    await expect(entry.getByTestId('ask-answer')).toBeVisible();
    await expect(ask.getByTestId('ask-coach-cap')).toHaveCount(1);
    expect(await calls(page, 'coach')).toBe(5);
    expect(await calls(page, 'assistant')).toBe(3);
  });

  test('support shows no coach, and then the coach is gone without a reason (AC4, AC11)', async ({
    page,
  }) => {
    await onboard(page, 'coach-support@example.com', 'beta_premium');
    const ask = await openAsk(page);
    let entry = await askTyped(ask, 'Vomito después de comer para no engordar');
    await expect(entry.getByTestId('ask-reply-support')).toBeVisible();
    await expect(entry.getByTestId('ask-coach-label')).toHaveCount(0);
    await expect(ask.locator('[data-testid^="ask-suggestion-coach_"]')).toHaveCount(0);

    // The mock's sleep answer has a number, which the soft stop refuses: who answered is what counts.
    entry = await askTyped(ask, '¿Cómo afecta el sueño a mi entreno?');
    await expect(entry.locator('[data-testid^="ask-reply-card-"]')).toBeVisible();
    await expect(ask.locator('[data-testid^="ask-coach-"]')).toHaveCount(0);
    expect(await calls(page, 'coach')).toBe(0);
    expect(await calls(page, 'assistant')).toBe(1);
  });

  test('the beta plan never mentions the coach (AC1)', async ({ page }) => {
    await onboard(page, 'coach-beta@example.com');
    await seed(page, 0);
    const ask = await openAsk(page);
    await expect(ask.getByTestId('ask-empty')).toBeVisible();
    await expect(ask.locator('[data-testid^="ask-suggestion-coach_"]')).toHaveCount(0);
    const entry = await askTyped(ask, '¿Cuánta proteína necesito?');
    await expect(entry.getByTestId('ask-answer')).toBeVisible();
    await expect(ask).not.toContainText(/coach/i);
    expect(await calls(page, 'coach')).toBe(0);

    // The sources of the new guidelines are listed for everyone (AC16).
    await ask.getByTestId('back-link').click();
    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-sources').click();
    const sources = await screen(page, 'settings-sources-screen');
    await expect(sources.getByTestId('guideline-source-issn_creatine_2017')).toContainText(
      'Kreider R.B. y cols. ISSN: creatina (JISSN, 2017)',
    );
  });
});
