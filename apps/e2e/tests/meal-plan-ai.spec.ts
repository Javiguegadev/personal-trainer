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
 * The AI menu, part (c) of spec 025, on the web build with the mock backend: its jobs run as the API's
 * (spec 028) with a rule-based chooser in place of Claude, one step every `stepMs`, and fail when the
 * test asks. The clock starts on Wednesday 16 December 2026 at noon in Madrid and keeps running, so
 * "lo que queda de semana" is Wednesday to Sunday.
 */
const WEDNESDAY = new Date('2026-12-16T12:00:00+01:00');
const REST_OF_WEEK = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
const SIGNAL = 'Después de cenar me obligo a vomitar para no engordar';
/** Must match `MOCK_PLAN_KEY` and `MOCK_MEAL_PLAN_KEY` in packages/api-client/src/mock. */
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';
const MOCK_MEAL_PLAN_KEY = 'pt.mock-meal-plan.v1';
/** The app reads a running job every 2 s: a step this long is always seen. */
const VISIBLE_STEP_MS = 2500;

/** What the model may see (`MealPlanAiSliceSchema`): no name, email, age, weight, allergies or flags. */
const SLICE_KEYS = [
  'days',
  'dishes',
  'dislikes',
  'frequentFoods',
  'locale',
  'maxPrepMinutes',
  'memories',
  'ownRecipes',
  'preference',
  'preferredVariant',
  'ratedDishes',
  'targets',
];

interface StoredRecord {
  profile: { safetyFlags: string[] } | null;
  plannedMealItems: { label: string; containerId?: string | null; deletedAt: string | null }[];
  planContainers?: {
    id: string;
    origin: string;
    aiJobId: string | null;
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
    planned: (record?.plannedMealItems ?? []).filter((i) => i.deletedAt === null),
    containers: (record?.planContainers ?? []).filter((c) => c.deletedAt === null),
    jobs: record?.aiJobs ?? [],
  };
}

/** The user's beta plan and how the mock's AI menu behaves, before the first navigation. */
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
      [MOCK_PLAN_KEY, MOCK_MEAL_PLAN_KEY],
      [JSON.stringify({ plan }), JSON.stringify({ stepMs, fail })],
    ] as const,
  );
}

async function onboard(page: Page, email: string): Promise<Locator> {
  await page.clock.setSystemTime(WEDNESDAY);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 30,
    height: { cm: '178' },
    weight: '78',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** The Food tab's "Proponer menú" → the form, with the dishes ready. */
async function openMenuForm(page: Page): Promise<Locator> {
  const food = await openTab(page, 'food');
  await food.getByTestId('food-meal-plan').click();
  const form = await screen(page, 'meal-plan-form');
  await expect(form.getByTestId('meal-plan-submit')).toBeEnabled();
  return form;
}

/** The labels of the proposed meals, every day. */
async function slotLabels(preview: Locator): Promise<string[]> {
  return preview
    .locator('[data-testid^="meal-plan-slot-"]:not([data-testid$="-amount"])')
    .allInnerTexts();
}

test.describe('the AI menu (spec 025 part c)', () => {
  test('a preference, the wait in steps, a reason per day, accepted into an AI container (AC10, AC11, D33, D43)', async ({
    page,
  }) => {
    await mockAi(page, { stepMs: VISIBLE_STEP_MS });
    await onboard(page, 'ai-menu@example.com');
    const form = await openMenuForm(page);

    // AC10: the form takes an optional preference and says what is left today.
    const ai = form.getByTestId('meal-plan-ai');
    await expect(ai.getByTestId('meal-plan-ai-remaining')).toHaveText(
      'Hoy te quedan 5 menús con IA.',
    );
    await form.getByTestId('meal-plan-preference').fill('Sin gluten, cenas rápidas entre semana');
    await expect(form.getByTestId('meal-plan-submit')).toHaveText('Proponer con IA');
    await form.getByTestId('meal-plan-submit').click();

    // The wait follows the job's real steps.
    const wait = await screen(page, 'meal-plan-ai-waiting');
    await expect(wait.getByTestId('meal-plan-ai-step-choosing')).toBeVisible();

    // AC10: the same menu as the free one, with a reason per day and the AI's lines.
    const preview = await screen(page, 'meal-plan-preview');
    await expect(preview.getByTestId('meal-plan-ai-approximate')).toContainText('Orientativo');
    // D33: "sin gluten" is a rule of this menu, and the preview asks to add it to the profile.
    await expect(preview.getByTestId('meal-plan-ai-rules')).toContainText(
      'Has pedido sin gluten: lo hemos tenido en cuenta en este menú.',
    );
    for (const day of REST_OF_WEEK) {
      await expect(preview.getByTestId(`meal-plan-reason-${day}`)).toHaveText(
        'Elegido pensando en lo que pediste',
      );
      await expect(
        preview.getByTestId(`meal-plan-day-${day}`).getByTestId('meal-plan-within'),
      ).toBeVisible();
    }

    // AC10: the model saw the minimal slice only.
    const [job] = (await stored(page)).jobs;
    expect(job?.kind).toBe('meal_plan');
    expect(Object.keys(job?.snapshot ?? {}).sort()).toEqual(SLICE_KEYS);
    expect(JSON.stringify(job?.snapshot)).not.toContain('ai-menu@example.com');

    // D43: a day changed on the device loses its reason; the others keep theirs.
    await preview.getByTestId('meal-plan-another-2026-12-17').click();
    await expect(preview.getByTestId('meal-plan-reason-2026-12-17')).toHaveCount(0);
    await expect(preview.getByTestId('meal-plan-reason-2026-12-18')).toBeVisible();

    // Nothing is written before "Añadir al plan"; then one container of origin `ai` with its job.
    expect((await stored(page)).planned).toHaveLength(0);
    await preview.getByTestId('meal-plan-accept').click();
    await screen(page, 'food-screen');
    await expect.poll(async () => (await stored(page)).containers.length).toBe(1);
    const after = await stored(page);
    expect(after.containers[0]).toMatchObject({ origin: 'ai', aiJobId: job?.id });
    expect(after.planned.length).toBeGreaterThan(0);
    expect(after.planned.every((item) => item.containerId === after.containers[0]?.id)).toBe(true);
    // The job's menu was shown: Today offers it no more.
    expect(after.jobs[0]?.seenAt).not.toBeNull();
  });

  test('the free menu in place of the AI one, with its line and the preference rules (AC12, D41)', async ({
    page,
  }) => {
    await mockAi(page, { fail: 'ai_unavailable' });
    await onboard(page, 'ai-fallback@example.com');
    const form = await openMenuForm(page);
    await form.getByTestId('meal-plan-preference').fill('sin lactosa');
    await form.getByTestId('meal-plan-submit').click();

    const preview = await screen(page, 'meal-plan-preview');
    await expect(preview.getByTestId('meal-plan-ai-fallback-unavailable')).toHaveText(
      'La IA no está disponible ahora mismo. Este es el menú sin IA; puedes volver a intentarlo más tarde.',
    );
    await expect(preview.getByTestId('meal-plan-ai-approximate')).toHaveCount(0);
    await expect(preview.locator('[data-testid^="meal-plan-reason-"]')).toHaveCount(0);
    // D41: "sin lactosa" holds whoever chose the dishes.
    await expect(preview.getByTestId('meal-plan-ai-rules')).toContainText('Has pedido sin lactosa');
    const labels = (await slotLabels(preview)).join(' | ');
    expect(labels).not.toMatch(/yogur|queso|leche|kéfir|requesón/i);
    for (const day of REST_OF_WEEK) {
      await expect(
        preview.getByTestId(`meal-plan-day-${day}`).getByTestId('meal-plan-within'),
      ).toBeVisible();
    }
    // The failed job was told here: Today offers it no more.
    await expect.poll(async () => (await stored(page)).jobs[0]?.seenAt ?? null).not.toBeNull();
  });

  test('the day’s cap: the form says so and the free menu comes at once, with no call (AC12, D40)', async ({
    page,
  }) => {
    await mockAi(page, { plan: 'beta_premium' });
    await onboard(page, 'ai-cap@example.com');
    let form = await openMenuForm(page);
    await expect(form.getByTestId('meal-plan-ai-remaining')).toHaveText(
      'Hoy te queda 1 menú con IA.',
    );
    await form.getByTestId('meal-plan-submit').click();
    let preview = await screen(page, 'meal-plan-preview');
    await expect(preview.getByTestId('meal-plan-ai-approximate')).toBeVisible();

    await preview.getByTestId('meal-plan-back').click();
    form = await screen(page, 'meal-plan-form');
    await expect(form.getByTestId('meal-plan-ai-none-left')).toHaveText(
      'Hoy ya has usado tus menús con IA: te propondremos el menú sin IA.',
    );
    await expect(form.getByTestId('meal-plan-preference')).toHaveCount(0);
    await expect(form.getByTestId('meal-plan-submit')).toHaveText('Proponer');
    await form.getByTestId('meal-plan-submit').click();
    preview = await screen(page, 'meal-plan-preview');
    await expect(preview.getByTestId('meal-plan-ai-fallback-cap')).toHaveText(
      'Hoy ya has usado tus menús con IA. Este es el menú sin IA.',
    );
    expect((await stored(page)).jobs).toHaveLength(1);
  });

  test('leaving the wait: Today follows the menu, then offers it; a cancelled one never shows (D42, D46)', async ({
    page,
  }) => {
    await mockAi(page, { stepMs: 1500 });
    await onboard(page, 'ai-today@example.com');
    let form = await openMenuForm(page);
    await form.getByTestId('meal-plan-submit').click();
    let wait = await screen(page, 'meal-plan-ai-waiting');
    await wait.getByTestId('meal-plan-ai-leave').click();

    const today = await screen(page, 'today-screen');
    await expect(today.getByTestId('today-meal-plan-running')).toBeVisible();
    const ready = today.getByTestId('today-meal-plan-ready');
    await expect(ready).toContainText('Tienes una propuesta para 5 días.');
    await ready.getByTestId('today-meal-plan-open').click();
    const preview = await screen(page, 'meal-plan-preview');
    await expect(preview.getByTestId(`meal-plan-reason-${REST_OF_WEEK[0]}`)).toBeVisible();
    await preview.getByTestId('meal-plan-back').click();
    form = await screen(page, 'meal-plan-form');

    // Cancelled: back to the form, the job seen, nothing on Today.
    await form.getByTestId('meal-plan-submit').click();
    wait = await screen(page, 'meal-plan-ai-waiting');
    await expect(wait.getByTestId('meal-plan-ai-cancel')).toBeEnabled();
    await wait.getByTestId('meal-plan-ai-cancel').click();
    form = await screen(page, 'meal-plan-form');
    await form.getByTestId('meal-plan-cancel').click();
    await expect
      .poll(async () => (await stored(page)).jobs.map((j) => [j.status, j.seenAt !== null]))
      .toEqual([
        ['succeeded', true],
        ['cancelled', true],
      ]);
    const back = await openTab(page, 'today');
    await expect(back.locator('[data-testid^="today-meal-plan-"]')).toHaveCount(0);
  });

  test('a failed menu on Today: "Volver a intentarlo" opens the form (D46)', async ({ page }) => {
    await mockAi(page, { fail: 'invalid_output', stepMs: 800 });
    await onboard(page, 'ai-failed@example.com');
    const form = await openMenuForm(page);
    await form.getByTestId('meal-plan-submit').click();
    const wait = await screen(page, 'meal-plan-ai-waiting');
    await wait.getByTestId('meal-plan-ai-leave').click();

    const today = await screen(page, 'today-screen');
    const failed = today.getByTestId('today-meal-plan-failed');
    await expect(failed).toContainText('No hemos podido preparar tu menú con IA');
    await failed.getByTestId('today-meal-plan-retry').click();
    await screen(page, 'meal-plan-form');
    await expect.poll(async () => (await stored(page)).jobs[0]?.seenAt ?? null).not.toBeNull();
  });

  test('a safety term in the preference: the assistant’s reply, then no menus (spec 021 D8, AC14, D44)', async ({
    page,
  }) => {
    await mockAi(page);
    await onboard(page, 'ai-safety@example.com');
    const form = await openMenuForm(page);
    await form.getByTestId('meal-plan-preference').fill(SIGNAL);
    await form.getByTestId('meal-plan-submit').click();

    const safety = await screen(page, 'meal-plan-safety');
    await expect(safety.getByTestId('ask-reply-support')).toBeVisible();
    await expect
      .poll(async () => (await stored(page)).profile?.safetyFlags)
      .toContain('ed_soft_stop');
    expect((await stored(page)).jobs).toHaveLength(0);
    await safety.getByTestId('meal-plan-safety-back').click();
    const unavailable = await screen(page, 'meal-plan-unavailable');
    await expect(unavailable).toContainText(
      'Los menús propuestos no están disponibles ahora. Si quieres un plan, un dietista-nutricionista puede hacerlo contigo.',
    );
  });

  test('without AI menus on the plan, the form has no AI part (AC10)', async ({ page }) => {
    await mockAi(page, { plan: 'beta' });
    await onboard(page, 'ai-none@example.com');
    const form = await openMenuForm(page);
    await expect(form.getByTestId('meal-plan-ai')).toHaveCount(0);
    await expect(form.getByTestId('meal-plan-submit')).toHaveText('Proponer');
    await form.getByTestId('meal-plan-submit').click();
    const preview = await screen(page, 'meal-plan-preview');
    await expect(preview.locator('[data-testid^="meal-plan-ai-"]')).toHaveCount(0);
  });
});
