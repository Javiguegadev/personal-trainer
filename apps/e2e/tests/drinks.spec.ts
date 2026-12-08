import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  localToday,
  mockRecord,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/**
 * Drinks in millilitres (spec 020 AC3–AC5), on the web build with the mock backend: its catalog
 * drinks are in ml with the density of the real CSV (milk 1.03, beer 1.01).
 */

interface StoredItem {
  localDate: string;
  label: string;
  grams: number | null;
  unit: 'g' | 'ml';
  servingId: string | null;
  inputMethod: string;
  nutrients: { kcal: number };
  deleted: boolean;
}

async function storedItems(page: Page): Promise<StoredItem[]> {
  const record = await mockRecord<{ mealItems: StoredItem[] }>(page);
  return (record?.mealItems ?? []).filter((item) => !item.deleted);
}

async function onboard(page: Page, email: string): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 30,
    height: { cm: '175' },
    weight: '80',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** Searches in the add screen of a meal and opens the portion sheet of the food with that key. */
async function openDrink(
  page: Page,
  food: Locator,
  meal: string,
  query: string,
  key: string,
): Promise<Locator> {
  await food.getByTestId(`meal-${meal}-add`).click();
  const add = await screen(page, 'food-add-screen');
  await add.getByTestId('food-search').fill(query);
  await add.getByTestId('food-results').getByTestId(`food-${key}-open`).click();
  return screen(page, 'portion-sheet');
}

/** "Añadir", then "Listo": back to the Food tab. */
async function logAndClose(page: Page, sheet: Locator): Promise<Locator> {
  await sheet.getByTestId('portion-submit').click();
  const add = await screen(page, 'food-add-screen');
  await expect(add.getByTestId('food-added')).toBeVisible();
  await add.getByTestId('food-add-done').click();
  return screen(page, 'food-screen');
}

test.describe('drinks in millilitres (spec 020)', () => {
  test('milk by its glass, beer by ml, and yesterday’s milk in grams repeated in ml (AC3–AC5)', async ({
    page,
  }) => {
    await onboard(page, 'drinks@example.com');
    let food = await openTab(page, 'food');
    const day = await localToday(page);

    // AC3: yesterday, milk by "1 vaso (250 ml)": 47.7 kcal per 100 g × 1.03 = 49.13 per 100 ml.
    await food.getByTestId('food-day').getByRole('radio').nth(1).click();
    await food.getByTestId('meal-breakfast-add').click();
    const add = await screen(page, 'food-add-screen');
    await add.getByTestId('food-search').fill('leche');
    await expect(add.getByTestId('food-c-leche-semidesnatada')).toContainText(
      '1 vaso (250 ml) · 123 kcal',
    );
    await add.getByTestId('food-c-leche-semidesnatada-open').click();
    const milk = await screen(page, 'portion-sheet');
    await expect(milk.getByTestId('portion-serving-grams')).toHaveText('Mililitros');
    await expect(milk.getByTestId('portion-kcal')).toHaveText('123 kcal');
    food = await logAndClose(page, milk);
    await expect(food.getByTestId('meal-breakfast')).toContainText('1 vaso (250 ml)');
    await expect
      .poll(async () => (await storedItems(page)).map((i) => [i.grams, i.unit]))
      .toEqual([[250, 'ml']]);

    // AC4: an item stored before this change, in grams, keeps its grams and its snapshot. The mock DB
    // is changed as the next page loads: the running app could save its own copy over it.
    await page.addInitScript(() => {
      const key = 'pt.mock-db.v13';
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<
        string,
        { mealItems: Record<string, unknown>[] }
      >;
      for (const record of Object.values(db)) {
        for (const item of record.mealItems) {
          Object.assign(item, {
            servingId: null,
            servings: null,
            servingLabel: null,
            grams: 250,
            unit: 'g',
          });
        }
      }
      localStorage.setItem(key, JSON.stringify(db));
    });
    await page.goto('/');
    food = await openTab(page, 'food');
    await food.getByTestId('food-day').getByRole('radio').nth(1).click();
    await expect(food.getByTestId('meal-breakfast')).toContainText('250 g');
    await expect(food.getByTestId('meal-breakfast-kcal')).toHaveText('123 kcal');

    // AC5: today, "Repetir lo de ayer" sends 250 g and the API logs 250 ÷ 1.03 = 243 ml.
    await food.getByTestId('food-day').getByRole('radio').nth(0).click();
    await food.getByTestId('meal-breakfast-repeat').click();
    await expect
      .poll(async () =>
        (await storedItems(page))
          .filter((i) => i.localDate === day)
          .map((i) => [i.label, i.grams, i.unit, i.inputMethod, Math.round(i.nutrients.kcal)]),
      )
      .toEqual([['Leche semidesnatada', 243, 'ml', 'repeat', 119]]);
    await expect(food.getByTestId('meal-breakfast')).toContainText('243 ml');

    // AC3: beer by millilitres: 39 kcal per 100 g × 1.01 = 39.39 per 100 ml, × 330 ml.
    const beer = await openDrink(page, food, 'lunch', 'cerveza', 'e-cerveza');
    await beer.getByTestId('portion-serving-grams').click();
    await beer.getByTestId('portion-grams').fill('330');
    await expect(beer.getByTestId('portion-kcal')).toHaveText('130 kcal');
    food = await logAndClose(page, beer);
    await expect(food.getByTestId('meal-lunch')).toContainText('330 ml');
    // 119.4 + 130 kcal.
    await expect(food.getByTestId('summary-kcal')).toHaveText('249 kcal');
    await expect
      .poll(async () =>
        (await storedItems(page))
          .filter((i) => i.label === 'Cerveza')
          .map((i) => [i.grams, i.unit, i.servingId]),
      )
      .toEqual([[330, 'ml', null]]);
  });
});
