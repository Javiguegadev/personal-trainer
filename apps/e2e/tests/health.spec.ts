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
  type Activity,
} from './app';

/**
 * The Apple Health and Health Connect import (spec 027) on the web mock build. The web reads no store,
 * so these journeys use the scripted store of the mock build (`apps/app/src/lib/health/
 * fakeHealthStore.ts`, AC19): `__ptHealthFake` is set before the app starts and `__ptHealth` plays the
 * phone's store (samples, a removed permission, an expired anchor). The real stores are checked on
 * an iPhone and an Android phone with development builds.
 */

interface HealthFake {
  platform?: 'apple_health' | 'health_connect';
  availability?: 'available' | 'unavailable' | 'provider_missing';
  permission?: boolean;
}

interface HealthControl {
  permissionRequests: { weight: boolean; heart: boolean; distance: boolean }[];
  reads: ('full' | 'changes')[];
  revoked: boolean;
  settingsOpened: number;
  installOpened: number;
  addSleep: (sample: { start: string; end: string; stage: 'asleep' | 'in_bed' | 'awake' }) => void;
  addWeight: (sample: { measuredAt: string; kg: number }) => void;
  addWorkout: (workout: {
    externalId: string;
    type: number;
    startedAt: string;
    endedAt: string;
    minutes: number | null;
    originName: string | null;
  }) => void;
  removePermission: () => void;
  expireAnchors: () => void;
}

interface StoredRecord {
  weights: { localDate: string; weightKg: number; source: string }[];
  checkins: {
    localDate: string;
    sleepMinutes: number | null;
    stress: string | null;
    source: string;
    deletedAt: string | null;
  }[];
  workouts: { inputMethod: string; originName: string | null; deletedAt?: string | null }[];
}

/** HealthKit workout types (`HKWorkoutActivityType`). */
const RUNNING = 37;
const CYCLING = 13;

/** Applies from the next navigation; a later call replaces an earlier one. */
async function withHealth(page: Page, fake: HealthFake): Promise<void> {
  await page.addInitScript((config) => {
    (globalThis as { __ptHealthFake?: unknown }).__ptHealthFake = config;
  }, fake);
}

const control = (page: Page) => ({
  state: () =>
    page.evaluate(() => {
      const h = (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth;
      return {
        permissionRequests: h.permissionRequests,
        reads: h.reads,
        revoked: h.revoked,
        settingsOpened: h.settingsOpened,
        installOpened: h.installOpened,
      };
    }),
  /**
   * A night that ends this morning (00:30–07:48, 7 h 18 min), weights a given number of days back at
   * 7:00 and workouts at 19:00, all in the page's time zone (Europe/Madrid).
   */
  add: (samples: {
    night?: boolean;
    weights?: { daysAgo: number; kg: number }[];
    workouts?: { id: string; daysAgo: number; type: number; minutes: number; app: string }[];
  }) =>
    page.evaluate((s) => {
      const h = (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth;
      const at = (daysAgo: number, hour: number, minute = 0) => {
        const d = new Date();
        d.setDate(d.getDate() - daysAgo);
        d.setHours(hour, minute, 0, 0);
        return d.toISOString();
      };
      if (s.night) h.addSleep({ start: at(0, 0, 30), end: at(0, 7, 48), stage: 'asleep' });
      for (const w of s.weights ?? []) h.addWeight({ measuredAt: at(w.daysAgo, 7), kg: w.kg });
      for (const w of s.workouts ?? []) {
        h.addWorkout({
          externalId: w.id,
          type: w.type,
          startedAt: at(w.daysAgo, 19),
          endedAt: at(w.daysAgo, 19, w.minutes),
          minutes: w.minutes,
          originName: w.app,
        });
      }
    }, samples),
  removePermission: () =>
    page.evaluate(() =>
      (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth.removePermission(),
    ),
  expireAnchors: () =>
    page.evaluate(() =>
      (globalThis as unknown as { __ptHealth: HealthControl }).__ptHealth.expireAnchors(),
    ),
});

/** The local date `daysAgo` days before today (YYYY-MM-DD). */
async function daysAgo(page: Page, days: number): Promise<string> {
  return page.evaluate((n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    const pad = (v: number) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, days);
}

async function onboard(page: Page, email: string, training: Activity[] = []): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 34,
    height: { cm: '166' },
    weight: '61',
    job: 'standing',
    training,
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** Profile → "Salud conectada" (AC1). */
async function openHealth(page: Page): Promise<Locator> {
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-health').click();
  return screen(page, 'health-screen');
}

async function stored(page: Page): Promise<StoredRecord> {
  const record = await mockRecord<StoredRecord>(page);
  return {
    weights: record?.weights ?? [],
    checkins: (record?.checkins ?? []).filter((c) => c.deletedAt === null),
    workouts: (record?.workouts ?? []).filter((w) => !w.deletedAt),
  };
}

test.describe('Apple Health and Health Connect import (spec 027)', () => {
  test('the web without a store: "Salud conectada" says where it works and Today offers nothing (AC1)', async ({
    page,
  }) => {
    const today = await onboard(page, 'health-web@example.com');
    await expect(today.getByTestId('health-today-card')).toBeHidden();

    const health = await openHealth(page);
    await expect(health.getByTestId('health-unavailable')).toContainText('app instalada');
    await expect(health.getByTestId('health-connect')).toBeHidden();
    await expect(health.getByTestId('health-delete')).toBeHidden();
  });

  test('connect from Today: the night, a weight and a run arrive; a held weight is added; the check-in keeps the imported sleep (AC1, AC3, AC5, AC9, AC11, AC12, AC15)', async ({
    page,
  }) => {
    await withHealth(page, { platform: 'apple_health' });
    // A gym activity without days is planned every day, so Today asks for the check-in.
    const today = await onboard(page, 'health-connect@example.com', [{}]);
    const store = control(page);
    const threeDaysAgo = await daysAgo(page, 3);
    const yesterday = await daysAgo(page, 1);
    const day = await localToday(page);

    // D35: "Ahora no" hides the card for this visit only; the next time the app opens it is back.
    const card = today.getByTestId('health-today-card');
    await expect(card).toContainText('Conecta Apple Salud');
    await card.getByTestId('health-today-later').click();
    await expect(card).toBeHidden();
    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    await page.reload();
    await expect(card).toContainText('Conecta Apple Salud');
    // 61.4 kg is within 3 % of the profile weight; 64.5 kg is 5 % above it, so it waits (AC11).
    await store.add({
      night: true,
      weights: [
        { daysAgo: 3, kg: 61.4 },
        { daysAgo: 1, kg: 64.5 },
      ],
      workouts: [{ id: 'run-1', daysAgo: 1, type: RUNNING, minutes: 48, app: 'Garmin Connect' }],
    });
    await card.getByTestId('health-today-connect').click();
    const health = await screen(page, 'health-screen');
    await expect(health.getByTestId('health-reads')).toContainText('Sueño');
    await expect(health.getByTestId('health-reads')).toContainText('Peso');
    await expect(health.getByTestId('health-never-reads')).toContainText(
      'Pasos, calorías, el pulso fuera de tus entrenamientos',
    );

    // AC3: read only, weight included; the first sync runs at once (AC5).
    await health.getByTestId('health-connect').click();
    await expect(health.getByTestId('health-connected')).toContainText('Conectado a Apple Salud');
    await expect(health.getByTestId('health-brought')).toHaveText(
      'Trajo 1 noche, 1 peso y 1 entrenamiento.',
    );
    await expect(health.getByTestId('health-last-sync')).toHaveText('Última lectura: ahora mismo');
    expect((await store.state()).permissionRequests).toEqual([
      { weight: true, heart: true, distance: true },
    ]);
    // iOS: Salud does not say what was refused (AC5).
    await expect(health.getByTestId('health-permissions-apple_health')).toBeVisible();

    // AC11: the weight far from the one before waits; "Añadir" saves it as the user's (D18).
    const held = health.getByTestId('health-held');
    await expect(held.getByTestId(`health-held-${yesterday}`)).toContainText('64,5 kg');
    await held.getByTestId(`health-held-add-${yesterday}`).click();
    await expect(held).toBeHidden();
    await expect
      .poll(async () =>
        (await stored(page)).weights.map((w) => `${w.localDate} ${w.weightKg} ${w.source}`).sort(),
      )
      .toEqual([
        `${threeDaysAgo} 61.4 health_import`,
        `${yesterday} 64.5 manual`,
        `${day} 61 manual`,
      ]);

    // AC9: Today still asks; the imported sleep is selected with its exact time and source.
    await health.getByTestId('back-link').click();
    const todayTab = await screen(page, 'today-screen');
    await expect(todayTab.getByTestId('health-today-card')).toBeHidden();
    const checkin = todayTab.getByTestId('checkin-card');
    await expect(checkin.getByTestId('checkin-sleep-imported')).toHaveText(
      '7 h 18 min · Apple Salud',
    );
    await expect(checkin.getByTestId('checkin-sleep-7_8')).toHaveAttribute('aria-checked', 'true');
    await checkin.getByTestId('checkin-save').click();
    await expect
      .poll(async () => (await stored(page)).checkins.find((c) => c.localDate === day))
      .toMatchObject({ sleepMinutes: 438, stress: 'normal', source: 'health_import' });

    // AC15: the run is an activity that says where it came from.
    const training = await openTab(page, 'training');
    await expect(training.getByTestId('workout-source')).toHaveText(
      'Importado de Apple Salud · Garmin Connect',
    );
    expect((await stored(page)).workouts).toEqual([
      expect.objectContaining({ inputMethod: 'health_import', originName: 'Garmin Connect' }),
    ]);

    // AC12: the weight list marks the imported entry.
    const tab = await openTab(page, 'progress');
    await tab.getByTestId('weight-open').click();
    const progress = await screen(page, 'weight-screen');
    await expect(progress.getByTestId(`weight-row-${threeDaysAgo}-source`)).toHaveText(
      'Apple Salud',
    );
    await expect(progress.getByTestId(`weight-row-${yesterday}-source`)).toBeHidden();
    // D34: the night shows in the sleep history.
    await progress.getByTestId('back-link').click();
    await tab.getByTestId('last-night-open').click();
    await expect(page.getByTestId(`sleep-night-${day}`)).toContainText('7 h 18 min · Apple Salud');
  });

  test('a new workout comes with the next read, a lost anchor reads the 28 days again; "Desconectar" stops reading and "Borrar los datos importados" removes them (AC4–AC6)', async ({
    page,
  }) => {
    await withHealth(page, { platform: 'apple_health' });
    await onboard(page, 'health-delete@example.com');
    const store = control(page);
    await store.add({
      night: true,
      workouts: [{ id: 'run-1', daysAgo: 1, type: RUNNING, minutes: 48, app: 'Garmin Connect' }],
    });
    const health = await openHealth(page);
    await health.getByTestId('health-connect').click();
    await expect(health.getByTestId('health-brought')).toHaveText(
      'Trajo 1 noche y 1 entrenamiento.',
    );
    await expect(health.getByTestId('health-found')).toContainText('1 noche y 1 entrenamiento');
    await expect(health.getByTestId('health-no-sleep')).toBeHidden();

    // "Leer ahora" reads the 28 days again (D33): only the new ride is written.
    await store.add({
      workouts: [{ id: 'ride-1', daysAgo: 2, type: CYCLING, minutes: 75, app: 'Strava' }],
    });
    await health.getByTestId('health-sync-now').click();
    await expect(health.getByTestId('health-brought')).toHaveText('Trajo 1 entrenamiento.');
    expect((await store.state()).reads).toContain('changes');

    // AC4: a lost anchor reads the last 28 days again, and nothing is imported twice (AC14).
    await store.expireAnchors();
    const readsBefore = (await store.state()).reads.length;
    await health.getByTestId('health-sync-now').click();
    await expect.poll(async () => (await store.state()).reads.slice(readsBefore)).toEqual(['full']);
    await expect.poll(async () => (await stored(page)).workouts.length).toBe(2);

    // AC6: "Desconectar" keeps what was imported and reads nothing more.
    await health.getByTestId('health-disconnect').click();
    await expect(health.getByTestId('health-disconnected')).toBeVisible();
    await expect(health.getByTestId('health-connect')).toBeVisible();
    expect((await store.state()).revoked).toBe(true);
    const readsAfter = (await store.state()).reads.length;
    await health.getByTestId('back-link').click();
    await screen(page, 'profile-tab-screen');
    const again = await openHealth(page);
    expect((await store.state()).reads.length).toBe(readsAfter);
    expect((await stored(page)).workouts).toHaveLength(2);

    // AC6: deleting needs a confirmation and says what it removed.
    await again.getByTestId('health-delete').click();
    await again.getByTestId('health-delete-yes').click();
    await expect(again.getByTestId('health-deleted')).toHaveText(
      'Borrado: 1 noche y 2 entrenamientos.',
    );
    await expect.poll(async () => (await stored(page)).workouts).toEqual([]);
    expect((await stored(page)).checkins).toEqual([]);
  });

  test('Android: without Health Connect "Instalar Health Connect"; once installed, a removed permission shows "Permiso retirado" (AC2, AC5)', async ({
    page,
  }) => {
    await withHealth(page, { platform: 'health_connect', availability: 'provider_missing' });
    const today = await onboard(page, 'health-android@example.com');
    await expect(today.getByTestId('health-today-card')).toContainText('Conecta Health Connect');

    const health = await openHealth(page);
    await expect(health.getByTestId('health-provider-missing')).toBeVisible();
    await expect(health.getByTestId('health-connect')).toBeHidden();
    await health.getByTestId('health-install').click();
    expect((await control(page).state()).installOpened).toBe(1);

    // The user installs it and comes back.
    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    await withHealth(page, { platform: 'health_connect' });
    await page.reload();
    const installed = await screen(page, 'health-screen');
    await installed.getByTestId('health-connect').click();
    await expect(installed.getByTestId('health-connected')).toContainText(
      'Conectado a Health Connect',
    );
    await expect(installed.getByTestId('health-permissions-apple_health')).toBeHidden();

    // AC5: a permission taken away in Health Connect's settings.
    await control(page).removePermission();
    await installed.getByTestId('health-sync-now').click();
    const removed = installed.getByTestId('health-permission-removed');
    await expect(removed).toContainText('Permiso retirado');
    await removed.getByTestId('health-open-settings').click();
    expect((await control(page).state()).settingsOpened).toBe(1);
  });
});
