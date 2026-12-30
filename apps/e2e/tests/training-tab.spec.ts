import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  hasSavedAccount,
  hasSavedWrites,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
} from './app';

/**
 * The Entreno tab, its history and the workout screen (spec 042), with the scripted Apple Health of the mock build.
 * The clock starts on Wednesday 16 December 2026 at 16:00 (Europe/Madrid). The rules of the month, the
 * zones and the pace are covered in @pt/core.
 */
const WEDNESDAY = new Date('2026-12-16T16:00:00+01:00');
const RUNNING = 37;
// Must match `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts.
const MOCK_DB = 'pt.mock-db.v28';

interface StoredWorkout {
  id: string;
  localDate: string;
  sessionRpe: number | null;
}
const workouts = async (page: Page) =>
  (await mockRecord<{ workouts: StoredWorkout[] }>(page))?.workouts ?? [];

async function onboard(
  page: Page,
  email: string,
  options: { age?: number; pregnancy?: boolean } = {},
): Promise<Locator> {
  await page.clock.setSystemTime(WEDNESDAY);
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
  const summary = await screen(page, 'onboarding-summary-screen');
  await summary.getByTestId('confirm-profile').click();
  return screen(page, 'today-screen');
}

/** Runs of the watch at 10:00, 48 min and 8,012 m at 150 bpm, so many days ago; then "Conectar". */
async function connectWithRuns(page: Page, daysAgo: number[]): Promise<Locator> {
  await page.evaluate(
    ({ days, type }) => {
      const { __ptHealth } = globalThis as unknown as {
        __ptHealth: { addWorkout: (w: Record<string, unknown>) => void };
      };
      for (const ago of days) {
        const start = new Date();
        start.setDate(start.getDate() - ago);
        start.setHours(10, 0, 0, 0);
        const iso = (minute: number) => new Date(start.getTime() + minute * 60_000).toISOString();
        __ptHealth.addWorkout({
          externalId: `run-${ago}`,
          type,
          startedAt: iso(0),
          endedAt: iso(48),
          minutes: 48,
          originName: 'Garmin Connect',
          metrics: {
            distanceM: 8012,
            heart: Array.from({ length: 48 }, (_, i) => ({ at: iso(i), value: 150 })),
          },
        });
      }
    },
    { days: daysAgo, type: RUNNING },
  );
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-health').click();
  const health = await screen(page, 'health-screen');
  await health.getByTestId('health-connect').click();
  await expect.poll(async () => (await workouts(page)).length).toBe(daysAgo.length);
  await expect(health.getByTestId('health-brought')).toBeVisible();
  await health.getByTestId('back-link').click();
  await screen(page, 'profile-tab-screen');
  return openTab(page, 'training');
}

/**
 * What the server has from before the first import: copies of the stored run on older days, a gym session with an
 * exercise that no longer exists, or a safety flag. Then the app starts again on Entreno.
 */
async function changeServer(
  page: Page,
  change: { runs?: number[]; lockedGym?: number; flag?: string },
): Promise<Locator> {
  await expect.poll(() => hasSavedAccount(page)).toBe(true);
  // A page of the same origin without the app: a late write of the mock would undo this one.
  await page.goto('/status');
  await page.evaluate(
    ({ key, runs, lockedGym, flag }) => {
      type Stored = Record<string, unknown>;
      const db = JSON.parse(localStorage.getItem(key)!) as Record<
        string,
        { profile: { safetyFlags: string[] }; workouts: Stored[] }
      >;
      const record = Object.values(db)[0]!;
      if (flag) record.profile.safetyFlags.push(flag);
      const copy = (ago: number, extra: Stored = {}) => {
        const start = new Date();
        start.setDate(start.getDate() - ago);
        start.setHours(10, 0, 0, 0);
        record.workouts.push({
          ...record.workouts[0]!,
          id: crypto.randomUUID(),
          externalId: `old-${ago}`,
          localDate: start.toISOString().slice(0, 10),
          startedAt: start.toISOString(),
          ...extra,
        });
      };
      for (const ago of runs ?? []) copy(ago);
      if (lockedGym !== undefined) {
        copy(lockedGym, {
          kind: 'gym',
          activity: null,
          name: 'Torso',
          importPlatform: null,
          originName: null,
          externalId: null,
          inputMethod: 'live',
          exercises: [
            {
              exerciseId: null,
              label: 'Ejercicio borrado',
              tracking: 'weight_reps',
              sets: [{ reps: 8, weightKg: 40, durationS: null, distanceM: null }],
            },
          ],
        });
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    { key: MOCK_DB, ...change },
  );
  await page.goto('/training');
  return screen(page, 'training-screen');
}

test.describe('Entreno tab (spec 042)', () => {
  test('without workouts it says how to start, and shows no empty card (AC1, AC2)', async ({
    page,
  }) => {
    await onboard(page, 'entreno-empty@example.com');
    const training = await openTab(page, 'training');
    await expect(training.getByTestId('training-start')).toBeVisible();
    await expect(training.getByTestId('training-first-hint')).toBeVisible();
    for (const id of ['load-tile', 'load-empty', 'month-card', 'zones-card', 'training-history'])
      await expect(training.getByTestId(id)).toHaveCount(0);
    await training.getByTestId('achievements-open').click();
    await screen(page, 'achievements-screen');
  });

  test('the order, the month, the zones and a workout to read with its effort (AC1, AC4–AC15)', async ({
    page,
  }) => {
    await onboard(page, 'entreno@example.com');
    let training = await connectWithRuns(page, [0, 3, 10]);

    const order = [
      'training-start',
      'load-tile',
      'month-card',
      'zones-card',
      'achievements-card',
      'training-history',
      'training-library',
    ];
    const tops: number[] = [];
    for (const id of order) tops.push((await training.getByTestId(id).boundingBox())!.y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    // AC4: the question is on Today and on the load screen, not here.
    await expect(training.getByTestId('effort-choice-hard')).toHaveCount(0);
    await training.getByTestId('load-open').click();
    const load = await screen(page, 'load-screen');
    await load.getByTestId('back-link').click();
    training = await screen(page, 'training-screen');

    // AC5, AC6: only this period is complete.
    await expect(training.getByTestId('month-workouts')).toHaveText('3 entrenos');
    await expect(training.getByTestId('month-detail')).toHaveText(
      '2 h 24 min · 3 días con entreno',
    );
    await expect(training.getByTestId('month-previous')).toHaveCount(0);
    // AC7: Wednesday 16; Thursday has no circle.
    await expect(training.getByTestId('month-week-2026-12-14')).toHaveAccessibleName(
      /^Semana del 14 dic: 1 día/,
    );
    await expect(training.getByTestId('month-day-2026-12-16')).toHaveAccessibleName(
      /16 de diciembre, con entreno/,
    );
    await expect(training.getByTestId('month-day-2026-12-15')).toHaveAccessibleName(/sin entreno/);
    await expect(training.getByTestId('month-day-2026-12-17')).toHaveCount(0);
    await expect(training.getByTestId('month-day-2026-11-16')).toBeVisible();
    await training.getByTestId('month-day-2026-12-13').click();
    const day = await screen(page, 'day-screen');
    await day.getByTestId('back-link').click();

    // AC8, AC9: 150 bpm of an estimated 184 is zone 4.
    const zones = training.getByTestId('zones-card');
    await expect(zones.getByTestId('zones-count')).toHaveText('De 3 entrenos con zonas en 30 días');
    await expect(zones.getByTestId('zones-4')).toContainText('2 h 24 min');
    await expect(zones).toContainText('estimado por tu edad');
    await expect(zones).not.toContainText('ppm');
    await zones.getByTestId('health-help').click();
    await expect(zones.getByTestId('health-help-text')).toContainText('por debajo de la zona 1');

    // AC11, AC12, AC13.
    const run = (await workouts(page)).find((w) => w.localDate === '2026-12-16')!;
    await expect(training.getByTestId(`workout-${run.id}`)).toContainText('8,01 km');
    await training.getByTestId(`workout-${run.id}`).click();
    const sheet = await screen(page, 'workout-sheet');
    await expect(sheet.getByTestId('workout-when')).toContainText('16 de diciembre · 10:00');
    await expect(sheet.getByTestId('workout-source')).toContainText('Garmin Connect');
    await expect(sheet.getByTestId('workout-duration')).toContainText('48 min');
    await expect(sheet.getByTestId('workout-pace')).toContainText('5:59 min/km');
    await expect(sheet.getByTestId('workout-avg-hr')).toContainText('150 ppm');
    await expect(sheet.getByTestId('workout-effort')).toHaveCount(0);
    await expect(sheet.getByTestId('workout-minutes')).toHaveCount(0);

    // AC14: one tap, "Deshacer", again; the pace stays.
    const effort = async () =>
      (await workouts(page)).find((w) => w.id === run.id)?.sessionRpe ?? null;
    await sheet.getByTestId('effort-choice-hard').click();
    await expect(sheet.getByTestId('workout-effort')).toContainText('7 de 10');
    await sheet.getByTestId('undo').click();
    await expect(sheet.getByTestId('workout-effort')).toHaveCount(0);
    await sheet.getByTestId('effort-choice-easy').click();
    await expect.poll(effort).toBe(3);
    await expect(sheet.getByTestId('workout-pace')).toBeVisible();

    // AC15: "Cancelar" changes nothing; "Cambiar" opens the form too.
    await sheet.getByTestId('workout-edit').click();
    await sheet.getByTestId('workout-minutes').fill('20');
    await sheet.getByTestId('workout-cancel').click();
    await expect(sheet.getByTestId('workout-duration')).toContainText('48 min');
    await sheet.getByTestId('workout-effort-change').click();
    await expect(sheet.getByTestId('workout-minutes')).toHaveValue('48');
    await sheet.getByTestId('workout-rpe-8').click();
    await sheet.getByTestId('workout-save').click();
    await screen(page, 'training-screen');
    await expect.poll(effort).toBe(8);
  });

  test('the 30 days before, the full history, a locked workout and no connection (AC6, AC11, AC15, AC18)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await onboard(page, 'entreno-history@example.com');
    await connectWithRuns(page, [1, 2, 4, 6]);
    let training = await changeServer(page, { runs: [35, 55], lockedGym: 3 });
    await expect(training.getByTestId('month-workouts')).toHaveText('5 entrenos');
    await expect(training.getByTestId('month-previous')).toHaveText(
      'Los 30 días anteriores: 2 entrenos · 1 h 36 min',
    );
    const rows = (from: Locator) => from.getByRole('button', { name: /Correr|Torso/ });
    const recent = training.getByTestId('training-history');
    await expect(recent.locator('[data-testid^="workout-"][role="button"]')).toHaveCount(5);

    // The whole history also without a connection.
    await expect(training.getByTestId('zones-card')).toBeVisible();
    await setOffline(page, true);
    await expect(training.getByTestId('offline-banner')).toBeVisible();
    await expect(training.getByTestId('month-workouts')).toHaveText('5 entrenos');
    await training.getByTestId('training-see-all').click();
    let history = await screen(page, 'history-screen');
    await expect(rows(history)).toHaveCount(7);
    await expect(history).toContainText('Esta semana');

    // An effort is queued.
    await rows(history).filter({ hasText: 'Correr' }).first().click();
    let sheet = await screen(page, 'workout-sheet');
    await sheet.getByTestId('effort-choice-medium').click();
    await expect(sheet.getByTestId('workout-effort')).toContainText('5 de 10');
    // Still the run of the watch while the effort waits.
    await expect(sheet.getByTestId('workout-source')).toContainText('Garmin Connect');
    await expect(sheet.getByTestId('workout-pace')).toBeVisible();
    await expect.poll(() => hasSavedWrites(page)).toBe(true);
    await setOffline(page, false);
    await expect
      .poll(async () => (await workouts(page)).filter((w) => w.sessionRpe === 5).length)
      .toBe(1);
    await sheet.getByTestId('workout-close').click();

    // Locked: no "Editar" and no effort question; its delete asks first.
    history = await screen(page, 'history-screen');
    await rows(history).filter({ hasText: 'Torso' }).click();
    sheet = await screen(page, 'workout-sheet');
    await expect(sheet.getByTestId('workout-locked')).toBeVisible();
    await expect(sheet.getByTestId('workout-exercises')).toContainText('Ejercicio borrado');
    await expect(sheet.getByTestId('workout-edit')).toHaveCount(0);
    await expect(sheet.getByTestId('effort-choice-medium')).toHaveCount(0);
    await sheet.getByTestId('workout-delete').click();
    await sheet.getByTestId('workout-delete-yes').click();
    history = await screen(page, 'history-screen');
    await expect(rows(history)).toHaveCount(6);
    await history.getByTestId('back-link').click();
    training = await screen(page, 'training-screen');
    await expect(training.getByTestId('month-workouts')).toHaveText('4 entrenos');
  });

  test('with ed_soft_stop only the ways to log and the plain list stay (AC16)', async ({
    page,
  }) => {
    await onboard(page, 'entreno-quiet@example.com');
    await connectWithRuns(page, [1, 2]);
    const training = await changeServer(page, { flag: 'ed_soft_stop' });
    await expect(training.getByTestId('training-start')).toBeVisible();
    await expect(training.getByTestId('training-history')).toContainText('Correr');
    await expect(training.getByTestId('training-history')).not.toContainText('km');
    for (const id of ['load-tile', 'month-card', 'zones-card', 'achievements-card'])
      await expect(training.getByTestId(id)).toHaveCount(0);
    await training
      .getByRole('button', { name: /Correr/ })
      .first()
      .click();
    const sheet = await screen(page, 'workout-sheet');
    await expect(sheet.getByTestId('workout-duration')).toBeVisible();
    for (const id of ['workout-distance', 'workout-pace', 'workout-avg-hr', 'effort-choice-easy'])
      await expect(sheet.getByTestId(id)).toHaveCount(0);
    await expect(sheet.getByTestId('workout-edit')).toBeVisible();
  });

  test('pregnancy shows the month without a comparison nor zones (AC17)', async ({ page }) => {
    await onboard(page, 'entreno-pregnancy@example.com', { pregnancy: true });
    await connectWithRuns(page, [1, 2]);
    const training = await changeServer(page, { runs: [55] });
    await expect(training.getByTestId('month-workouts')).toHaveText('2 entrenos');
    await expect(training.getByTestId('month-previous')).toHaveCount(0);
    await expect(training.getByTestId('zones-card')).toHaveCount(0);
  });

  test('a user of 17 sees the month and no heart rate (AC17)', async ({ page }) => {
    await onboard(page, 'entreno-teen@example.com', { age: 17 });
    const training = await connectWithRuns(page, [1, 2]);
    await expect(training.getByTestId('month-workouts')).toHaveText('2 entrenos');
    await expect(training.getByTestId('zones-card')).toHaveCount(0);
    await training
      .getByRole('button', { name: /Correr/ })
      .first()
      .click();
    const sheet = await screen(page, 'workout-sheet');
    await expect(sheet.getByTestId('workout-duration')).toBeVisible();
    await expect(sheet.getByTestId('workout-avg-hr')).toHaveCount(0);
    await expect(sheet.getByTestId('workout-zones-card')).toHaveCount(0);
  });
});
