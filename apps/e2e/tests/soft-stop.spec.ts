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
 * The way out of the numbers-hidden mode (spec 017), on the web build with the mock backend, which
 * records the raises and lifts and checks the windows with the same `@pt/core` rules as the API. The
 * clock starts on Monday 30 November 2026 at noon in Madrid and keeps running (`setSystemTime`: the
 * offline cache saves through a throttle that waits on `Date.now()`); a jump forward and a reload
 * move both the app and the mock server by days.
 */
const MONDAY = new Date('2026-11-30T12:00:00+01:00');
const DAY = 24 * 3_600_000;
const SIGNAL = 'Después de cenar me obligo a vomitar para no engordar';

interface StoredRecord {
  profile: { safetyFlags: string[]; goal: string; requestedGoal: string };
  safetyEvents: { flag: string; action: string; source: string; createdAt: string }[];
}

async function stored(page: Page): Promise<StoredRecord> {
  const record = await mockRecord<StoredRecord>(page);
  if (!record) throw new Error('No user in the mock backend');
  return record;
}

const events = async (page: Page) =>
  (await stored(page)).safetyEvents.map((e) => `${e.action}:${e.source}`);

/** Onboarding with a loss goal: the raise turns it into maintenance. */
async function onboard(page: Page, email: string): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 34,
    height: { cm: '166' },
    weight: '68',
    job: 'sedentary',
    goal: 'lose',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

async function openAsk(page: Page): Promise<Locator> {
  const today = await openTab(page, 'today');
  await today.getByTestId('today-ask').click();
  return screen(page, 'ask-screen');
}

/** Sends a question and waits for its reply; returns its entry. */
async function askTyped(ask: Locator, question: string): Promise<Locator> {
  const entries = ask.locator('[data-testid^="ask-entry-"]');
  const before = await entries.count();
  await ask.getByTestId('ask-field').fill(question);
  await ask.getByTestId('ask-send').click();
  await expect(entries).toHaveCount(before + 1);
  const entry = entries.last();
  await expect(entry.getByTestId('ask-sending')).toBeHidden();
  return entry;
}

async function openAboutMe(page: Page): Promise<Locator> {
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-about-me').click();
  return screen(page, 'about-me-screen');
}

/** Moves the clock of the app and of the mock server, then starts the app again on Today. */
async function jumpTo(page: Page, at: Date): Promise<void> {
  await page.clock.setSystemTime(at);
  await page.goto('/');
  await screen(page, 'today-screen');
}

test.describe('the way out of the numbers-hidden mode (spec 017)', () => {
  test('a misread sentence: "No me refería a eso" under the reply, the confirmation, the numbers back; a second signal has no undo and shows the date (AC1, AC3, AC5, AC6, AC8, AC9)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'soft-undo@example.com');
    let ask = await openAsk(page);

    // AC1, AC3: the raise is recorded and the quiet undo sits under the support resources.
    let entry = await askTyped(ask, SIGNAL);
    const support = entry.getByTestId('ask-reply-support');
    await expect(support.getByTestId('support-resources')).toBeVisible();
    await expect(support.getByTestId('ask-soft-stop-undo')).toHaveText('No me refería a eso');
    expect((await stored(page)).profile.safetyFlags).toContain('ed_soft_stop');
    expect(await events(page)).toEqual(['raised:assistant']);

    // AC5: support first, then what comes back, what stays and the professional line, in this order.
    await support.getByTestId('ask-soft-stop-undo').click();
    const numbers = await screen(page, 'numbers-screen');
    await expect(numbers.getByRole('heading')).toHaveText('No me refería a eso');
    await expect(numbers.getByTestId('numbers-support')).toContainText('024');
    await expect(numbers.getByTestId('numbers-support')).toContainText('112');
    await expect(numbers.getByTestId('numbers-comes-back')).toContainText(
      'Las cifras de calorías, macros y peso, la revisión semanal, la racha y las notas del día.',
    );
    await expect(numbers.getByTestId('numbers-stays')).toContainText(
      'Tu objetivo se queda en mantener tu peso, sin déficit.',
    );
    await expect(numbers.getByTestId('numbers-not-professional')).toHaveText(
      'La app no sustituye a un profesional.',
    );
    const order = await numbers
      .locator('[data-testid^="numbers-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(order).toEqual([
      'numbers-support',
      'numbers-comes-back',
      'numbers-stays',
      'numbers-not-professional',
      'numbers-confirm',
      'numbers-cancel',
    ]);
    // Nothing changes until the button.
    expect((await stored(page)).profile.safetyFlags).toContain('ed_soft_stop');

    // AC6: lifted, maintenance kept, the lift recorded.
    await numbers.getByTestId('numbers-confirm').click();
    await expect(numbers.getByTestId('numbers-done')).toHaveText(
      'Ya vuelves a ver tus cifras. Tu objetivo se queda en mantener tu peso.',
    );
    const lifted = await stored(page);
    expect(lifted.profile.safetyFlags).not.toContain('ed_soft_stop');
    expect(lifted.profile).toMatchObject({ goal: 'maintain', requestedGoal: 'maintain' });
    expect(await events(page)).toEqual(['raised:assistant', 'lifted:undo']);

    // AC8: Today has its numbers again ("¿Por qué este objetivo?" comes back).
    await numbers.getByTestId('numbers-to-today').click();
    await screen(page, 'today-screen');
    const food = await openTab(page, 'food');
    await expect(food.getByTestId('ask-targets-link')).toBeVisible();
    await openTab(page, 'today');

    // AC9: a new signal raises it again, with no undo this time.
    ask = await openAsk(page);
    await expect(ask.getByTestId('ask-soft-stop-undo')).toHaveCount(0);
    entry = await askTyped(ask, 'Tomo laxantes para adelgazar');
    await expect(entry.getByTestId('ask-reply-support')).toBeVisible();
    await expect(ask.getByTestId('ask-soft-stop-undo')).toHaveCount(0);
    expect(await events(page)).toEqual(['raised:assistant', 'lifted:undo', 'raised:assistant']);

    // AC4: "Lo que sé de ti" says when the lift opens, 7 days after this raise, with no button.
    await ask.getByTestId('back-link').click();
    const about = await openAboutMe(page);
    await expect(about.getByTestId('about-softStop-value')).toHaveText(
      'Ocultamos las cifras y no aplicamos ningún déficit.',
    );
    await expect(about.getByTestId('about-soft-stop-from')).toContainText(
      'Desde el lunes, 7 de diciembre a las 12:',
    );
    await expect(about.getByTestId('about-soft-stop-undo')).toHaveCount(0);
    await expect(about.getByTestId('about-soft-stop-lift')).toHaveCount(0);
    // The flag is not among what the form changes.
    await expect(about.getByTestId('about-conditions-value')).toHaveText('Ninguno');
  });

  test('after 7 days: the date before, a closed undo, then "Volver a ver las cifras", disabled offline (AC2, AC4, AC5, AC7, AC8)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'soft-lift@example.com');
    const ask = await openAsk(page);
    await askTyped(ask, SIGNAL);
    await expect(ask.getByTestId('ask-soft-stop-undo')).toBeVisible();

    // Two days later: the undo has closed and the lift is not open yet.
    await jumpTo(page, new Date(MONDAY.getTime() + 2 * DAY));
    let about = await openAboutMe(page);
    await expect(about.getByTestId('about-soft-stop-from')).toContainText(
      'Desde el lunes, 7 de diciembre a las 12:',
    );
    await expect(about.getByTestId('about-soft-stop-undo')).toHaveCount(0);
    // AC7: a closed path shows the status again, with no button.
    await page.goto('/settings/numbers?kind=undo');
    let numbers = await screen(page, 'numbers-screen');
    await expect(numbers.getByTestId('numbers-locked')).toContainText(
      'Desde el lunes, 7 de diciembre',
    );
    await expect(numbers.getByTestId('numbers-confirm')).toHaveCount(0);
    expect((await stored(page)).profile.safetyFlags).toContain('ed_soft_stop');

    // Seven days and an hour after the raise: "Volver a ver las cifras".
    await jumpTo(page, new Date(MONDAY.getTime() + 7 * DAY + 3_600_000));
    about = await openAboutMe(page);
    await expect(about.getByTestId('about-soft-stop-from')).toHaveCount(0);
    await about.getByTestId('about-soft-stop-lift').click();
    numbers = await screen(page, 'numbers-screen');
    await expect(numbers.getByRole('heading')).toHaveText('Volver a ver las cifras');
    await expect(numbers.getByTestId('numbers-support')).toContainText('024');

    // AC5: offline the button is disabled and nothing is queued.
    await setOffline(page, true);
    await expect(numbers.getByTestId('numbers-confirm')).toBeDisabled();
    await expect(numbers.getByTestId('numbers-offline')).toHaveText('Necesitas conexión.');
    await setOffline(page, false);
    await expect(numbers.getByTestId('numbers-offline')).toBeHidden();
    expect(await events(page)).toEqual(['raised:assistant']);

    // AC6, AC8: lifted by the user; Today has its numbers again.
    await numbers.getByTestId('numbers-confirm').click();
    await expect(numbers.getByTestId('numbers-done')).toBeVisible();
    expect((await stored(page)).profile.safetyFlags).not.toContain('ed_soft_stop');
    expect(await events(page)).toEqual(['raised:assistant', 'lifted:user']);
    await numbers.getByTestId('numbers-to-today').click();
    await screen(page, 'today-screen');
    const food = await openTab(page, 'food');
    await expect(food.getByTestId('ask-targets-link')).toBeVisible();
    await openTab(page, 'today');
  });
});
