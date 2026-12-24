import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  hasSavedAccount,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
} from './app';

/**
 * The notices (spec 034) with the scripted phone of the web mock build (`lib/notifications/
 * fakeSource.ts`): `__ptNotificationsFake` is set before the app starts and `__ptNotifications` plays the
 * system and the user's taps. Tuesday 24 November 2026 at noon, unless a journey moves the clock.
 */
const TUESDAY = new Date('2026-11-24T12:00:00+01:00');
const TODAY = '2026-11-24';
const DAY = 24 * 3_600_000;
const SIGNAL = 'Después de cenar me obligo a vomitar para no engordar';
/** Must match `MOCK_PLAN_KEY` in packages/api-client/src/mock/ai-jobs.ts. */
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';
const UNKNOWN = '00000000-0000-4000-8000-000000000009';

interface Phone {
  requests: number;
  scheduled: { title: string; body: string; at: number; target: { kind: string } }[];
  settingsOpened: number;
  tokenDropped: boolean;
  setPermission: (permission: string) => void;
  open: (data: unknown) => void;
  receive: (data: unknown) => boolean;
}
type Globals = { __ptNotificationsFake?: unknown; __ptNotifications: Phone };

interface StoredRecord {
  profile: { safetyFlags: string[] };
  pushDevices: { proposal: boolean; ready: boolean; timeZone: string; locale: string }[];
}

/** Scripts the phone from the next navigation on; a later call replaces it. */
const setPhone = (page: Page, config: object) =>
  page.addInitScript((c) => {
    (globalThis as unknown as Globals).__ptNotificationsFake = c;
  }, config);

const phone = (page: Page) =>
  page.evaluate(() => {
    const { requests, settingsOpened, tokenDropped } = (globalThis as unknown as Globals)
      .__ptNotifications;
    return { requests, settingsOpened, tokenDropped };
  });

/** What is scheduled, as "kind day time", in the phone's zone. */
const scheduled = (page: Page) =>
  page.evaluate(() =>
    (globalThis as unknown as Globals).__ptNotifications.scheduled.map(({ target, at }) => {
      const d = new Date(at);
      return `${target.kind} ${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    }),
  );

const tap = (page: Page, target: object) =>
  page.evaluate(
    (t) => (globalThis as unknown as Globals).__ptNotifications.open({ target: t }),
    target,
  );

const receive = (page: Page, target: object) =>
  page.evaluate(
    (t) => (globalThis as unknown as Globals).__ptNotifications.receive({ target: t }),
    target,
  );

/** The user changes the permission in the phone's settings and comes back to the app. */
const changePermission = (page: Page, permission: string) =>
  page.evaluate((p) => {
    (globalThis as unknown as Globals).__ptNotifications.setPermission(p);
    (globalThis as unknown as { document: EventTarget }).document.dispatchEvent(
      new Event('visibilitychange'),
    );
  }, permission);

async function onboard(page: Page, email: string): Promise<Locator> {
  await page.clock.setSystemTime(TUESDAY);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 34,
    height: { cm: '166' },
    weight: '64',
    job: 'sedentary',
    training: [{ kind: 'sport', name: 'Fútbol', timesPerWeek: 1, minutes: 90 }],
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  const today = await confirmSummary(page);
  await expect.poll(() => hasSavedAccount(page)).toBe(true);
  return today;
}

async function openSettings(page: Page): Promise<Locator> {
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-notifications').click();
  return screen(page, 'notifications-screen');
}

/** Football today at `minute`, planned from the day screen. */
async function planFootball(page: Page, minute: number): Promise<void> {
  await tap(page, { kind: 'session', date: TODAY });
  const day = await screen(page, 'day-screen');
  await day.getByTestId('day-plan-workout').click();
  const sheet = await screen(page, 'plan-workout-sheet');
  await sheet.getByTestId('plan-workout-what-activity').click();
  await sheet.getByTestId('plan-workout-activity-p:Fútbol').click();
  await sheet.getByTestId('plan-workout-time-value').selectOption(String(minute));
  await sheet.getByTestId('plan-workout-save').click();
  await screen(page, 'day-screen');
}

test.describe('notifications (spec 034)', () => {
  test('the recommended ones ask once; the reminders follow the plan, the times, the quiet hours and the permission, also offline (AC1–AC3, AC5–AC7, AC15)', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await emulateOnlineState(page);
    await setPhone(page, {});
    await onboard(page, 'avisos@example.com');
    expect((await phone(page)).requests).toBe(0);

    let settings = await openSettings(page);
    for (const kind of ['review', 'session', 'checkin']) {
      await expect(settings.getByTestId(`notifications-${kind}-switch`)).toHaveAttribute(
        'aria-checked',
        'false',
      );
    }
    // Neither a linked professional nor premium AI.
    await expect(settings.getByTestId('notifications-proposal')).toHaveCount(0);
    await expect(settings.getByTestId('notifications-ready')).toHaveCount(0);

    await settings.getByTestId('notifications-recommended').click();
    await expect(settings.getByTestId('notifications-review-switch')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(settings.getByTestId('notifications-checkin-switch')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(settings.getByTestId('notifications-recommended')).toHaveCount(0);
    expect((await phone(page)).requests).toBe(1);
    // Three weeks after the onboarding is Tuesday 15 December: the first review is on Monday 21.
    const review = 'review 21/12 9:00';
    await expect.poll(() => scheduled(page)).toEqual([review]);

    // A planned session: an hour before, with its time and nothing else.
    await planFootball(page, 19 * 60);
    await expect.poll(() => scheduled(page)).toEqual(['session 24/11 18:00', review]);
    const [first] = await page.evaluate(
      () => (globalThis as unknown as Globals).__ptNotifications.scheduled,
    );
    expect(first?.body).toBe('Hoy tienes un entreno a las 19:00.');
    // On screen it is a banner, but not over its own screen.
    expect(await receive(page, { kind: 'session', date: TODAY })).toBe(false);
    expect(await receive(page, { kind: 'review' })).toBe(true);
    expect(await receive(page, { kind: 'ready', id: UNKNOWN })).toBe(false);

    // Offline: the settings and the plan are on the phone.
    await page.goBack();
    settings = await screen(page, 'notifications-screen');
    await setOffline(page, true);
    await settings.getByTestId('notifications-lead-120').click();
    await expect.poll(() => scheduled(page)).toEqual(['session 24/11 17:00', review]);
    await setOffline(page, false);

    // Inside the quiet hours there is no notice, and the screen says so.
    await settings.getByTestId('notifications-review-time-value').selectOption(String(23 * 60));
    await expect(settings.getByTestId('notifications-review-quiet')).toBeVisible();
    await expect.poll(() => scheduled(page)).toEqual(['session 24/11 17:00']);
    await settings.getByTestId('notifications-quiet-switch').click();
    await expect.poll(() => scheduled(page)).toEqual(['session 24/11 17:00', 'review 21/12 23:00']);

    // AC3: the permission goes in the phone's settings.
    await changePermission(page, 'denied');
    await expect(settings.getByTestId('notifications-refused')).toBeVisible();
    await expect(settings.getByTestId('notifications-review')).toContainText('En pausa');
    await expect.poll(() => scheduled(page)).toEqual([]);
    await settings.getByTestId('notifications-open-settings').click();
    expect((await phone(page)).settingsOpened).toBe(1);
    await changePermission(page, 'granted');
    await expect(settings.getByTestId('notifications-refused')).toHaveCount(0);
    await expect.poll(async () => (await scheduled(page)).length).toBe(2);

    // Done: no reminder left for it.
    await tap(page, { kind: 'session', date: TODAY });
    const day = await screen(page, 'day-screen');
    await day.getByTestId('planned-session-done').click();
    await (await screen(page, 'activity-sheet')).getByTestId('activity-save').click();
    await expect.poll(() => scheduled(page)).toEqual(['review 21/12 23:00']);
  });

  test('the check-in reminder leaves the days answered; an eating-disorder signal cancels everything at once and hides the kinds (AC6, AC16)', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await setPhone(page, {});
    await onboard(page, 'avisos-seguridad@example.com');
    const settings = await openSettings(page);
    await settings.getByTestId('notifications-checkin-switch').click();
    await settings.getByTestId('notifications-checkin-time-value').selectOption(String(13 * 60));
    // Seven days, today included.
    await expect.poll(async () => (await scheduled(page)).length).toBe(7);
    expect((await scheduled(page))[0]).toBe('checkin 24/11 13:00');

    await tap(page, { kind: 'checkin', date: TODAY });
    const checkin = await screen(page, 'checkin-screen');
    await checkin.getByTestId('checkin-sleep-5_6').click();
    await checkin.getByTestId('checkin-stress-high').click();
    await checkin.getByTestId('checkin-save').click();
    await expect.poll(async () => (await scheduled(page))[0]).toBe('checkin 25/11 13:00');

    await screen(page, 'notifications-screen');
    await page.goBack();
    const today = await openTab(page, 'today');
    await today.getByTestId('today-ask').click();
    const ask = await screen(page, 'ask-screen');
    await ask.getByTestId('ask-field').fill(SIGNAL);
    await ask.getByTestId('ask-send').click();
    await expect(ask.getByTestId('ask-soft-stop-undo')).toBeVisible();
    await expect.poll(() => scheduled(page)).toEqual([]);

    // Lifting the flag brings the settings back.
    await ask.getByTestId('ask-soft-stop-undo').click();
    await (await screen(page, 'numbers-screen')).getByTestId('numbers-confirm').click();
    await expect.poll(async () => (await scheduled(page)).length).toBeGreaterThan(5);
  });

  test('refused: the kind stays off with the way to allow it; the card shows on the third day and "Ahora no" ends it (AC2, AC4)', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    let today: Locator;
    await setPhone(page, { allows: false });
    await onboard(page, 'avisos-no@example.com');
    const settings = await openSettings(page);
    await settings.getByTestId('notifications-session-switch').click();
    await expect(settings.getByTestId('notifications-refused')).toBeVisible();
    await expect(settings.getByTestId('notifications-session-switch')).toHaveAttribute(
      'aria-checked',
      'false',
    );

    for (const day of [1, 2]) {
      await page.goto('/');
      today = await screen(page, 'today-screen');
      await expect(today.getByTestId('today-workout')).toBeVisible();
      await expect(today.getByTestId('notifications-card')).toHaveCount(0);
      await page.clock.setSystemTime(new Date(TUESDAY.getTime() + day * DAY));
    }
    await page.goto('/');
    today = await screen(page, 'today-screen');
    await expect(today.getByTestId('notifications-card')).toContainText('¿Quieres que te avise?');
    await today.getByTestId('notifications-card-later').click();
    await expect(today.getByTestId('notifications-card')).toHaveCount(0);
    await page.goto('/');
    today = await screen(page, 'today-screen');
    await expect(today.getByTestId('today-workout')).toBeVisible();
    await expect(today.getByTestId('notifications-card')).toHaveCount(0);
    expect((await phone(page)).requests).toBe(0);
  });

  test('premium: the phone is registered and taken off on sign-out; a notice that started the app opens once after signing in, and an unknown one opens Today (AC9, AC14, AC17)', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await setPhone(page, {});
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
      MOCK_PLAN_KEY,
      JSON.stringify({ plan: 'beta_premium' }),
    ] as const);
    await onboard(page, 'avisos-ia@example.com');
    const settings = await openSettings(page);
    await settings.getByTestId('notifications-ready-switch').click();
    const devices = async () => (await mockRecord<StoredRecord>(page))?.pushDevices ?? [];
    await expect.poll(devices).toHaveLength(1);
    expect((await devices())[0]).toMatchObject({
      ready: true,
      proposal: false,
      locale: 'es',
      timeZone: 'Europe/Madrid',
    });

    // Not this account's: Today.
    await tap(page, { kind: 'ready', id: UNKNOWN });
    await screen(page, 'today-screen');
    await expect(page.getByTestId('notifications-screen')).toHaveCount(0);

    const profile = await openTab(page, 'profile');
    await profile.getByTestId('sign-out').click();
    await screen(page, 'sign-in-screen');
    expect(await devices()).toEqual([]);
    expect(await scheduled(page)).toEqual([]);
    expect((await phone(page)).tokenDropped).toBe(false);

    // A tap starts the app signed out: the screen waits for the sign-in.
    await setPhone(page, { permission: 'granted', openedWith: { target: { kind: 'review' } } });
    await page.goto('/');
    await screen(page, 'sign-in-screen');
    await signInWithEmail(page, 'avisos-ia@example.com');
    await screen(page, 'review-screen');
    await page.goBack();
    await screen(page, 'today-screen');
  });

  test('the web says that notices work on the phone and asks nothing (AC18)', async ({ page }) => {
    await onboard(page, 'avisos-web@example.com');
    const settings = await openSettings(page);
    await expect(settings.getByTestId('notifications-unavailable')).toHaveText(
      'Los avisos funcionan en la app del móvil.',
    );
    await expect(settings.getByRole('checkbox')).toHaveCount(0);
  });
});
