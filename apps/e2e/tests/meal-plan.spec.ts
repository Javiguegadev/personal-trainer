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
 * Meal plans, parts (a) and (b) (spec 025), on the web build with the mock backend, which serves the
 * 60 real dishes computed with the importer's `@pt/core` functions (D22). The clock starts on
 * Wednesday 16 December 2026 at noon in Madrid and keeps running (`setSystemTime`: the offline cache
 * saves through a throttle that waits on `Date.now()`), so "lo que queda de semana" is Wednesday to
 * Sunday and the plan is the same on every run (AC6: same inputs, same seed).
 */
const WEDNESDAY = new Date('2026-12-16T12:00:00+01:00');
const REST_OF_WEEK = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
const SIGNAL = 'Después de cenar me obligo a vomitar para no engordar';

interface StoredRecord {
  profile: { safetyFlags: string[] } | null;
  mealItems: { label: string; inputMethod: string; deleted: boolean }[];
  plannedMealItems: {
    localDate: string;
    mealType: string;
    label: string;
    servings: number | null;
    deletedAt: string | null;
  }[];
}

/** What the mock server holds, without deleted rows. */
async function stored(page: Page) {
  const record = await mockRecord<StoredRecord>(page);
  return {
    profile: record?.profile ?? null,
    mealItems: (record?.mealItems ?? []).filter((i) => !i.deleted),
    planned: (record?.plannedMealItems ?? []).filter((i) => i.deletedAt === null),
  };
}

async function onboard(
  page: Page,
  email: string,
  extra: { allergies?: string; pregnancy?: boolean } = {},
): Promise<Locator> {
  await page.clock.setSystemTime(WEDNESDAY);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: extra.pregnancy ? 'female' : 'male',
    age: 30,
    height: { cm: extra.pregnancy ? '165' : '178' },
    weight: extra.pregnancy ? '62' : '78',
    job: 'sedentary',
    goal: 'maintain',
  });
  if (extra.allergies) await form.getByTestId('field-allergies').fill(extra.allergies);
  if (extra.pregnancy) {
    // No targets in pregnancy (spec 001): the summary has no kcal to wait for.
    await form.getByTestId('field-pregnancy').click();
    await form.getByTestId('form-continue').click();
    await (await screen(page, 'onboarding-summary-screen')).getByTestId('confirm-profile').click();
    return screen(page, 'today-screen');
  }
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

/** The planner's "Proponer menú" → the form, with the dishes ready. */
async function openMenuForm(page: Page): Promise<Locator> {
  const week = await openWeekView(page);
  await week.getByTestId('week-meal-plan').click();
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

test.describe('meal plans (spec 025)', () => {
  test('a dish from the search: tagged, its screen, a version back to the log; planned from a dish opened alone (AC2, AC3, AC15)', async ({
    page,
  }) => {
    await onboard(page, 'dish@example.com');
    const food = await openTab(page, 'food');
    await food.getByTestId('meal-breakfast-add').click();
    let add = await screen(page, 'food-add-screen');

    // AC2: a version is found with its dish name and variant, tagged "Plato".
    await add.getByTestId('food-search').fill('tostada de pavo');
    const row = add
      .getByTestId('food-results')
      .getByTestId('food-dish-tostada-pavo-queso-high_protein');
    await expect(row).toContainText('Tostada de pavo, queso fresco y tomate · alto en proteína');
    await expect(row).toContainText('Plato · 1 ración');
    await row.getByTestId('food-dish-tostada-pavo-queso-high_protein-open').click();
    let sheet = await screen(page, 'portion-sheet');
    await expect(sheet.getByTestId('portion-recipe')).toHaveText('Plato · 4 ingredientes');

    // AC3: the dish screen, on the version it was opened from.
    await sheet.getByTestId('dish-open').click();
    const dish = await screen(page, 'dish-screen');
    await expect(dish.getByTestId('dish-name')).toHaveText(
      'Tostada de pavo, queso fresco y tomate',
    );
    for (const variant of ['balanced', 'high_protein', 'light', 'energy']) {
      await expect(dish.getByTestId(`dish-variant-${variant}`)).toContainText('kcal');
    }
    await expect(dish.getByTestId('dish-variant-high_protein')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(dish.getByTestId('dish-ingredients')).toContainText('Pechuga de pavo en lonchas');
    await expect(dish.getByTestId('dish-steps')).toContainText('Tuesta el pan.');
    await expect(dish.getByTestId('dish-meta')).toContainText('5 min');
    await expect(dish.getByTestId('dish-allergens')).toContainText('gluten');
    await expect(dish.getByTestId('dish-allergens')).toContainText(
      'Comprueba siempre las etiquetas',
    );
    await expect(dish.getByTestId('dish-diets')).toHaveText('Apto para dieta omnívora');
    await expect(dish.getByTestId('dish-pregnancy')).toHaveCount(0);

    // The lighter version goes back to the add screen, which logs it like any food.
    await dish.getByTestId('dish-variant-light').click();
    await expect(dish.getByTestId('dish-ingredients')).toBeVisible();
    await dish.getByTestId('dish-choose').click();
    sheet = await screen(page, 'portion-sheet');
    await expect(sheet).toContainText('Tostada de pavo, queso fresco y tomate · ligero');
    await sheet.getByTestId('portion-submit').click();
    add = await screen(page, 'food-add-screen');
    await expect(add.getByTestId('food-added')).toContainText(
      'Tostada de pavo, queso fresco y tomate · ligero · 1 ración',
    );
    await expect
      .poll(async () => (await stored(page)).mealItems.map((i) => `${i.label} ${i.inputMethod}`))
      .toEqual(['Tostada de pavo, queso fresco y tomate · ligero search']);

    // AC15: a dish with something AESAN advises against says so, for everyone.
    await add.getByTestId('food-search').fill('pan con tomate y jamón');
    await add
      .getByTestId('food-results')
      .getByTestId('food-dish-pan-tomate-jamon-balanced-open')
      .click();
    await (await screen(page, 'portion-sheet')).getByTestId('dish-open').click();
    const ham = await screen(page, 'dish-screen');
    await expect(ham.getByTestId('dish-pregnancy')).toContainText('No recomendado en el embarazo');

    // Opened alone (a link): "Planificar" asks the day, then the add screen plans it there.
    const url = new URL(page.url());
    await page.goto(url.pathname);
    const alone = await screen(page, 'dish-screen');
    await expect(alone.getByTestId('dish-add')).toHaveText('Añadir al registro');
    await alone.getByTestId('dish-plan').click();
    await alone.getByTestId('dish-plan-day-2026-12-18').click();
    sheet = await screen(page, 'portion-sheet');
    await expect(sheet.getByTestId('portion-submit')).toHaveText('Añadir al plan');
    await sheet.getByTestId('portion-submit').click();
    await expect
      .poll(async () => (await stored(page)).planned.map((i) => `${i.localDate} ${i.label}`))
      .toEqual(['2026-12-18 Pan con tomate y jamón serrano']);
  });

  test('"Proponer menú": the form, the menu, "Cambiar", "Quitar", "Otra propuesta", then "Añadir al plan" and "Deshacer" (AC4–AC8)', async ({
    page,
  }) => {
    await onboard(page, 'menu@example.com');
    const form = await openMenuForm(page);

    // AC4: the days, the meals a day, the time per meal, the own recipes, the profile read-only.
    await expect(form.getByTestId('meal-plan-days-rest_of_week')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(form.getByTestId('meal-plan-picked')).toHaveText('5 de 7 días elegidos');
    await expect(form.getByTestId('meal-plan-meals-4')).toHaveAttribute('aria-checked', 'true');
    await expect(form.getByTestId('meal-plan-time-any')).toHaveAttribute('aria-checked', 'true');
    await expect(form.getByTestId('meal-plan-own-recipes')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(form.getByTestId('meal-plan-diet')).toHaveText('Dieta: Omnívora');
    await expect(form.getByTestId('meal-plan-allergies')).toHaveText(
      'Sin alergias ni intolerancias indicadas',
    );
    await expect(form.getByTestId('meal-plan-change-profile')).toBeVisible();
    // Picked days: none is no plan; at most seven.
    await form.getByTestId('meal-plan-days-pick').click();
    await expect(form.getByTestId('meal-plan-no-days')).toBeVisible();
    await expect(form.getByTestId('meal-plan-submit')).toBeDisabled();
    await form.getByTestId('meal-plan-days-rest_of_week').click();
    await form.getByTestId('meal-plan-meals-3').click();
    await form.getByTestId('meal-plan-time-30').click();

    // AC5: each day with its meals and its totals against the targets, every one within.
    await form.getByTestId('meal-plan-submit').click();
    const preview = await screen(page, 'meal-plan-preview');
    for (const day of REST_OF_WEEK) {
      const card = preview.getByTestId(`meal-plan-day-${day}`);
      for (const meal of ['breakfast', 'lunch', 'dinner']) {
        await expect(card.getByTestId(`meal-plan-slot-${meal}-amount`)).toContainText('kcal');
      }
      await expect(card.getByTestId('meal-plan-slot-afternoon_snack')).toHaveCount(0);
      await expect(card.getByTestId('meal-plan-total-kcal')).toContainText('kcal');
      await expect(card.getByTestId('meal-plan-within')).toBeVisible();
    }
    // AC8: nothing is written before "Añadir al plan".
    expect((await stored(page)).planned).toHaveLength(0);

    // AC7: "Cambiar" offers up to three other dishes; one replaces the meal and the totals follow.
    const first = preview.getByTestId(`meal-plan-day-${REST_OF_WEEK[0]}`);
    const lunch = first.getByTestId('meal-plan-dish-lunch');
    const before = await lunch.innerText();
    const totalsBefore = await first.getByTestId('meal-plan-total-kcal').innerText();
    await first.getByTestId('meal-plan-change-lunch').click();
    const alternatives = first.getByTestId('meal-plan-alternatives');
    const options = alternatives.locator('[data-testid^="meal-plan-alternative-"]');
    await expect(options.first()).toBeVisible();
    expect(await options.count()).toBeLessThanOrEqual(3);
    const pickedLabel = (await options.first().innerText()).split('\n')[0];
    await options.first().click();
    await expect(alternatives).toHaveCount(0);
    await expect(lunch).toHaveText(pickedLabel ?? '');
    expect(pickedLabel).not.toBe(before);

    // "Quitar": the meal leaves the menu and the totals update at once.
    await first.getByTestId('meal-plan-remove-dinner').click();
    await expect(first.getByTestId('meal-plan-slot-dinner')).toHaveCount(0);
    await expect(first.getByTestId('meal-plan-total-kcal')).not.toHaveText(totalsBefore);

    // "Otra propuesta": that day only, with another seed.
    const second = preview.getByTestId(`meal-plan-day-${REST_OF_WEEK[1]}`);
    const third = preview.getByTestId(`meal-plan-day-${REST_OF_WEEK[2]}`);
    const thirdBefore = await slotLabels(third);
    await second.getByTestId(`meal-plan-another-${REST_OF_WEEK[1]}`).click();
    await expect(second.getByTestId('meal-plan-within')).toBeVisible();
    expect(await slotLabels(third)).toEqual(thirdBefore);
    const shown = await slotLabels(preview);
    expect(shown).toHaveLength(14);

    // AC8: one write, the planner shows the meals, and "Deshacer" removes exactly them.
    await preview.getByTestId('meal-plan-accept').click();
    const today = await screen(page, 'today-screen');
    await expect(today.getByText('Añadidas al plan: 14 comidas')).toBeVisible();
    await expect.poll(async () => (await stored(page)).planned).toHaveLength(14);
    const planned = (await stored(page)).planned;
    expect([...new Set(planned.map((i) => i.localDate))].sort()).toEqual(REST_OF_WEEK);
    expect(planned.every((i) => i.servings !== null)).toBe(true);
    await expect(today.getByTestId('today-week')).toContainText('Plan:');
    await today.getByRole('button', { name: 'Deshacer' }).click();
    await expect.poll(async () => (await stored(page)).planned).toHaveLength(0);
  });

  test('an allergy the dictionary does not know is checked by name; a known one is never proposed (AC6, AC9)', async ({
    page,
  }) => {
    await onboard(page, 'menu-allergy@example.com', { allergies: 'lactosa, kiwi' });
    const form = await openMenuForm(page);
    await expect(form.getByTestId('meal-plan-allergies')).toHaveText(
      'Alergias o intolerancias: lactosa y kiwi',
    );
    await form.getByTestId('meal-plan-submit').click();
    const preview = await screen(page, 'meal-plan-preview');
    await expect(preview.getByTestId('meal-plan-note-allergy_by_name')).toHaveText(
      'Hemos comprobado «kiwi» solo por el nombre de los ingredientes.',
    );
    const labels = (await slotLabels(preview)).join(' ').toLowerCase();
    expect(labels.length).toBeGreaterThan(0);
    for (const word of ['kiwi', 'yogur', 'queso', 'requesón', 'leche']) {
      expect(labels).not.toContain(word);
    }
  });

  test('no menus with an eating-disorder signal: the planner says why (AC14)', async ({ page }) => {
    await onboard(page, 'menu-soft-stop@example.com');
    const today = await openTab(page, 'today');
    await today.getByTestId('today-ask').click();
    const ask = await screen(page, 'ask-screen');
    await ask.getByTestId('ask-field').fill(SIGNAL);
    await ask.getByTestId('ask-send').click();
    await expect
      .poll(async () => (await stored(page)).profile?.safetyFlags)
      .toContain('ed_soft_stop');
    await page.goto('/');
    const week = await openWeekView(page);
    await expect(week.getByTestId('week-meal-plan')).toHaveCount(0);
    await expect(week.getByTestId('week-meal-plan-unavailable')).toHaveText(
      'Los menús propuestos no están disponibles ahora. Si quieres un plan, un dietista-nutricionista puede hacerlo contigo.',
    );
    const food = await openTab(page, 'food');
    await expect(food.getByTestId('food-meal-plan')).toHaveCount(0);
  });

  test('pregnancy: no targets, so no menu; the planner points to the midwife or doctor (AC15)', async ({
    page,
  }) => {
    await onboard(page, 'menu-pregnancy@example.com', { pregnancy: true });
    const week = await openWeekView(page);
    await expect(week.getByTestId('week-meal-plan')).toHaveCount(0);
    await expect(week.getByTestId('week-meal-plan-unavailable')).toHaveText(
      'Con embarazo o lactancia, las necesidades cambian: tu matrona o tu médico pueden ayudarte con un menú.',
    );
    const food = await openTab(page, 'food');
    await expect(food.getByTestId('food-meal-plan')).toHaveCount(0);
  });
});
