import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  challengesStored,
  confirmSummary,
  fillForm,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/** Must match `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts. */
const MOCK_DB_KEY = 'pt.mock-db.v28';

async function onboard(page: Page, email: string): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 30,
    height: { cm: '180' },
    weight: '80',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

async function openAdd(page: Page): Promise<Locator> {
  await page.getByTestId('add-button').click();
  return screen(page, 'add-sheet');
}

/** Whether what is drawn at the middle of the element is the element itself, not something over it. */
async function reachable(locator: Locator): Promise<boolean> {
  return locator.evaluate((node) => {
    interface Box {
      x: number;
      y: number;
      width: number;
      height: number;
    }
    const element = node as unknown as {
      getBoundingClientRect: () => Box;
      contains: (other: unknown) => boolean;
    };
    const box = element.getBoundingClientRect();
    const doc = (
      globalThis as unknown as {
        document: { elementFromPoint: (x: number, y: number) => unknown };
      }
    ).document;
    return element.contains(doc.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
}

test.describe('design system v2 and navigation (spec 037)', () => {
  test('the bar, the last row clear of it, Salud and Profile (AC6, AC9, AC10)', async ({
    page,
  }) => {
    await onboard(page, 'nav-bar@example.com');
    await expect(page.getByRole('tab')).toHaveCount(4);
    for (const [tab, name] of [
      ['food', 'Comida'],
      ['training', 'Entreno'],
      ['progress', 'Salud'],
      ['today', 'Hoy'],
    ] as const) {
      const shown = await openTab(page, tab);
      await expect(page.getByTestId(`tab-${tab}`)).toHaveAccessibleName(name);
      await expect(shown.getByTestId('open-profile-screen')).toHaveAccessibleName('Perfil');
    }

    // The last action of a long tab can be tapped above the bar.
    const training = await openTab(page, 'training');
    const last = training.getByRole('button').last();
    await last.scrollIntoViewIfNeeded();
    await page.mouse.move(195, 300);
    await page.mouse.wheel(0, 5000);
    await expect.poll(() => reachable(last)).toBe(true);

    const profile = await openTab(page, 'profile');
    await expect(page.getByTestId('add-button').filter({ visible: true })).toHaveCount(0);
    await profile.getByTestId('back-link').click();
    await screen(page, 'training-screen');
  });

  test('the kcal ring and the macro bars say it in words (AC5)', async ({ page }) => {
    const today = await onboard(page, 'nav-ring@example.com');
    const left = today.getByTestId('summary-remaining');
    await expect(left).toHaveAccessibleName(/^Te quedan [\d.]+ kcal$/);
    await expect(today.getByTestId('targets-protein').getByRole('progressbar')).toBeVisible();
  });

  test('+ opens each way to add and closes onto the tab (AC12, AC13, AC15)', async ({ page }) => {
    await onboard(page, 'nav-add@example.com');
    await openTab(page, 'progress');

    // Closed by the button, outside, with Escape and with "back": the tab under it stays.
    const add = page.getByTestId('add-button');
    let sheet = await openAdd(page);
    await expect(sheet.getByRole('heading', { name: '¿Qué añades?' })).toBeFocused();
    await sheet.getByTestId('add-close').click();
    await expect(page.getByTestId('add-sheet')).toHaveCount(0);
    await expect(add).toBeFocused();
    sheet = await openAdd(page);
    await sheet.getByTestId('add-backdrop').click({ position: { x: 20, y: 20 } });
    await expect(page.getByTestId('add-sheet')).toHaveCount(0);
    await openAdd(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('add-sheet')).toHaveCount(0);
    await openAdd(page);
    await page.goBack();
    await expect(page.getByTestId('add-sheet')).toHaveCount(0);
    await screen(page, 'progress-screen');

    // The photo is the first choice and opens on the photo step.
    sheet = await openAdd(page);
    await expect(sheet.getByRole('button').nth(1)).toHaveAccessibleName('Foto de la comida');
    await sheet.getByTestId('add-photo').click();
    await screen(page, 'food-camera');
    await page.goBack();
    await screen(page, 'progress-screen');

    for (const [key, target] of [
      ['food', 'food-add-screen'],
      ['activity', 'activity-sheet'],
      ['water', 'water-screen'],
      ['weight', 'weight-sheet'],
      ['voice', 'voice-sheet'],
    ] as const) {
      await (await openAdd(page)).getByTestId(`add-${key}`).click();
      await screen(page, target);
      await page.goBack();
      await screen(page, 'progress-screen');
    }

    // A session in progress is continued, never replaced.
    sheet = await openAdd(page);
    await expect(sheet.getByTestId('add-workout')).toHaveAccessibleName('Empezar entreno');
    await sheet.getByTestId('add-workout').click();
    await screen(page, 'session-screen');
    await page.goBack();
    sheet = await openAdd(page);
    await expect(sheet.getByTestId('add-workout')).toHaveAccessibleName('Continuar entreno');
  });

  test('a long press on + opens the voice command (AC14)', async ({ page }) => {
    await onboard(page, 'nav-voice@example.com');
    await page.getByTestId('add-button').click({ delay: 800 });
    await screen(page, 'voice-sheet');
    await expect(page.getByTestId('add-sheet')).toHaveCount(0);
  });

  test('nobody is invited to weigh in who should not be (Safety)', async ({ page }) => {
    await onboard(page, 'nav-safe@example.com');
    await challengesStored(page);
    await page.evaluate((key) => {
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as {
        [user: string]: { profile: { safetyFlags: string[] } };
      };
      for (const record of Object.values(db)) record.profile.safetyFlags.push('ed_soft_stop');
      localStorage.setItem(key, JSON.stringify(db));
    }, MOCK_DB_KEY);
    await page.goto('/');
    const today = await screen(page, 'today-screen');
    await expect(today.getByTestId('summary-remaining')).toHaveCount(0);
    const sheet = await openAdd(page);
    await expect(sheet.getByTestId('add-weight')).toHaveCount(0);
    await expect(sheet.getByTestId('add-water')).toBeVisible();
  });
});
