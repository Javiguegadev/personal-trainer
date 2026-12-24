import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
} from './app';

/**
 * Weekly challenges, points and achievements (spec 036), on the web build with the mock backend. The
 * account is created on Wednesday 25 November 2026: a new one, so it is offered the three starters.
 */
const WEDNESDAY = new Date('2026-11-25T12:00:00+01:00');
const NEXT_MONDAY = new Date('2026-11-30T12:00:00+01:00');
const WEEK = '2026-11-23';

/** Must match `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts. */
const MOCK_DB_KEY = 'pt.mock-db.v26';

interface StoredRecord {
  challengeWeeks: { weekStart: string; chosenKind: string | null; completedOn: string | null }[];
}
const weeks = async (page: Page) => (await mockRecord<StoredRecord>(page))!.challengeWeeks;

/** Check-ins and workouts on past days, and flags on the profile, written into the mock server. */
async function seed(
  page: Page,
  rows: { checkins?: string[]; workouts?: string[]; flags?: string[] },
) {
  await page.evaluate(
    ({ key, checkins, workouts, flags }) => {
      interface UserRecord {
        profile: { safetyFlags: string[] };
        checkins: object[];
        workouts: object[];
      }
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as { [user: string]: UserRecord };
      for (const record of Object.values(db)) {
        for (const localDate of checkins) {
          record.checkins.push({
            localDate,
            sleepMinutes: 450,
            stress: 'normal',
            workShift: null,
            shiftStartMinute: null,
            shiftEndMinute: null,
            source: 'manual',
            recordedAt: `${localDate}T08:00:00.000Z`,
            deletedAt: null,
          });
        }
        for (const localDate of workouts) {
          record.workouts.push({
            id: crypto.randomUUID(),
            localDate,
            kind: 'sport',
            activity: 'padel',
            name: 'Pádel',
            startedAt: null,
            minutes: 60,
            sessionRpe: null,
            inputMethod: 'manual',
            programSessionId: null,
            plannedWorkoutId: null,
            importPlatform: null,
            originName: null,
            exercises: [],
            recordedAt: `${localDate}T08:00:00.000Z`,
            deletedAt: null,
          });
        }
        record.profile.safetyFlags.push(...flags);
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    {
      key: MOCK_DB_KEY,
      checkins: rows.checkins ?? [],
      workouts: rows.workouts ?? [],
      flags: rows.flags ?? [],
    },
  );
  await page.goto('/');
  return screen(page, 'today-screen');
}

async function openToday(page: Page, email: string): Promise<Locator> {
  // The clock runs: the toasts and the saved cache need its timers
  await page.clock.setSystemTime(WEDNESDAY);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 35,
    height: { cm: '168' },
    weight: '65',
    job: 'standing',
    training: undefined,
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

async function choose(page: Page, kind: string): Promise<Locator> {
  const progress = await openTab(page, 'progress');
  await progress.getByTestId(`challenge-choose-${kind}`).click();
  await expect(progress.getByTestId('challenge-progress')).toBeVisible();
  return progress;
}

async function saveCheckin(today: Locator) {
  const card = today.getByTestId('checkin-card');
  await card.getByTestId('checkin-sleep-7_8').click();
  await card.getByTestId('checkin-save').click();
}

test.describe('weekly challenges and achievements (spec 036)', () => {
  test('one is chosen, changed, dropped and completed, and told once (AC3, AC5, AC7, AC10)', async ({
    page,
  }) => {
    let today = await openToday(page, 'challenge-done@example.com');
    await expect(today.getByTestId('challenge-line')).toHaveCount(0);
    let progress = await openTab(page, 'progress');
    const card = progress.getByTestId('challenge');
    await expect(card.locator('[data-testid^="challenge-offer-"]')).toHaveCount(3);
    await expect(card.getByTestId('challenge-offer-log_days')).toContainText(
      'Anota lo que comes 3 días.',
    );

    await card.getByTestId('challenge-choose-log_days').click();
    await expect(card.getByTestId('challenge-progress')).toHaveText(
      '0 de 3 días con comida anotada',
    );
    await expect(card.locator('[data-testid^="challenge-offer-"]')).toHaveCount(0);
    await card.getByTestId('challenge-change').click();
    await expect(card.locator('[data-testid^="challenge-offer-"]')).toHaveCount(2);
    await card.getByTestId('challenge-choose-plan_meals').click();
    await expect(card.getByTestId('challenge-progress')).toContainText('0 de 2 días');
    await card.getByTestId('challenge-drop').click();
    await expect(card.locator('[data-testid^="challenge-offer-"]')).toHaveCount(3);
    await card.getByTestId('challenge-choose-checkin_days').click();
    await expect(card.getByTestId('challenge-progress')).toBeVisible();

    today = await seed(page, { checkins: ['2026-11-23', '2026-11-24'] });
    const line = today.getByTestId('challenge-line');
    await expect(line).toContainText('Tu reto: 2 de 3 días contando qué tal estás');
    await saveCheckin(today);
    await expect(line).toContainText('Reto conseguido: 3 días contando qué tal estás.');
    const toast = today.getByTestId('challenge-toast');
    await expect(toast).toContainText('Reto conseguido: 3 días contando qué tal estás. +20 puntos');
    await expect(toast).toContainText('Logro: Primer reto conseguido. +10 puntos');
    await toast.getByTestId('challenge-toast-open').click();
    const achievements = await screen(page, 'achievements-screen');
    await expect(achievements.getByTestId('achievements-points')).toHaveText('30 puntos');
    await expect(achievements.getByTestId('achievement-challenges_1')).toContainText(
      'Conseguido el 25 nov 2026 · 10 puntos',
    );

    await page.goto('/');
    today = await screen(page, 'today-screen');
    await expect(today.getByTestId('challenge-line')).toContainText('Reto conseguido');
    progress = await openTab(page, 'progress');
    await expect(progress.getByTestId('challenge-next')).toHaveText(
      'El lunes tendrás retos nuevos.',
    );
    await expect(progress.getByTestId('challenge-drop')).toHaveCount(0);
    await expect(page.getByTestId('challenge-toast')).toHaveCount(0);
  });

  test('the toast waits for the end of a live session', async ({ page }) => {
    await openToday(page, 'challenge-live@example.com');
    await choose(page, 'checkin_days');
    await seed(page, { checkins: ['2026-11-23', '2026-11-24'] });
    const training = await openTab(page, 'training');
    await training.getByTestId('training-start').click();
    await screen(page, 'session-screen');
    await page.goto('/');
    const today = await screen(page, 'today-screen');
    await saveCheckin(today);
    await expect(today.getByTestId('challenge-line')).toContainText('Reto conseguido');
    await expect(page.getByTestId('challenge-toast')).toHaveCount(0);

    await (await openTab(page, 'training')).getByTestId('session-continue').click();
    const session = await screen(page, 'session-screen');
    await session.getByTestId('session-finish').click();
    await page.getByTestId('discard').click();
    await page.getByTestId('discard-yes').click();
    await expect(training.getByTestId('challenge-toast')).toBeVisible();
  });

  test('a week that ends without it says nothing (AC8)', async ({ page }) => {
    await openToday(page, 'challenge-ended@example.com');
    await choose(page, 'log_days');
    await page.clock.setSystemTime(NEXT_MONDAY);
    await page.goto('/');
    const today = await screen(page, 'today-screen');
    const progress = await openTab(page, 'progress');
    await expect(progress.locator('[data-testid^="challenge-offer-"]').first()).toBeVisible();
    await expect(progress.getByTestId('challenge-progress')).toHaveCount(0);
    await expect(page.getByTestId('challenge-toast')).toHaveCount(0);
    await expect(today.getByTestId('challenge-line')).toHaveCount(0);
    expect(await weeks(page)).toMatchObject([
      { weekStart: WEEK, chosenKind: 'log_days', completedOn: null },
      { weekStart: '2026-11-30', chosenKind: null },
    ]);
  });

  test('what was already done is recognised in one line, without a toast (AC10, AC11)', async ({
    page,
  }) => {
    await openToday(page, 'challenge-before@example.com');
    await seed(page, {
      workouts: Array.from({ length: 10 }, (_, i) => `2026-10-${String(i + 10)}`),
    });
    const progress = await openTab(page, 'progress');
    await expect(progress.getByTestId('achievements-recognised')).toHaveText(
      'Ya tienes 2 logros por lo que llevas hecho.',
    );
    await expect(page.getByTestId('challenge-toast')).toHaveCount(0);
    await expect(progress.getByTestId('open-achievements')).toHaveText('Logros · 30 puntos');
    await progress.getByTestId('open-achievements').click();
    const achievements = await screen(page, 'achievements-screen');
    await expect(achievements).toContainText('Los puntos no se canjean ni se pierden.');
    await expect(achievements.getByTestId('achievement-workout_days_10')).toContainText(
      'Conseguido el 19 oct 2026 · 20 puntos',
    );
    await expect(achievements.getByTestId('achievement-workout_days_50')).toContainText(
      'Por conseguir · 30 puntos',
    );
    await achievements.getByTestId('back-link').click();
    await expect(progress.getByTestId('open-achievements')).toBeVisible();
    await expect(progress.getByTestId('achievements-recognised')).toHaveCount(0);
  });

  test('the switch in Profile hides everything and brings it back (AC17)', async ({ page }) => {
    await openToday(page, 'challenge-off@example.com');
    await choose(page, 'log_days');
    const profile = await openTab(page, 'profile');
    const setting = profile.getByTestId('challenges-setting');
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await setting.click();
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    const today = await openTab(page, 'today');
    await expect(today.getByTestId('challenge-line')).toHaveCount(0);
    const progress = await openTab(page, 'progress');
    await expect(progress.getByTestId('challenge')).toHaveCount(0);
    await expect(progress.getByTestId('open-achievements')).toHaveCount(0);

    await openTab(page, 'profile');
    await setting.click();
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await openTab(page, 'progress');
    await expect(progress.getByTestId('challenge-progress')).toBeVisible();
  });

  for (const flag of ['ed_soft_stop', 'teen_limited']) {
    test(`with ${flag} nothing shows, not even the switch (AC13)`, async ({ page }) => {
      await openToday(page, `challenge-${flag.replaceAll('_', '-')}@example.com`);
      await choose(page, 'log_days');
      const today = await seed(page, { flags: [flag] });
      await expect(today.getByTestId('challenge-line')).toHaveCount(0);
      const progress = await openTab(page, 'progress');
      await expect(progress.getByTestId('challenge')).toHaveCount(0);
      await expect(progress.getByTestId('open-achievements')).toHaveCount(0);
      const profile = await openTab(page, 'profile');
      await expect(profile.getByTestId('open-privacy')).toBeVisible();
      await expect(profile.getByTestId('challenges-setting')).toHaveCount(0);
      await page.goto('/achievements');
      await expect(await screen(page, 'achievements-screen')).toContainText(
        'Los logros no están disponibles ahora.',
      );
    });
  }

  test('offline, the last state shows and the choice waits for a connection (AC16)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await openToday(page, 'challenge-offline@example.com');
    const progress = await choose(page, 'log_days');
    await setOffline(page, true);
    await expect(progress.getByTestId('challenge-progress')).toBeVisible();
    await expect(progress.getByTestId('challenge-change')).toBeDisabled();
    await expect(progress.getByTestId('challenge-drop')).toBeDisabled();
    await expect(progress.getByTestId('challenge-offline')).toHaveText(
      'Necesitas conexión para cambiarlo.',
    );
    const profile = await openTab(page, 'profile');
    await expect(profile.getByTestId('challenges-setting')).toBeDisabled();
  });
});
