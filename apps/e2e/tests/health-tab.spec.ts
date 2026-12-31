import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  hasSavedAccount,
  localToday,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
} from './app';

/**
 * The Salud tab and its three screens (spec 041), with the scripted Apple Health of the mock build. The rules of
 * the usual range and the regularity are covered in @pt/core.
 */

interface Reading {
  at: string;
  value: number;
  source?: string;
}
interface HealthControl {
  addSleep: (s: {
    start: string;
    end: string;
    stage: string;
    phase?: string;
    source?: string;
  }) => void;
  addRestingHr: (reading: Reading) => void;
  addHrv: (reading: Reading) => void;
}

async function onboard(
  page: Page,
  email: string,
  options: { age?: number; pregnancy?: boolean } = {},
): Promise<Locator> {
  await page.addInitScript(() => {
    (globalThis as { __ptHealthFake?: unknown }).__ptHealthFake = { platform: 'apple_health' };
  });
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: options.age ?? 34,
    height: { cm: '166' },
    weight: '61',
    job: 'standing',
    goal: 'maintain',
  });
  if (options.pregnancy) await form.getByTestId('field-pregnancy').click();
  await form.getByTestId('form-continue').click();
  if (!options.pregnancy) return confirmSummary(page);
  // No targets in pregnancy (spec 001): the summary has no kcal to wait for.
  const summary = await screen(page, 'onboarding-summary-screen');
  await summary.getByTestId('confirm-profile').click();
  return screen(page, 'today-screen');
}

/**
 * Nights of the watch from 23:20 to 07:00 with phases, a variability inside each and a resting heart rate a
 * day: the first one `firstAge` days ago and the others before it.
 */
async function addNights(
  page: Page,
  nights: { resting: number; hrv: number }[],
  firstAge = 0,
): Promise<void> {
  await page.evaluate(
    ({ list, first }) => {
      const h = (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth;
      const source = 'com.apple.health.watch';
      list.forEach((night, i) => {
        const at = (days: number, hour: number, minute = 0) => {
          const d = new Date();
          d.setDate(d.getDate() - first - i + days);
          d.setHours(hour, minute, 0, 0);
          return d.toISOString();
        };
        const phase = (start: string, end: string, name: string) =>
          h.addSleep({ start, end, stage: 'asleep', phase: name, source });
        phase(at(-1, 23, 20), at(0, 1), 'light');
        phase(at(0, 1), at(0, 2), 'deep');
        h.addSleep({ start: at(0, 2), end: at(0, 2, 10), stage: 'awake', source });
        phase(at(0, 2, 10), at(0, 5), 'light');
        phase(at(0, 5), at(0, 7), 'rem');
        h.addRestingHr({ at: at(0, 0, 1), value: night.resting, source });
        h.addHrv({ at: at(0, 3), value: night.hrv, source });
      });
    },
    { list: nights, first: firstAge },
  );
}

const same = (count: number, resting = 54, hrv = 50) =>
  Array.from({ length: count }, () => ({ resting, hrv }));

/** "Salud conectada" → "Conectar", then the Salud tab. */
async function connect(page: Page): Promise<Locator> {
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-health').click();
  const health = await screen(page, 'health-screen');
  await health.getByTestId('health-connect').click();
  await expect(health.getByTestId('health-brought')).toBeVisible();
  await health.getByTestId('back-link').click();
  await screen(page, 'profile-tab-screen');
  return openTab(page, 'progress');
}

const back = async (from: Locator, page: Page) => {
  await from.getByTestId('back-link').click();
  return screen(page, 'progress-screen');
};

const MOCK_DB = 'pt.mock-db.v28';

/** Changes the stored profile, as the server would, and starts the app again on a path. */
async function changeProfile(
  page: Page,
  change: { flag?: string; workPattern?: string },
  path: string,
): Promise<void> {
  await expect.poll(() => hasSavedAccount(page)).toBe(true);
  await page.evaluate(
    ({ key, flag, workPattern }) => {
      const db = JSON.parse(localStorage.getItem(key)!) as Record<
        string,
        { profile: { safetyFlags: string[]; week: { workPattern: string | null } } }
      >;
      for (const { profile } of Object.values(db)) {
        if (flag) profile.safetyFlags.push(flag);
        if (workPattern) profile.week.workPattern = workPattern;
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    { key: MOCK_DB, ...change },
  );
  await page.goto(path);
}

test.describe('Salud tab (spec 041)', () => {
  test('last night, recovery with the usual range, weight, and their screens (AC1, AC2, AC4, AC6–AC16, AC20)', async ({
    page,
  }) => {
    await onboard(page, 'tab@example.com');
    const day = await localToday(page);

    // AC2: without nights, one line that offers to connect; no heart value and no empty graphic.
    let health = await openTab(page, 'progress');
    await expect(health.getByTestId('last-night-empty')).toContainText('Apple Salud');
    await expect(health.getByTestId('recovery-card-state')).toHaveText('Sin datos de hoy');
    await expect(health.getByTestId('heart-restingHr')).toHaveCount(0);

    await addNights(page, [{ resting: 62, hrv: 50 }, ...same(20)]);
    health = await connect(page);

    // AC1: the order of the cards.
    const tops = await Promise.all(
      ['last-night', 'recovery-card', 'weight-summary', 'progress-review', 'challenge'].map(
        async (id) => (await health.getByTestId(id).boundingBox())!.y,
      ),
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));

    // AC4.
    const night = health.getByTestId('last-night');
    await expect(night).toContainText('Anoche');
    await expect(night.getByTestId('last-night-value')).toHaveText('7 h 30 min');
    await expect(night.getByTestId('night-times')).toContainText('de 23:20 a 07:00');
    await expect(night.getByTestId('night-phases-deep')).toContainText('1 h');
    await expect(night.getByTestId('night-awakenings')).toContainText('1');
    await expect(night.getByTestId('last-night-open')).toHaveAccessibleName(
      /Anoche: 7 h 30 min.*Sueño profundo: 1 h/,
    );

    // AC10: 7 h 30 min of sleep is a normal readiness. AC12–AC14: 54 ± 3 is usual, so 62 is above it.
    const recovery = health.getByTestId('recovery-card');
    await expect(recovery.getByTestId('recovery-card-state')).toHaveText('Buena');
    await expect(recovery.getByTestId('heart-restingHr-value')).toHaveText('62 ppm');
    await expect(recovery.getByTestId('heart-restingHr-date')).toHaveCount(0);
    await expect(recovery.getByTestId('heart-restingHr-state')).toHaveText(
      'Por encima de lo habitual en ti',
    );
    await expect(recovery.getByTestId('heart-hrv-state')).toHaveText('Dentro de lo habitual en ti');
    await expect(recovery.getByTestId('usual-range-bar')).toHaveCount(2);
    await expect(recovery.getByTestId('heart-no-effect')).toContainText('no cambian');

    // AC15.
    await recovery.getByTestId('heart-restingHr').click();
    const heart = await screen(page, 'heart-screen');
    await expect(heart.getByTestId('heart-card-restingHr-range')).toHaveText(
      'Lo habitual en ti: de 51 a 57 ppm.',
    );
    await expect(
      heart.getByTestId('heart-chart-restingHr').getByRole('img').first(),
    ).toHaveAccessibleName(/21 días con datos, entre 54 ppm y 62 ppm/);
    await expect(heart.getByTestId('heart-card-hrv')).toContainText('SDNN');
    await heart.getByTestId('heart-card-hrv').getByTestId('health-help').click();
    await expect(heart.getByTestId('health-help-text')).toContainText('No es un diagnóstico');
    health = await back(heart, page);

    // AC6–AC9.
    await health.getByTestId('last-night-open').click();
    const sleep = await screen(page, 'sleep-screen');
    await expect(sleep.getByTestId('sleep-bars').getByRole('img')).toHaveAccessibleName(
      /21 noches con datos/,
    );
    await expect(sleep.getByTestId('sleep-average')).toContainText('7 h 30 min');
    await expect(sleep.getByTestId('regularity-asleep')).toContainText('sobre las 23:20, ± 5 min');
    await expect(sleep.getByTestId('regularity-awake')).toContainText('sobre las 07:00, ± 5 min');
    await sleep.getByTestId(`sleep-night-${day}`).click();
    await expect(sleep.getByTestId(`sleep-details-${day}`)).toContainText('62 ppm');
    health = await back(sleep, page);

    // AC16.
    await expect(health.getByTestId('weight-summary-value')).toHaveText('61 kg');
    await health.getByTestId('weight-open').click();
    const weight = await screen(page, 'weight-screen');
    await expect(weight.getByTestId('weight-chart')).toBeVisible();
    await expect(weight.getByTestId(`weight-row-${day}`)).toBeVisible();
    await back(weight, page);

    // AC10: the level opens the check-in. AC20: Today's tiles open the details.
    await health.getByTestId('recovery-open').click();
    await page.goBack();
    const today = await openTab(page, 'today');
    await today.getByTestId('weight-card-open').click();
    await screen(page, 'weight-screen');
  });

  test('an older night says its date, few days say what is missing, and it works offline (AC5, AC9, AC11, AC13, AC19)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await onboard(page, 'tab-few@example.com');
    await addNights(page, same(5), 1);
    const health = await connect(page);
    const check = async (tab: Locator) => {
      const night = tab.getByTestId('last-night');
      await expect(night).toContainText('Última noche con datos');
      await expect(night).not.toContainText('Anoche');
      await expect(tab.getByTestId('heart-restingHr-date')).not.toBeEmpty();
      await expect(tab.getByTestId('heart-restingHr-state')).toHaveText(
        'Con 10 días más con datos en 4 semanas sabremos lo habitual en ti',
      );
    };
    await check(health);
    await expect(health.getByTestId('usual-range-bar')).toHaveCount(0);
    await setOffline(page, true);
    await expect(health.getByTestId('offline-banner')).toBeVisible();
    await health.getByTestId('last-night-open').click();
    const sleep = await screen(page, 'sleep-screen');
    await expect(sleep.getByTestId('sleep-regularity')).toContainText('Con 2 noches más');
    await check(await back(sleep, page));
  });

  test('nights older than two days are not shown as the latest (AC5)', async ({ page }) => {
    await onboard(page, 'tab-old@example.com');
    await addNights(page, same(2), 5);
    const health = await connect(page);
    await expect(health.getByTestId('last-night-empty')).toContainText('Sin datos de anoche');
    // AC11: a heart value of five days ago is not the latest either.
    await expect(health.getByTestId('heart-restingHr')).toHaveCount(0);
    await health.getByTestId('last-night-empty').click();
    await screen(page, 'sleep-screen');
  });

  test('shift workers see no regularity; ed_soft_stop hides the heart, also on a direct visit (AC9, AC17)', async ({
    page,
  }) => {
    await onboard(page, 'tab-quiet@example.com');
    await addNights(page, same(20));
    let health = await connect(page);
    await expect(health.getByTestId('heart-restingHr')).toBeVisible();

    await changeProfile(page, { workPattern: 'shifts' }, '/health/sleep');
    const sleep = await screen(page, 'sleep-screen');
    await expect(sleep.getByTestId('sleep-bars')).toBeVisible();
    await expect(sleep.getByTestId('sleep-regularity')).toHaveCount(0);

    await changeProfile(page, { flag: 'ed_soft_stop' }, '/health/heart');
    health = await screen(page, 'progress-screen');
    await expect(health.getByTestId('last-night')).toBeVisible();
    await expect(health.getByTestId('recovery-card')).toBeVisible();
    await expect(health.getByTestId('heart-restingHr')).toHaveCount(0);
    await expect(health.getByTestId('heart-no-effect')).toHaveCount(0);
    await expect(health.getByTestId('weight-line')).toHaveCount(0);
  });

  test('pregnancy shows the values without a comparison (AC18)', async ({ page }) => {
    await onboard(page, 'tab-pregnancy@example.com', { pregnancy: true });
    await addNights(page, same(20));
    const health = await connect(page);
    await expect(health.getByTestId('heart-restingHr-value')).toHaveText('54 ppm');
    await expect(health.getByTestId('heart-restingHr-state')).toHaveCount(0);
    await expect(health.getByTestId('usual-range-bar')).toHaveCount(0);
    await health.getByTestId('heart-restingHr').click();
    const heart = await screen(page, 'heart-screen');
    await expect(heart.getByTestId('heart-chart-restingHr')).toBeVisible();
    await expect(heart).not.toContainText('Lo habitual');
  });

  test('a user of 17 sees sleep and no heart (AC17)', async ({ page }) => {
    await onboard(page, 'tab-teen@example.com', { age: 17 });
    await addNights(page, same(20));
    const health = await connect(page);
    await expect(health.getByTestId('last-night')).toBeVisible();
    await expect(health.getByTestId('heart-restingHr')).toHaveCount(0);
    expect(
      (await mockRecord<{ healthDays: { restingHr: number | null }[] }>(page))!.healthDays.every(
        (d) => d.restingHr === null,
      ),
    ).toBe(true);
  });
});
