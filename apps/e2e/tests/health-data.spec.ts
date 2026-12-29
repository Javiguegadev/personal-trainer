import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  hasSavedAccount,
  localToday,
  mockRecord,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/**
 * The nights with phases, the heart values and the workout metrics read from Apple Health (spec 040), with
 * the scripted store of the mock build, as `health.spec.ts`. The real stores are checked on a phone.
 */

/** HealthKit workout types (`HKWorkoutActivityType`). */
const RUNNING = 37;
const STRENGTH = 50;

interface Reading {
  at: string;
  value: number;
  source?: string;
}
interface HealthControl {
  permissionRequests: { weight: boolean; heart: boolean; distance: boolean }[];
  addSleep: (sample: {
    start: string;
    end: string;
    stage: string;
    phase?: string;
    source?: string;
  }) => void;
  addRestingHr: (reading: Reading) => void;
  addHrv: (reading: Reading) => void;
  addWorkout: (workout: {
    externalId: string;
    type: number;
    startedAt: string;
    endedAt: string;
    minutes: number;
    originName: string;
    metrics: { distanceM: number | null; heart: Reading[] };
  }) => void;
}

interface StoredRecord {
  checkins: { localDate: string; sleepMinutes: number | null; deletedAt: string | null }[];
  workouts: { id: string; kind: string; startedAt: string; minutes: number; deleted?: boolean }[];
  healthDays: unknown[];
  workoutMetrics: unknown[];
}

const stored = async (page: Page) => (await mockRecord<StoredRecord>(page))!;

async function onboard(page: Page, email: string): Promise<Locator> {
  await page.addInitScript(() => {
    (globalThis as { __ptHealthFake?: unknown }).__ptHealthFake = { platform: 'apple_health' };
  });
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 34,
    height: { cm: '166' },
    weight: '61',
    job: 'standing',
    training: [{}],
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** Last night, 23:20–07:00 with four phases and 10 min awake, a resting heart rate and a variability. */
async function addNight(page: Page): Promise<void> {
  await page.evaluate(() => {
    const h = (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth;
    const at = (days: number, hour: number, minute = 0) => {
      const d = new Date();
      d.setDate(d.getDate() + days);
      d.setHours(hour, minute, 0, 0);
      return d.toISOString();
    };
    const source = 'com.apple.health.watch';
    const phase = (start: string, end: string, name: string) =>
      h.addSleep({ start, end, stage: 'asleep', phase: name, source });
    phase(at(-1, 23, 20), at(0, 1), 'light');
    phase(at(0, 1), at(0, 2), 'deep');
    h.addSleep({ start: at(0, 2), end: at(0, 2, 10), stage: 'awake', source });
    phase(at(0, 2, 10), at(0, 5), 'light');
    phase(at(0, 5), at(0, 7), 'rem');
    h.addRestingHr({ at: at(0, 0, 1), value: 52, source });
    h.addHrv({ at: at(0, 3), value: 48, source });
    // Outside the sleep: it does not count.
    h.addHrv({ at: at(-1, 18), value: 90, source });
  });
}

/** A workout of the watch with a reading every minute at 150 bpm. */
async function addWorkout(
  page: Page,
  workout: { id: string; type: number; start?: string; minutes: number; distanceM: number | null },
): Promise<void> {
  await page.evaluate((w) => {
    const h = (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth;
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(19, 0, 0, 0);
    const start = w.start ? Date.parse(w.start) : yesterday.getTime();
    const iso = (minute: number) => new Date(start + minute * 60_000).toISOString();
    h.addWorkout({
      externalId: w.id,
      type: w.type,
      startedAt: iso(0),
      endedAt: iso(w.minutes),
      minutes: w.minutes,
      originName: 'Garmin Connect',
      metrics: {
        distanceM: w.distanceM,
        heart: Array.from({ length: w.minutes }, (_, i) => ({ at: iso(i), value: 150 })),
      },
    });
  }, workout);
}

async function openHealth(page: Page): Promise<Locator> {
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-health').click();
  return screen(page, 'health-screen');
}

async function connect(page: Page): Promise<Locator> {
  const health = await openHealth(page);
  await health.getByTestId('health-connect').click();
  await expect(health.getByTestId('health-connected')).toBeVisible();
  await expect(health.getByTestId('health-brought')).toBeVisible();
  return health;
}

/** A tab from "Salud conectada", which covers the tab bar. */
async function leaveHealth(page: Page, health: Locator, tab: 'today' | 'progress' | 'training') {
  await health.getByTestId('back-link').click();
  await screen(page, 'profile-tab-screen');
  return openTab(page, tab);
}

async function openWorkout(page: Page, id: string): Promise<Locator> {
  const training = await openTab(page, 'training');
  await training.getByTestId(`workout-${id}`).click();
  return screen(page, 'workout-sheet');
}

test.describe('Nights, heart values and workout metrics (spec 040)', () => {
  test('a night opens in place and a run shows its distance, heart rate and zones; "Borrar los datos importados" removes them (AC4, AC15, AC16, AC17, AC19)', async ({
    page,
  }) => {
    await onboard(page, 'health-data@example.com');
    const day = await localToday(page);
    await addNight(page);
    await addWorkout(page, { id: 'run-1', type: RUNNING, minutes: 48, distanceM: 8012 });

    let health = await openHealth(page);
    await expect(health.getByTestId('health-reads')).toContainText('Pulso en reposo');
    await expect(health.getByTestId('health-never-reads')).toContainText('la ruta');
    await health.getByTestId('health-connect').click();
    await expect(health.getByTestId('health-brought')).toHaveText(
      'Trajo 1 noche y 1 entrenamiento.',
    );

    // AC15: 7 h 30 min asleep, the phases, one awakening, 52 bpm and the variability of the sleep only.
    await (await leaveHealth(page, health, 'progress')).getByTestId('last-night-open').click();
    const progress = await screen(page, 'sleep-screen');
    const night = progress.getByTestId(`sleep-night-${day}`);
    await expect(night).toHaveAttribute('aria-expanded', 'false');
    await night.click();
    await expect(night).toHaveAttribute('aria-expanded', 'true');
    const details = progress.getByTestId(`sleep-details-${day}`);
    await expect(details.getByTestId('night-times')).toContainText('de 23:20 a 07:00');
    await expect(details.getByTestId('night-phases-light')).toContainText('4 h 30 min');
    await expect(details.getByTestId('night-phases-deep')).toContainText('1 h');
    await expect(details.getByTestId('night-phases-rem')).toContainText('2 h');
    await expect(details.getByTestId('night-phases-awake')).toContainText('10 min');
    await expect(details.getByTestId('night-awakenings')).toContainText('1');
    await expect(details.getByTestId('night-resting-hr')).toContainText('52 ppm');
    await expect(details.getByTestId('night-hrv')).toContainText('48 ms (SDNN)');
    await expect(details.getByTestId('night-from-watch')).toBeHidden();
    // AC17.
    await details.getByTestId('health-help').click();
    await expect(details.getByTestId('health-help-text')).toContainText('No es un diagnóstico');

    // AC16: 34 years → an estimated maximum of 184; 150 bpm is 81 %, zone 4.
    await progress.getByTestId('back-link').click();
    const [run] = (await stored(page)).workouts;
    const sheet = await openWorkout(page, run!.id);
    await expect(sheet.getByTestId('workout-distance')).toContainText('8,01 km');
    await expect(sheet.getByTestId('workout-avg-hr')).toContainText('150 ppm');
    await expect(sheet.getByTestId('workout-max-hr')).toContainText('150 ppm');
    await expect(sheet.getByTestId('workout-zones-4')).toContainText('48 min');
    await expect(sheet.getByTestId('workout-zones-note')).toHaveText(
      'Zonas calculadas con un máximo estimado por tu edad (184 ppm).',
    );
    // Edited by the user: it stays after the delete, without the watch's values (AC19).
    await sheet.getByTestId('workout-edit').click();
    await sheet.getByTestId('workout-rpe-6').click();
    await sheet.getByTestId('workout-save').click();
    await screen(page, 'training-screen');

    health = await openHealth(page);
    await health.getByTestId('health-disconnect').click();
    await expect(health.getByTestId('health-disconnected')).toBeVisible();
    expect((await stored(page)).healthDays).toHaveLength(1);
    await health.getByTestId('health-delete').click();
    await health.getByTestId('health-delete-yes').click();
    await expect(health.getByTestId('health-deleted')).toBeVisible();
    await expect
      .poll(async () => {
        const record = await stored(page);
        return [record.healthDays.length, record.workoutMetrics.length, record.workouts.length];
      })
      .toEqual([0, 0, 1]);
    await leaveHealth(page, health, 'training');
    const after = await openWorkout(page, run!.id);
    await expect(after.getByTestId('workout-duration')).toContainText('48 min');
    for (const id of ['workout-distance', 'workout-avg-hr', 'workout-max-hr', 'workout-zones-card'])
      await expect(after.getByTestId(id)).toHaveCount(0);
  });

  test('a typed sleep keeps its total beside "Según tu reloj"; a logged gym session gets the watch’s heart rate (AC7, AC13)', async ({
    page,
  }) => {
    const today = await onboard(page, 'health-typed@example.com');
    const day = await localToday(page);
    const checkin = today.getByTestId('checkin-card');
    await checkin.getByTestId('checkin-sleep-5_6').click();
    await checkin.getByTestId('checkin-save').click();
    await expect.poll(async () => (await stored(page)).checkins.length).toBe(1);

    // A short gym session logged live, then given its real length.
    const training = await openTab(page, 'training');
    await training.getByTestId('training-start').click();
    await (await screen(page, 'session-screen')).getByTestId('session-add-exercise').click();
    const picker = await screen(page, 'exercise-picker');
    await picker.getByTestId('picker-search').fill('banca');
    await picker.getByTestId('exercise-option-press-banca').click();
    await picker.getByTestId('picker-add').click();
    const session = await screen(page, 'session-screen');
    await session.getByTestId('exercise-0-set-0-weight').fill('40');
    await session.getByTestId('exercise-0-set-0-reps').fill('8');
    await session.getByTestId('exercise-0-set-0-complete').click();
    await session.getByTestId('session-finish').click();
    await (await screen(page, 'finish-sheet')).getByTestId('finish-save').click();
    await screen(page, 'training-screen');
    await expect.poll(async () => (await stored(page)).workouts.length).toBe(1);
    const [gym] = (await stored(page)).workouts;
    const sheet = await openWorkout(page, gym!.id);
    await sheet.getByTestId('workout-edit').click();
    await sheet.getByTestId('workout-minutes').fill('45');
    await sheet.getByTestId('workout-save').click();
    await expect.poll(async () => (await stored(page)).workouts[0]!.minutes).toBe(45);

    await addNight(page);
    await addWorkout(page, {
      id: 'watch-gym',
      type: STRENGTH,
      start: gym!.startedAt,
      minutes: 45,
      distanceM: null,
    });
    const health = await connect(page);

    // AC7: the total is the user's; the watch's night is beside it.
    await (await leaveHealth(page, health, 'progress')).getByTestId('last-night-open').click();
    const progress = await screen(page, 'sleep-screen');
    const night = progress.getByTestId(`sleep-night-${day}`);
    await expect(night).toContainText('5 h 30 min');
    await night.click();
    const details = progress.getByTestId(`sleep-details-${day}`);
    await expect(details.getByTestId('night-from-watch')).toHaveText('Según tu reloj');
    await expect(details.getByTestId('night-times')).toContainText('de 23:20 a 07:00');

    await progress.getByTestId('back-link').click();

    // AC13: not imported twice; the values are on the logged session, whose sets stay.
    expect((await stored(page)).workouts).toHaveLength(1);
    const detail = await openWorkout(page, gym!.id);
    await expect(detail.getByTestId('workout-avg-hr')).toContainText('150 ppm');
    await expect(detail.getByTestId('workout-distance')).toBeHidden();
    await expect(detail.getByTestId('workout-exercises')).toContainText('40');
    await expect(detail.getByTestId('workout-duration')).toContainText('45 min');
  });

  test('a device connected before is offered the new types; only "Permitir" opens the sheet (AC2)', async ({
    page,
  }) => {
    await onboard(page, 'health-more@example.com');
    await connect(page);
    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    // What version 0.3.0 kept on the device: nothing about the new types.
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage).filter((k) => k.startsWith('pt.health.v1.'))) {
        const state = JSON.parse(localStorage.getItem(key)!) as Record<string, unknown>;
        for (const field of ['heartRead', 'distanceRead', 'granted', 'moreDismissed'])
          delete state[field];
        localStorage.setItem(key, JSON.stringify(state));
      }
    });
    await page.reload();
    let health = await screen(page, 'health-screen');
    await expect(health.getByTestId('health-more')).toContainText('Ahora también podemos leer');
    await expect(health.getByTestId('health-reads')).not.toContainText('Pulso en reposo');
    await addWorkout(page, { id: 'run-1', type: RUNNING, minutes: 48, distanceM: 8012 });
    await health.getByTestId('health-sync-now').click();
    await expect(health.getByTestId('health-brought')).toHaveText('Trajo 1 entrenamiento.');
    const requests = () =>
      page.evaluate(
        () =>
          (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth.permissionRequests,
      );
    expect(await requests()).toEqual([]);
    expect((await stored(page)).workoutMetrics).toEqual([]);

    // The offer on Today, until "Ahora no"; it stays in "Salud conectada".
    const today = await leaveHealth(page, health, 'today');
    await today.getByTestId('health-more-later').click();
    await expect(today.getByTestId('health-more')).toBeHidden();
    health = await openHealth(page);
    await health.getByTestId('health-more-allow').click();
    await expect(health.getByTestId('health-more')).toBeHidden();
    await expect(health.getByTestId('health-reads')).toContainText('Pulso en reposo');
    expect(await requests()).toEqual([{ weight: true, heart: true, distance: true }]);
    // The workout imported without them gets them (AC12).
    await expect.poll(async () => (await stored(page)).workoutMetrics.length).toBe(1);
  });
});
