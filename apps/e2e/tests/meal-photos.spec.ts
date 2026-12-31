import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  challengesStored,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  hasSavedAccount,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
  takePhoto,
} from './app';

/** The photos kept with the meals (spec 043), on the web build with the mock backend. */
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

const kept = async (page: Page) => {
  const record = await mockRecord<{
    mealPhotos: { mealType: string; width: number; height: number }[];
    keepMealPhotos: boolean;
    aiUsage: { feature: string }[];
  }>(page);
  return {
    photos: record?.mealPhotos ?? [],
    enabled: record?.keepMealPhotos,
    ai: (record?.aiUsage ?? []).length,
  };
};
const keptCount = async (page: Page) => (await kept(page)).photos.length;

async function openAdd(page: Page): Promise<Locator> {
  await (await openTab(page, 'food')).getByTestId('meal-lunch-add').click();
  return screen(page, 'food-add-screen');
}

/** A plate photo read into a draft of the lunch. */
async function plateDraft(page: Page): Promise<Locator> {
  await (await openAdd(page)).getByTestId('food-plate-photo').click();
  const camera = await screen(page, 'food-camera');
  await takePhoto(page, camera.getByTestId('food-camera-gallery'), 'large');
  return screen(page, 'meal-draft');
}

async function saveDraft(page: Page, draft: Locator): Promise<Locator> {
  await draft.getByTestId('draft-save').click();
  await (await screen(page, 'food-add-screen')).getByTestId('food-add-done').click();
  return screen(page, 'food-screen');
}

/** A lunch written in a sentence, without a photo. */
async function eatLunch(page: Page, text = 'dos huevos'): Promise<Locator> {
  await (await openAdd(page)).getByTestId('food-describe').click();
  const input = await screen(page, 'meal-describe');
  await input.getByTestId('meal-describe-text').fill(text);
  await input.getByTestId('meal-describe-submit').click();
  return saveDraft(page, await screen(page, 'meal-draft'));
}

async function addPhoto(page: Page, lunch: Locator): Promise<void> {
  await lunch.getByTestId('meal-lunch-add-photo').click();
  await takePhoto(page, lunch.getByTestId('meal-photo-gallery'), 'photo');
}

/** The flag as the server would raise it, seen after a reload. */
async function flagSoftStop(page: Page): Promise<void> {
  await challengesStored(page);
  await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('pt.mock-db.v28')!) as Record<
      string,
      { profile: { safetyFlags: string[] } }
    >;
    for (const record of Object.values(db)) record.profile.safetyFlags.push('ed_soft_stop');
    localStorage.setItem('pt.mock-db.v28', JSON.stringify(db));
  });
  await page.reload();
}

async function openPrivacy(page: Page): Promise<Locator> {
  await expect.poll(() => hasSavedAccount(page)).toBe(true);
  await page.goto('/settings/privacy');
  return (await screen(page, 'settings-privacy-screen')).getByTestId('meal-photos-card');
}

test.describe('photos kept with the meals (spec 043)', () => {
  test('the photo of a draft stays only with the switch on, which the next draft remembers (AC1, AC2, AC5)', async ({
    page,
  }) => {
    await onboard(page, 'keep@example.com');
    let draft = await plateDraft(page);
    await expect(draft.getByTestId('keep-meal-photo')).not.toBeChecked();
    let food = await saveDraft(page, draft);
    await expect(food.getByTestId('meal-lunch').getByTestId('meal-item').first()).toBeVisible();
    await expect(food.getByTestId('meal-photo')).toHaveCount(0);
    expect(await keptCount(page)).toBe(0);

    draft = await plateDraft(page);
    await draft.getByTestId('keep-meal-photo').click();
    await expect(draft.getByTestId('keep-meal-photo')).toBeChecked();
    // Leaving the draft uploads nothing.
    await draft.getByRole('button', { name: 'Cancelar' }).click();
    await screen(page, 'food-add-screen');
    await page.goBack();

    draft = await plateDraft(page);
    await expect(draft.getByTestId('keep-meal-photo')).toBeChecked();
    expect(await keptCount(page)).toBe(0);
    food = await saveDraft(page, draft);
    await expect(food.getByTestId('meal-lunch').getByTestId('meal-photo')).toHaveCount(1);
    const { photos } = await kept(page);
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatchObject({ width: 1024, height: 1024 });
  });

  test('a photo is added to a meal without the AI, seen full screen and removed after one question (AC4, AC6, AC7)', async ({
    page,
  }) => {
    await onboard(page, 'add-photo@example.com');
    const food = await eatLunch(page);
    const lunch = food.getByTestId('meal-lunch');
    await expect(food.getByTestId('meal-dinner-add-photo')).toHaveCount(0);
    const { ai } = await kept(page);

    await lunch.getByTestId('meal-lunch-add-photo').click();
    await expect(lunch.getByTestId('meal-photo-first')).toContainText('solo la ves tú');
    await takePhoto(page, lunch.getByTestId('meal-photo-gallery'), 'photo');
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(1);
    expect(await kept(page)).toMatchObject({ ai, enabled: false });

    await lunch.getByTestId('meal-lunch-add-photo').click();
    await expect(lunch.getByTestId('meal-photo-gallery')).toBeVisible();
    await expect(lunch.getByTestId('meal-photo-first')).toHaveCount(0);
    await takePhoto(page, lunch.getByTestId('meal-photo-gallery'), 'photo');
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(2);
    await addPhoto(page, lunch);
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(3);
    await expect(lunch.getByTestId('meal-lunch-add-photo')).toHaveCount(0);

    await expect(lunch.getByTestId('meal-photo').first()).toHaveAccessibleName(
      /^Foto de la comida del \S+ \d+, 1 de 3$/,
    );
    await lunch.getByTestId('meal-photo').first().click();
    const viewer = page.getByTestId('meal-photo-viewer');
    await expect(viewer).toContainText('Comida');
    await viewer.getByTestId('meal-photo-close').click();
    await expect(viewer).toHaveCount(0);
    expect(await keptCount(page)).toBe(3);

    await lunch.getByTestId('meal-photo').first().click();
    await viewer.getByTestId('meal-photo-remove').click();
    await viewer.getByTestId('meal-photo-remove-confirm').click();
    await expect(viewer).toHaveCount(0);
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(2);
    expect(await keptCount(page)).toBe(2);
  });

  test('the photos hide with the last food and come back with "Deshacer" (AC8)', async ({
    page,
  }) => {
    await onboard(page, 'undo-photo@example.com');
    const food = await eatLunch(page);
    const lunch = food.getByTestId('meal-lunch');
    await addPhoto(page, lunch);
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(1);

    await lunch.getByTestId('meal-item').first().click();
    await (await screen(page, 'food-item-sheet')).getByTestId('delete-item').click();
    await expect(lunch.getByTestId('meal-item')).toHaveCount(0);
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(0);
    await food.getByRole('button', { name: 'Deshacer' }).click();
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(1);
  });

  test('without a connection nothing can be added or removed (AC10)', async ({ page }) => {
    await emulateOnlineState(page);
    await onboard(page, 'offline-photo@example.com');
    const lunch = (await eatLunch(page)).getByTestId('meal-lunch');
    await addPhoto(page, lunch);
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(1);
    await setOffline(page, true);
    await lunch.getByTestId('meal-lunch-add-photo').click();
    await expect(lunch.getByTestId('meal-photo-offline')).toBeVisible();
    await expect(lunch.getByTestId('meal-photo-gallery')).toBeDisabled();
    await lunch.getByTestId('meal-photo').click();
    await expect(page.getByTestId('meal-photo-remove')).toBeDisabled();
  });

  test('Privacidad has the switch, the count and one delete for all (AC11)', async ({ page }) => {
    await onboard(page, 'privacy-photo@example.com');
    const lunch = (await eatLunch(page)).getByTestId('meal-lunch');
    await addPhoto(page, lunch);
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(1);

    const card = await openPrivacy(page);
    await expect(card.getByTestId('meal-photos-count')).toHaveText('Tienes 1 foto guardada.');
    await card.getByTestId('keep-meal-photo').click();
    await expect.poll(async () => (await kept(page)).enabled).toBe(true);
    await card.getByTestId('keep-meal-photo').click();
    await expect.poll(async () => (await kept(page)).enabled).toBe(false);
    await expect(card).toContainText('Las que ya tenías siguen aquí');
    expect(await keptCount(page)).toBe(1);

    await card.getByTestId('meal-photos-remove-all').click();
    await card.getByTestId('meal-photos-remove-all-confirm').click();
    await expect(card.getByTestId('meal-photos-count')).toHaveText('No tienes fotos guardadas.');
    expect(await keptCount(page)).toBe(0);
  });

  test('with ed_soft_stop there are no photos in the app, only their count to delete them (AC12)', async ({
    page,
  }) => {
    await onboard(page, 'soft-photo@example.com');
    const lunch = (await eatLunch(page)).getByTestId('meal-lunch');
    await addPhoto(page, lunch);
    await expect(lunch.getByTestId('meal-photo')).toHaveCount(1);
    await expect.poll(() => keptCount(page)).toBe(1);

    await flagSoftStop(page);
    const food = await openTab(page, 'food');
    await expect(food.getByTestId('meal-lunch').getByTestId('meal-item').first()).toBeVisible();
    await expect(food.getByTestId('meal-photo')).toHaveCount(0);
    await expect(food.getByTestId('meal-lunch-add-photo')).toHaveCount(0);
    const draft = await plateDraft(page);
    await expect(draft.getByTestId('draft-save')).toBeVisible();
    await expect(draft.getByTestId('keep-meal-photo')).toHaveCount(0);

    const card = await openPrivacy(page);
    await expect(card.getByTestId('meal-photos-count')).toHaveText('Tienes 1 foto guardada.');
    await expect(card.getByTestId('keep-meal-photo')).toHaveCount(0);
    await expect(card.getByTestId('meal-photos-remove-all')).toBeVisible();
  });
});
