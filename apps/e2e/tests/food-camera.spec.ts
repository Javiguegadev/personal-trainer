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
  takePhoto,
} from './app';

/**
 * The food camera without a live camera, the result card, "Corregir" and the week of Comida (spec 038),
 * on the web build with the mock backend. The live camera needs a phone.
 */
async function onboard(page: Page, email: string): Promise<void> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 34,
    height: { cm: '165' },
    weight: '62',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  await confirmSummary(page);
}

const logged = async (page: Page) => {
  const record = await mockRecord<{
    mealItems: { label: string; deleted: boolean; servings: number | null; grams: number | null }[];
    aiUsage: { feature: string }[];
  }>(page);
  return {
    items: (record?.mealItems ?? []).filter((i) => !i.deleted),
    features: (record?.aiUsage ?? []).map((u) => u.feature),
  };
};

async function openAdd(page: Page): Promise<Locator> {
  await (await openTab(page, 'food')).getByTestId('meal-lunch-add').click();
  return screen(page, 'food-add-screen');
}

async function describe(page: Page, text: string): Promise<Locator> {
  await (await openAdd(page)).getByTestId('food-describe').click();
  const input = await screen(page, 'meal-describe');
  await input.getByTestId('meal-describe-text').fill(text);
  await input.getByTestId('meal-describe-submit').click();
  return screen(page, 'meal-draft');
}

async function correct(page: Page, text: string): Promise<void> {
  await (await screen(page, 'meal-draft')).getByTestId('draft-correct').click();
  const view = await screen(page, 'draft-correction');
  await view.getByTestId('draft-correction-text').fill(text);
  await view.getByTestId('draft-correction-submit').click();
}

const kcal = async (draft: Locator) =>
  Number((await draft.getByTestId('draft-total').innerText()).replace(/\D/g, ''));

test.describe('food camera, result and correction (spec 038)', () => {
  test('one camera for the plate, a code and a label, with the search and the sentence at hand (AC1, AC3–AC5, AC9)', async ({
    page,
  }) => {
    await onboard(page, 'camera@example.com');
    const add = await openAdd(page);
    await add.getByTestId('food-plate-photo').click();
    let camera = await screen(page, 'food-camera');
    await expect(camera.getByTestId('food-camera-mode-meal')).toBeChecked();
    await expect(camera.getByTestId('food-camera-take')).toBeVisible();

    await camera.getByTestId('food-camera-mode-code').click();
    await expect(camera.getByTestId('barcode-input')).toBeVisible();
    await expect(camera.getByTestId('food-camera-take')).toHaveCount(0);
    await expect(camera.getByTestId('food-camera-gallery')).toHaveCount(0);

    // AC2: a label opens "Crear alimento" with the photo being read.
    await camera.getByTestId('food-camera-mode-label').click();
    await takePhoto(page, camera.getByTestId('food-camera-gallery'), 'photo');
    await screen(page, 'custom-food-form');
    await page.goBack();

    // "Escanear" opens it on the code; the search and the sentence are one tap away.
    await (await openAdd(page)).getByTestId('food-scan').click();
    camera = await screen(page, 'food-camera');
    await expect(camera.getByTestId('food-camera-mode-code')).toBeChecked();
    await camera.getByTestId('food-camera-describe').click();
    await screen(page, 'meal-describe');
    await page.goto('/food/add?scan=1');
    camera = await screen(page, 'food-camera');
    await expect(camera.getByTestId('food-camera-mode-code')).toBeChecked();
    await camera.getByTestId('food-camera-search').click();
    await screen(page, 'food-add-screen');
  });

  test('"Raciones" multiplies the meal and comes back to the same amounts (AC10, AC11)', async ({
    page,
  }) => {
    await onboard(page, 'rations@example.com');
    const draft = await describe(page, 'dos huevos y 900 g de arroz blanco cocido');
    const once = await kcal(draft);
    for (const macro of ['protein', 'carbs', 'fat']) {
      await expect(draft.getByTestId(`draft-${macro}`)).toContainText(/\d+ g/);
    }
    const more = draft.getByTestId('draft-rations-increase');
    await more.click();
    await more.click();
    await expect(draft.getByTestId('draft-rations-value')).toHaveText('2');
    await expect(draft.getByTestId('draft-item').nth(0)).toContainText('4 × 1 huevo mediano');
    await expect(draft.getByTestId('draft-item').nth(1)).toContainText('1800 g');
    expect(Math.abs((await kcal(draft)) - 2 * once)).toBeLessThanOrEqual(1);
    // 2250 g of rice would pass the limit of a food.
    await expect(more).toBeDisabled();
    await expect(draft.getByTestId('draft-rations-hint')).toContainText('No se puede subir más');
    for (let i = 0; i < 3; i++) await draft.getByTestId('draft-rations-decrease').click();
    await expect(draft.getByTestId('draft-item').nth(0)).toContainText('1 huevo mediano (55 g)');
    await expect(draft.getByTestId('draft-item').nth(1)).toContainText('450 g');
    await draft.getByTestId('draft-save').click();
    await screen(page, 'food-add-screen');
    await expect
      .poll(async () => (await logged(page)).items.map((i) => i.grams))
      .toEqual([55, 450]);
  });

  test('a sentence corrects the draft, and "Deshacer" brings it back (AC13–AC16)', async ({
    page,
  }) => {
    await onboard(page, 'correct@example.com');
    await describe(page, 'un huevo, 60 g de pan blanco y salmorejo de mi abuela');
    let draft = await screen(page, 'meal-draft');
    await expect(draft.getByTestId('draft-item')).toHaveCount(2);

    await correct(page, 'eran dos huevos, sin pan y una manzana');
    draft = await screen(page, 'meal-draft');
    const items = draft.getByTestId('draft-item');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('2 × 1 huevo mediano');
    await expect(items.nth(0)).toContainText('Cambiado');
    await expect(items.nth(1)).toContainText('Manzana');
    await expect(items.nth(1)).toContainText('Nuevo');
    // What it did not name stays, and nothing is logged.
    await expect(draft.getByTestId('draft-unresolved')).toHaveCount(1);
    expect((await logged(page)).items).toHaveLength(0);

    await draft.getByTestId('draft-correction-undo').click();
    await expect(items.nth(0)).toContainText('1 huevo mediano (55 g)');
    await expect(items.nth(1)).toContainText('Pan');
    await expect(draft.getByTestId('draft-corrected')).toHaveCount(0);

    // A new food the catalog lacks takes the place of the one it corrects, not a second line.
    await correct(page, 'zorongollo en vez de pan');
    draft = await screen(page, 'meal-draft');
    const missing = draft.getByTestId('draft-unresolved').filter({ hasText: 'zorongollo' });
    await expect(missing).toContainText('para cambiar «Pan');
    await missing.getByTestId('draft-unresolved-quick').click();
    const quick = await screen(page, 'quick-add-form');
    await quick.getByTestId('quick-add-kcal').fill('90');
    await quick.getByTestId('quick-add-submit').click();
    draft = await screen(page, 'meal-draft');
    await expect(draft.getByTestId('draft-item')).toHaveCount(1);
    await expect(draft.getByTestId('draft-items')).toContainText('zorongollo');
    await expect(draft.getByTestId('draft-items')).not.toContainText('Pan');
    await expect(draft.getByTestId('draft-save')).toHaveText('Añadir 2 alimentos');

    // AC15: no change asked, and an error, keep the sentence and the draft.
    await correct(page, 'gracias');
    const view = await screen(page, 'draft-correction');
    await expect(view.getByTestId('draft-correction-error')).toContainText('No hemos entendido');
    await view.getByTestId('draft-correction-text').fill('sin pan [503]');
    await view.getByTestId('draft-correction-submit').click();
    await expect(view.getByTestId('draft-correction-error')).toContainText('Tu frase sigue aquí');
    await expect(view.getByTestId('draft-correction-submit')).toHaveText('Reintentar');
    await view.getByTestId('draft-correction-cancel').click();
    draft = await screen(page, 'meal-draft');
    await expect(draft.getByTestId('draft-save')).toHaveText('Añadir 2 alimentos');
    expect((await logged(page)).features).toContain('meal_correction');
  });

  test('Comida shows the last seven days, and a bar selects its day (AC19, AC20)', async ({
    page,
  }) => {
    await onboard(page, 'week@example.com');
    await challengesStored(page);
    let food = await openTab(page, 'food');
    await expect(food.getByTestId('food-week')).toHaveCount(0);
    const draft = await describe(page, 'dos huevos');
    await draft.getByTestId('draft-save').click();
    await (await screen(page, 'food-add-screen')).getByTestId('food-add-done').click();

    food = await screen(page, 'food-screen');
    const week = food.getByTestId('food-week');
    await expect(week.getByRole('radio')).toHaveCount(7);
    await expect(week.getByRole('radio').last()).toBeChecked();
    await expect(week.getByRole('radio').last()).toHaveAccessibleName(/\d+ kcal\. Proteína \d+/);
    await expect(week.getByRole('radio').first()).toHaveAccessibleName(/nada registrado/);
    // The average counts only the day with food.
    const eaten = (await food.getByTestId('summary-kcal').innerText()).replace(/\D/g, '');
    await expect(week.getByTestId('food-week-average')).toHaveText(`Media: ${eaten} kcal al día`);
    await week.getByRole('radio').first().click();
    await expect(week.getByRole('radio').first()).toBeChecked();
    await expect(food.getByTestId('summary-kcal')).toHaveText('0 kcal');
  });
});
