import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  savedWrites,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
} from './app';

/**
 * Recipes (spec 020 AC7–AC18), on the web build with the mock backend: a recipe is an own food made of
 * ingredients picked in the add screen, its values computed by `@pt/core` as the API computes them.
 */

interface StoredItem {
  id: string;
  foodId: string | null;
  label: string;
  grams: number | null;
  unit: 'g' | 'ml';
  inputMethod: string;
  nutrients: { kcal: number };
  deleted: boolean;
}

interface StoredFood {
  id: string;
  name: string;
  origin: string;
  unit: 'g' | 'ml';
  per100g: { kcal: number };
}

interface StoredRecord {
  mealItems: StoredItem[];
  customFoods: StoredFood[];
  recipeIngredients: Record<string, { label: string; quantity: number; unit: string }[]>;
}

async function stored(page: Page) {
  const record = await mockRecord<StoredRecord>(page);
  return {
    items: (record?.mealItems ?? []).filter((item) => !item.deleted),
    foods: record?.customFoods ?? [],
    ingredients: record?.recipeIngredients ?? {},
  };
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

/** The add screen, opened from the breakfast of the Food tab. */
async function openAdd(page: Page): Promise<Locator> {
  const food = await openTab(page, 'food');
  await food.getByTestId('meal-breakfast-add').click();
  return screen(page, 'food-add-screen');
}

/** An own food of 380 kcal per 100 g with a serving of 30 g (consistent macros: 75/6/6). */
async function createProteinPowder(page: Page): Promise<void> {
  await (await screen(page, 'food-add-screen')).getByTestId('custom-food-open').click();
  const form = await screen(page, 'custom-food-form');
  await form.getByTestId('custom-food-name').fill('Proteína en polvo');
  await form.getByTestId('custom-food-kcal').fill('380');
  await form.getByTestId('custom-food-protein').fill('75');
  await form.getByTestId('custom-food-carbs').fill('6');
  await form.getByTestId('custom-food-fat').fill('6');
  await form.getByTestId('custom-food-serving-size').fill('30');
  await form.getByTestId('custom-food-submit').click();
  // Saved; not logged this time.
  await (await screen(page, 'portion-sheet')).getByTestId('portion-cancel').click();
  await screen(page, 'food-add-screen');
}

/**
 * "Añadir ingrediente" → the picker (AC9) → a food → its portion sheet. `pick` finds the food's row in
 * the picker, by search or in a list.
 */
async function pickIngredient(
  page: Page,
  pick: (picker: Locator) => Promise<void>,
  portion?: (sheet: Locator) => Promise<void>,
): Promise<Locator> {
  await (await screen(page, 'recipe-form')).getByTestId('recipe-add-ingredient').click();
  const picker = await screen(page, 'food-pick-screen');
  await pick(picker);
  const sheet = await screen(page, 'portion-sheet');
  await expect(sheet.getByTestId('portion-submit')).toHaveText('Añadir a la receta');
  if (portion) await portion(sheet);
  await sheet.getByTestId('portion-submit').click();
  return screen(page, 'recipe-form');
}

const search = (query: string, key: string) => async (picker: Locator) => {
  await picker.getByTestId('food-search').fill(query);
  await picker.getByTestId('food-results').getByTestId(`food-${key}-open`).click();
};

test.describe('recipes (spec 020)', () => {
  test('a shake logged in one tap; an edited ingredient makes it stale; delete with undo (AC7–AC10, AC13, AC15–AC17)', async ({
    page,
  }) => {
    await onboard(page, 'recipe@example.com');
    await openAdd(page);
    await createProteinPowder(page);

    // AC7, AC8: "Crear receta" opens the empty recipe with its hint.
    let add = await screen(page, 'food-add-screen');
    await add.getByTestId('recipe-open').click();
    let form = await screen(page, 'recipe-form');
    await expect(form.getByTestId('recipe-ingredients-hint')).toContainText(
      'el aceite que se come',
    );
    await expect(form.getByTestId('recipe-preview')).toHaveCount(0);
    await form.getByTestId('recipe-name').fill('Batido de proteínas');
    await form.getByTestId('recipe-drink').click();

    // AC9: the picker has no meal chips, quick add, shortcuts or "Crear receta".
    await form.getByTestId('recipe-add-ingredient').click();
    const picker = await screen(page, 'food-pick-screen');
    await expect(picker.getByTestId('food-add-pick-title')).toHaveText('Añadir ingrediente');
    for (const hidden of [
      'food-add-meal',
      'quick-add-open',
      'recipe-open',
      'food-plate-photo',
      'food-describe',
    ]) {
      await expect(picker.getByTestId(hidden)).toHaveCount(0);
    }
    await expect(picker.getByTestId('food-scan')).toBeVisible();
    await expect(picker.getByTestId('custom-food-open')).toBeVisible();
    await picker.getByTestId('food-add-cancel').click();

    // Milk by its glass in ml, a banana by serving and the own powder from "Mis alimentos".
    form = await pickIngredient(page, search('leche', 'c-leche-semidesnatada'));
    await expect(form.getByTestId('recipe-ingredient-0')).toContainText(
      '1 vaso (250 ml) · 123 kcal',
    );
    await pickIngredient(page, search('platano', 'b-platano'));
    form = await pickIngredient(page, (picker) =>
      picker.getByTestId('food-mine').getByText('Proteína en polvo').click(),
    );
    await expect(
      form.getByTestId('recipe-ingredients').getByTestId(/^recipe-ingredient-\d+$/),
    ).toHaveCount(3);

    // AC10: one serving of 250 ml + 110 g + 30 g (1 g = 1 ml without a density): 122.8 + 96.4 + 114.
    await expect(form.getByTestId('recipe-preview-kcal')).toHaveText('333 kcal');
    await expect(form.getByTestId('recipe-preview-size')).toContainText('390');
    await expect(form.getByTestId('recipe-preview-size')).toContainText('ml');

    // AC9: an ingredient's portion can be changed, and removed.
    await form.getByTestId('recipe-ingredient-1-open').click();
    let sheet = await screen(page, 'portion-sheet');
    await sheet.getByTestId('portion-quantity-increase').click();
    await sheet.getByTestId('portion-submit').click();
    form = await screen(page, 'recipe-form');
    await expect(form.getByTestId('recipe-ingredient-1')).toContainText('1,5');
    await form.getByTestId('recipe-ingredient-1-remove').click();
    await expect(
      form.getByTestId('recipe-ingredients').getByTestId(/^recipe-ingredient-\d+$/),
    ).toHaveCount(2);
    form = await pickIngredient(page, search('platano', 'b-platano'));
    await expect(form.getByTestId('recipe-preview-kcal')).toHaveText('333 kcal');

    // AC13: saving opens the portion sheet of the recipe on "1 ración": one tap logs it.
    await form.getByTestId('recipe-submit').click();
    sheet = await screen(page, 'portion-sheet');
    await expect(sheet.getByTestId('portion-recipe')).toHaveText('Receta · 3 ingredientes');
    await expect(sheet.getByTestId('portion-kcal')).toHaveText('333 kcal');
    await sheet.getByTestId('portion-submit').click();
    add = await screen(page, 'food-add-screen');
    await expect(add.getByTestId('food-added')).toContainText('Batido de proteínas · 1 ración');
    // AC7: the recipe is among the own foods, tagged.
    await expect(add.getByTestId('food-mine')).toContainText('Batido de proteínas');
    await expect(add.getByTestId('food-mine')).toContainText('Receta');

    await expect
      .poll(async () => {
        const { items, foods, ingredients } = await stored(page);
        const recipe = foods.find((f) => f.origin === 'recipe');
        return {
          recipe: recipe ? [recipe.name, recipe.unit] : null,
          ingredients: recipe ? (ingredients[recipe.id] ?? []).map((i) => i.label) : [],
          items: items.map((i) => [i.label, i.inputMethod, i.foodId === recipe?.id, i.unit]),
        };
      })
      .toEqual({
        recipe: ['Batido de proteínas', 'ml'],
        ingredients: ['Leche semidesnatada', 'Proteína en polvo', 'Plátano'],
        items: [['Batido de proteínas', 'custom', true, 'ml']],
      });

    // AC17: the powder is edited; the shake says an ingredient changed and previews the new values.
    await add.getByTestId('food-mine').getByText('Proteína en polvo').click();
    await (await screen(page, 'portion-sheet')).getByTestId('custom-food-edit').click();
    const powder = await screen(page, 'custom-food-form');
    await powder.getByTestId('custom-food-kcal').fill('400');
    await powder.getByTestId('custom-food-protein').fill('80');
    await powder.getByTestId('custom-food-submit').click();
    add = await screen(page, 'food-add-screen');
    await expect
      .poll(
        async () =>
          (await stored(page)).foods.find((f) => f.name === 'Proteína en polvo')?.per100g.kcal,
      )
      .toBe(400);

    // AC15, AC16: "Editar" on the recipe's sheet opens the recipe screen with its ingredients.
    await add.getByTestId('food-mine').getByText('Batido de proteínas').click();
    await (await screen(page, 'portion-sheet')).getByTestId('custom-food-edit').click();
    form = await screen(page, 'recipe-form');
    await expect(form.getByTestId('recipe-stale')).toBeVisible();
    await expect(form.getByTestId('recipe-name')).toHaveValue('Batido de proteínas');
    // 30 g × 4 kcal instead of 3.8.
    await expect(form.getByTestId('recipe-preview-kcal')).toHaveText('339 kcal');
    await form.getByTestId('recipe-submit').click();
    add = await screen(page, 'food-add-screen');
    await expect(add.getByTestId('food-added')).toContainText('Guardado: Batido de proteínas');
    await expect
      .poll(async () => {
        const { foods } = await stored(page);
        return Math.round(foods.find((f) => f.origin === 'recipe')?.per100g.kcal ?? 0);
      })
      // 339.2 kcal per 390 ml.
      .toBe(87);

    // AC16: delete with undo; then delete for good, and the logged item keeps its snapshot.
    await add.getByTestId('food-mine').getByText('Batido de proteínas').click();
    await (await screen(page, 'portion-sheet')).getByTestId('custom-food-delete').click();
    add = await screen(page, 'food-add-screen');
    await expect(add.getByTestId('undo-toast')).toContainText('Borrado: Batido de proteínas');
    await add.getByTestId('undo').click();
    await expect(add.getByTestId('food-mine')).toContainText('Batido de proteínas');

    await add.getByTestId('food-mine').getByText('Batido de proteínas').click();
    await (await screen(page, 'portion-sheet')).getByTestId('custom-food-delete').click();
    add = await screen(page, 'food-add-screen');
    await expect(add.getByTestId('undo-toast')).toHaveCount(0, { timeout: 10_000 });
    await expect
      .poll(async () => {
        const { items, foods, ingredients } = await stored(page);
        return {
          foods: foods.map((f) => f.name),
          recipes: Object.keys(ingredients).length,
          items: items.map((i) => [i.label, i.foodId, Math.round(i.nutrients.kcal)]),
        };
      })
      .toEqual({
        foods: ['Proteína en polvo'],
        recipes: 0,
        items: [['Batido de proteínas', null, 333]],
      });
    await add.getByTestId('food-add-done').click();
    const food = await screen(page, 'food-screen');
    await expect(food.getByTestId('meal-breakfast')).toContainText('Batido de proteínas');
  });

  test('a stew of 4 servings with a final weight asks to confirm it (AC11, AC12)', async ({
    page,
  }) => {
    await onboard(page, 'stew@example.com');
    const add = await openAdd(page);
    await add.getByTestId('recipe-open').click();
    let form = await screen(page, 'recipe-form');
    await form.getByTestId('recipe-name').fill('Cocido');
    await expect(form.getByTestId('recipe-total')).toBeVisible();

    // 400 g of chickpeas, a medium onion (120 g) and a tablespoon of oil (10 g): 530 g.
    await pickIngredient(page, search('garbanzos', 'b-garbanzos-cocidos'), async (sheet) => {
      await sheet.getByTestId('portion-serving-grams').click();
      await sheet.getByTestId('portion-grams').fill('400');
    });
    await pickIngredient(page, search('cebolla', 'b-cebolla'));
    form = await pickIngredient(page, search('aceite', 'f-aceite-oliva-virgen-extra'));
    for (let i = 1; i < 4; i++) await form.getByTestId('recipe-servings-increase').click();
    await expect(form.getByTestId('recipe-servings-value')).toHaveText('4');
    await expect(form.getByTestId('recipe-preview-size')).toContainText('132,5');

    // AC11: a final weight that makes the recipe too concentrated is refused.
    await form.getByTestId('recipe-total').fill('100');
    await form.getByTestId('recipe-submit').click();
    await expect(form.getByTestId('recipe-total')).toBeVisible();
    await expect(form).toContainText('El peso final es demasiado bajo');

    // AC12: more than 3 times the ingredients asks first; "Corregir" keeps the form.
    await form.getByTestId('recipe-total').fill('1700');
    await form.getByTestId('recipe-submit').click();
    const confirm = form.getByTestId('recipe-confirm-total');
    await expect(confirm).toContainText('¿Pesa 1700 g después de cocinarla?');
    await expect(confirm).toContainText('Los ingredientes suman 530 g');
    await form.getByTestId('recipe-confirm-yes').click();

    // 4 servings of 425 g, and the whole recipe (1700 g) to log at once.
    const sheet = await screen(page, 'portion-sheet');
    await expect(sheet.getByTestId('portion-serving')).toContainText('1 ración (425 g)');
    await expect(sheet.getByTestId('portion-serving')).toContainText('Receta entera (1700 g)');
    await sheet.getByTestId('portion-submit').click();
    await expect((await screen(page, 'food-add-screen')).getByTestId('food-added')).toContainText(
      'Cocido · 1 ración (425 g)',
    );
    await expect
      .poll(async () => (await stored(page)).items.map((i) => [i.label, i.grams]))
      .toEqual([['Cocido', 425]]);
  });

  test('a recipe made offline survives a reload and syncs before its item (AC18)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await onboard(page, 'recipe-offline@example.com');
    // Milk and a banana are logged online, so they are in the recents of the offline cache.
    let add = await openAdd(page);
    for (const [query, key] of [
      ['leche', 'c-leche-semidesnatada'],
      ['platano', 'b-platano'],
    ] as const) {
      await add.getByTestId('food-search').fill(query);
      await add.getByTestId('food-results').getByTestId(`food-${key}-open`).click();
      await (await screen(page, 'portion-sheet')).getByTestId('portion-submit').click();
      add = await screen(page, 'food-add-screen');
      await expect(add.getByTestId('food-added')).toBeVisible();
    }
    await expect(add.getByTestId('food-recents')).toContainText('Plátano');
    await expect.poll(async () => (await stored(page)).items.length).toBe(2);

    await setOffline(page, true);
    await add.getByTestId('recipe-open').click();
    let form = await screen(page, 'recipe-form');
    await form.getByTestId('recipe-name').fill('Batido de plátano');
    await form.getByTestId('recipe-drink').click();
    await pickIngredient(page, (picker) =>
      picker.getByTestId('food-recents').getByTestId('food-c-leche-semidesnatada-open').click(),
    );
    form = await pickIngredient(page, (picker) =>
      picker.getByTestId('food-recents').getByTestId('food-b-platano-open').click(),
    );
    await form.getByTestId('recipe-submit').click();
    await (await screen(page, 'portion-sheet')).getByTestId('portion-submit').click();
    add = await screen(page, 'food-add-screen');
    await expect(add.getByTestId('food-added')).toContainText('Batido de plátano');
    expect((await stored(page)).foods).toEqual([]);

    // The app is closed and opened again, still offline: the recipe and its item are still there.
    await add.getByTestId('food-add-done').click();
    await screen(page, 'food-screen');
    // Both writes, the recipe and its item: the cache is saved at most once a second.
    await expect.poll(() => savedWrites(page)).toBe(2);
    await page.reload();
    let food = await openTab(page, 'food');
    await expect(food.getByTestId('meal-breakfast')).toContainText('Batido de plátano');
    await expect(food.getByTestId('meal-breakfast').getByTestId('sync-badge')).toBeVisible();
    expect((await stored(page)).foods).toEqual([]);

    await setOffline(page, false);
    await expect
      .poll(async () => {
        const { items, foods, ingredients } = await stored(page);
        const recipe = foods[0];
        return {
          foods: foods.map((f) => [f.name, f.origin]),
          ingredients: recipe ? (ingredients[recipe.id] ?? []).length : 0,
          // The item reached the server after its recipe: it still points to it.
          items: items
            .filter((i) => i.label === 'Batido de plátano')
            .map((i) => [i.inputMethod, i.foodId === recipe?.id]),
        };
      })
      .toEqual({
        foods: [['Batido de plátano', 'recipe']],
        ingredients: 2,
        items: [['custom', true]],
      });
    await page.reload();
    food = await openTab(page, 'food');
    await expect(food.getByTestId('meal-breakfast')).toContainText('Batido de plátano');
    await expect(food.getByTestId('sync-badge')).toHaveCount(0);
  });
});
