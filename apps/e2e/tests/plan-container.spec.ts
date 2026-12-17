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
 * The plan container (spec 028 AC12, AC14–AC16), on the web build with the mock backend. The clock
 * starts on Wednesday 16 December 2026 at noon in Madrid and keeps running (`setSystemTime`: the
 * offline cache saves through a throttle that waits on `Date.now()`), so a menu of "lo que queda de
 * semana" covers Wednesday 16 to Sunday 20.
 */
const WEDNESDAY = new Date('2026-12-16T12:00:00+01:00');
const TODAY = '2026-12-16';
const THURSDAY = '2026-12-17';
const SUNDAY = '2026-12-20';
/** Must match `MOCK_PLAN_KEY` in packages/api-client/src/mock/ai-jobs.ts. */
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';

interface StoredRecord {
  mealItems: { plannedItemId: string | null; deleted: boolean }[];
  plannedMealItems: {
    id: string;
    localDate: string;
    label: string;
    containerId: string | null;
    origin: string;
    deletedAt: string | null;
  }[];
  planContainers: {
    id: string;
    origin: string;
    fromDate: string;
    toDate: string;
    deletedAt: string | null;
  }[];
}

/** What the mock server holds, without deleted rows. */
async function stored(page: Page) {
  const record = await mockRecord<StoredRecord>(page);
  return {
    logged: (record?.mealItems ?? []).filter((i) => !i.deleted),
    planned: (record?.plannedMealItems ?? []).filter((i) => i.deletedAt === null),
    containers: record?.planContainers ?? [],
  };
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

/** Today → "Semana" (spec 010 AC7). */
async function openWeekView(page: Page): Promise<Locator> {
  const today = await openTab(page, 'today');
  await today.getByTestId('today-view-week').click();
  await expect(today.getByTestId('today-view-week')).toHaveAttribute('aria-checked', 'true');
  return today.getByTestId('today-week');
}

/** "Proponer menú" with the defaults (Wednesday to Sunday, four meals) → "Añadir al plan". */
async function acceptMenu(page: Page): Promise<void> {
  const week = await openWeekView(page);
  await week.getByTestId('week-meal-plan').click();
  const form = await screen(page, 'meal-plan-form');
  await expect(form.getByTestId('meal-plan-submit')).toBeEnabled();
  await form.getByTestId('meal-plan-submit').click();
  const preview = await screen(page, 'meal-plan-preview');
  await preview.getByTestId('meal-plan-accept').click();
  await screen(page, 'today-screen');
}

test.describe('the plan container (spec 028)', () => {
  test('a menu: its origin line, "Quitar este menú" with the count and the days, "Deshacer"; logged and hand-made meals stay (AC12, AC14–AC16)', async ({
    page,
  }) => {
    await onboard(page, 'container@example.com');

    // AC12: the plan of the beta, from the entitlements.
    const profile = await openTab(page, 'profile');
    await expect(profile.getByTestId('profile-plan')).toHaveText('Plan: Beta');

    // AC14: one write stores the menu and its items, which the API marks as the menu's.
    await acceptMenu(page);
    await expect.poll(async () => (await stored(page)).planned.length).toBeGreaterThan(0);
    const { planned, containers } = await stored(page);
    expect(containers).toEqual([
      expect.objectContaining({
        origin: 'menu',
        fromDate: TODAY,
        toDate: SUNDAY,
        deletedAt: null,
      }),
    ]);
    const menuId = containers[0]!.id;
    expect(planned.every((i) => i.containerId === menuId && i.origin === 'menu')).toBe(true);

    // Today's breakfast is logged from the plan: it is no longer pending.
    const food = await openTab(page, 'food');
    await expect(food.getByTestId('meal-planned-origin').first()).toHaveText('Del menú propuesto');
    await food.getByTestId('meal-breakfast-log-planned').click();
    await expect.poll(async () => (await stored(page)).logged.length).toBeGreaterThan(0);
    const loggedIds = new Set((await stored(page)).logged.map((i) => i.plannedItemId));

    // A meal added by hand to Thursday has no origin line (AC15).
    const view = await openWeekView(page);
    await view.getByTestId(`week-day-${THURSDAY}`).click();
    let day = await screen(page, 'day-screen');
    await day.getByTestId('day-plan-add-dinner').click();
    const add = await screen(page, 'food-add-screen');
    await add.getByTestId('food-search').fill('pechuga');
    await add
      .getByTestId('food-results')
      .getByText('Pechuga de pollo a la plancha', { exact: true })
      .click();
    await page.getByTestId('portion-submit').click();
    await expect(add.getByTestId('food-added')).toContainText('Añadido al plan');
    await add.getByTestId('food-add-done').click();
    day = await screen(page, 'day-screen');
    const thursdayMenu = planned.filter((i) => i.localDate === THURSDAY).length;
    await expect(day.getByTestId('day-plan-item')).toHaveCount(thursdayMenu + 1);
    await expect(day.getByTestId('day-plan-item-origin')).toHaveCount(thursdayMenu);
    await expect(day.getByTestId('day-plan-item-origin').first()).toHaveText('Del menú propuesto');

    // AC15, AC16: the item's sheet says where it came from and offers "Quitar este menú".
    await day.getByTestId('day-plan-item').first().click();
    const sheet = await screen(page, 'plan-item-sheet');
    await expect(sheet.getByTestId('plan-item-origin')).toHaveText('Del menú propuesto');
    await sheet.getByTestId('plan-item-remove-menu').click();
    const pending = planned.filter((i) => !loggedIds.has(i.id)).length;
    await expect(sheet.getByTestId('plan-item-remove-menu-confirm')).toContainText(
      `Se quitarán ${pending} comidas pendientes del menú del 16 dic al 20 dic. Lo que ya registraste se queda.`,
    );
    await sheet.getByTestId('plan-item-remove-menu-yes').click();
    day = await screen(page, 'day-screen');
    await expect(day.getByTestId('undo-toast')).toContainText('Menú quitado del plan');
    await expect
      .poll(async () => (await stored(page)).planned.map((i) => i.label).sort())
      .toEqual(
        [
          ...planned.filter((i) => loggedIds.has(i.id)).map((i) => i.label),
          'Pechuga de pollo a la plancha',
        ].sort(),
      );
    expect((await stored(page)).containers[0]!.deletedAt).not.toBeNull();
    await expect(day.getByTestId('day-plan-item-origin')).toHaveCount(0);

    // "Deshacer" (10 s) brings back exactly those meals and the menu.
    await day.getByTestId('undo').click();
    await expect.poll(async () => (await stored(page)).planned.length).toBe(planned.length + 1);
    expect((await stored(page)).containers[0]!.deletedAt).toBeNull();
    await expect(day.getByTestId('day-plan-item-origin')).toHaveCount(thursdayMenu);
  });

  test('a lab account reads "Plan: Beta con IA avanzada" (AC12)', async ({ page }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, JSON.stringify({ plan: 'beta_lab' }));
    }, MOCK_PLAN_KEY);
    await onboard(page, 'lab@example.com');
    const profile = await openTab(page, 'profile');
    await expect(profile.getByTestId('profile-plan')).toHaveText('Plan: Beta con IA avanzada');
  });
});
