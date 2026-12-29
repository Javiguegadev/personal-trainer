import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  mockRecord,
  openTab,
  screen,
  signInWithEmail,
  type Activity,
} from './app';

/**
 * Today as a panel (spec 039) on the web mock build. The clock starts on Monday 14 December 2026 at 16:00
 * (Europe/Madrid). The workouts of the watch come from the scripted health store of spec 027.
 */
const MONDAY = new Date('2026-12-14T16:00:00+01:00');
const RUNNING = 37;
const SIGNAL = 'Llevo días provocándome el vómito después de cenar';

interface StoredWorkout {
  minutes: number;
  sessionRpe: number | null;
  importPlatform: string | null;
}
const workouts = async (page: Page) =>
  (await mockRecord<{ workouts: StoredWorkout[] }>(page))?.workouts ?? [];

async function onboard(page: Page, email: string, training: Activity[] = []): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 30,
    height: { cm: '180' },
    weight: '80',
    job: 'sedentary',
    training,
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  const today = await confirmSummary(page);
  await today.getByTestId('today-view-day').click();
  return today;
}

/** Runs of 40 minutes at 10:00, so many days ago, in the scripted store. */
async function addRuns(page: Page, daysAgo: number[]): Promise<void> {
  await page.evaluate(
    ([days, type]) => {
      const { __ptHealth } = globalThis as unknown as {
        __ptHealth: { addWorkout: (w: Record<string, unknown>) => void };
      };
      for (const ago of days as number[]) {
        const start = new Date();
        start.setDate(start.getDate() - ago);
        start.setHours(10, 0, 0, 0);
        __ptHealth.addWorkout({
          externalId: `run-${ago}`,
          type,
          startedAt: start.toISOString(),
          endedAt: new Date(start.getTime() + 40 * 60_000).toISOString(),
          minutes: 40,
          originName: 'Garmin Connect',
        });
      }
    },
    [daysAgo, RUNNING] as const,
  );
}

test.describe('Today as a panel (spec 039)', () => {
  test('the order, the tiles without data and the food suggestion with "Ocultar" (AC1, AC3, AC5, AC6, AC12)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    let today = await onboard(page, 'panel@example.com');

    // AC5: 16:00 with nothing logged; the action opens the add screen.
    await expect(today.getByTestId('suggestion-food')).toHaveText(
      'Aún no has registrado comida hoy.',
    );
    await expect(today.getByTestId('sleep-recovery-empty')).toContainText(
      'Cuéntanos cómo has dormido',
    );
    await expect(today.getByTestId('load-empty')).toContainText('Registra un entreno');

    // AC1: from top to bottom; water and weight share a row (AC2).
    const top = async (id: string) => (await today.getByTestId(id).boundingBox())!.y;
    const order = [
      'today-suggestion',
      'sleep-recovery-empty',
      'targets-card',
      'load-empty',
      'today-workout',
      'water-card',
    ];
    const tops = [];
    for (const id of order) tops.push(await top(id));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(await top('weight-card')).toBe(await top('water-card'));

    // AC12: what explains the targets is in Comida.
    await expect(today.getByTestId('feedback')).toHaveCount(0);

    await today.getByTestId('suggestion-action').click();
    const add = await screen(page, 'food-add-screen');
    await add.getByTestId('food-add-done').or(add.getByTestId('back-link')).first().click();

    // AC6: hidden until tomorrow, also after a reload.
    today = await screen(page, 'today-screen');
    await today.getByTestId('suggestion-hide').click();
    await expect(today.getByTestId('today-suggestion')).toHaveCount(0);
    await page.reload();
    today = await screen(page, 'today-screen');
    await expect(today.getByTestId('targets-card')).toBeVisible();
    await expect(today.getByTestId('today-suggestion')).toHaveCount(0);
    await page.clock.setSystemTime(new Date('2026-12-15T16:00:00+01:00'));
    await page.reload();
    today = await screen(page, 'today-screen');
    await expect(today.getByTestId('suggestion-food')).toBeVisible();
  });

  test('the check-in gives sleep and recovery in words (AC4, AC9–AC11)', async ({ page }) => {
    await page.clock.setSystemTime(MONDAY);
    const today = await onboard(page, 'panel-sleep@example.com', [{}]);
    const card = today.getByTestId('checkin-card');
    await expect(card).toBeVisible();
    await expect(today.getByTestId('sleep-tile')).toHaveCount(0);
    await card.getByTestId('checkin-sleep-5_6').click();
    await card.getByTestId('checkin-save').click();

    await expect(card).toHaveCount(0);
    await expect(today.getByTestId('sleep-tile-value')).toHaveText('5 h 30 min');
    await expect(today.getByTestId('recovery-state')).toHaveText('Algo baja');
    await expect(today.getByTestId('readiness-line')).toHaveAttribute(
      'aria-label',
      /^Recuperación: Algo baja\. Has dormido poco/,
    );
    await today.getByTestId('readiness-line').click();
    await screen(page, 'checkin-screen');
  });

  test('watch workouts: the load by minutes, the effort with one tap, its undo, and the next sync (AC13–AC18)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    await page.addInitScript(() => {
      (globalThis as { __ptHealthFake?: unknown }).__ptHealthFake = { platform: 'apple_health' };
    });
    let today = await onboard(page, 'panel-load@example.com');
    await addRuns(page, [1, 8, 15, 22]);
    await today.getByTestId('health-today-connect').click();
    const health = await screen(page, 'health-screen');
    await health.getByTestId('health-connect').click();
    await expect.poll(async () => (await workouts(page)).length).toBe(4);
    await health.getByTestId('back-link').click();

    // AC14, AC15: no efforts, so it compares minutes: 40 against a usual 40.
    today = await screen(page, 'today-screen');
    const tile = today.getByTestId('load-tile');
    await expect(tile.getByTestId('load-state')).toHaveText('Como siempre');
    await expect(tile).toContainText('40 min en 7 días');
    await expect(tile).toContainText('Comparado por minutos');

    // AC17: one tap, with "Deshacer".
    await expect(tile).toContainText('¿Cómo de duro fue?');
    await tile.getByTestId('effort-choice-hard').click();
    const efforts = async () => (await workouts(page)).map((w) => w.sessionRpe).sort();
    await expect.poll(efforts).toEqual([7, null, null, null]);
    await tile.getByTestId('undo').click();
    await expect.poll(efforts).toEqual([null, null, null, null]);
    await tile.getByTestId('effort-choice-medium').click();
    await expect.poll(efforts).toEqual([5, null, null, null]);

    // AC16, AC17: the detail, with the older ones still without an effort.
    await tile.getByTestId('load-open').click();
    const load = await screen(page, 'load-screen');
    await expect(load.getByTestId('load-usual')).toHaveText('Tu semana habitual: 40 min');
    await expect(load.getByTestId('load-how')).toContainText('No mide tu forma ni el riesgo');
    for (let left = 3; left > 0; left--) {
      await expect(load.getByTestId('load-missing').getByTestId('effort-choice-hard')).toHaveCount(
        left,
      );
      await load.getByTestId('effort-choice-hard').first().click();
    }
    await expect(load.getByTestId('load-missing')).toHaveCount(0);
    // By effort now: 40 × 5 against 40 × 7.
    await expect(load.getByTestId('load-week')).toHaveText('Carga de estos 7 días: 200');
    await expect(load.getByTestId('load-usual')).toHaveText('Tu semana habitual: 280');
    await expect(load.getByTestId('load-detail-state')).toHaveText('Por debajo de lo habitual');

    await expect.poll(efforts).toEqual([5, 7, 7, 7]);

    // AC18: another sync duplicates nothing, and the source line stays.
    await page.goto('/');
    await screen(page, 'today-screen');
    await addRuns(page, [1, 8, 15, 22]);
    const again = await openTab(page, 'profile');
    await again.getByTestId('open-health').click();
    await (await screen(page, 'health-screen')).getByTestId('health-sync-now').click();
    await expect.poll(efforts).toEqual([5, 7, 7, 7]);
    expect((await workouts(page)).every((w) => w.importPlatform === 'apple_health')).toBe(true);
  });

  test('ed_soft_stop: no load, no suggestion of food or training (Safety)', async ({ page }) => {
    await page.clock.setSystemTime(MONDAY);
    let today = await onboard(page, 'panel-soft-stop@example.com', [{}]);
    await today.getByTestId('today-ask').click();
    const ask = await screen(page, 'ask-screen');
    await ask.getByTestId('ask-field').fill(SIGNAL);
    await ask.getByTestId('ask-send').click();
    await expect(ask.getByTestId('support-resources')).toBeVisible();
    await ask.getByTestId('back-link').click();
    today = await screen(page, 'today-screen');
    await expect(today.getByTestId('water-card')).toBeVisible();
    for (const id of ['load-tile', 'load-empty', 'today-suggestion', 'summary-kcal']) {
      await expect(today.getByTestId(id)).toHaveCount(0);
    }
    await page.goto('/training/load');
    await expect((await screen(page, 'load-screen')).getByTestId('load-unavailable')).toBeVisible();
  });
});
