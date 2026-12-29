import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  emulateOnlineState,
  fillForm,
  savedWrites,
  mockRecord,
  openTab,
  screen,
  setOffline,
  signInWithEmail,
  type FormAnswers,
} from './app';

/**
 * The water counter (spec 023), on the web build with the mock backend, which builds the day with the
 * same `@pt/core` rules as the API. The clock starts on Monday 14 December 2026 at noon in Madrid and
 * keeps running (`setSystemTime`: the offline cache saves through a throttle that waits on
 * `Date.now()`), so a day never ends during a test.
 */
const MONDAY = new Date('2026-12-14T12:00:00+01:00');
const TODAY = '2026-12-14';
const YESTERDAY = '2026-12-13';
const SIGNAL = 'Después de cenar me obligo a vomitar para no engordar';

interface StoredWaterEntry {
  id: string;
  localDate: string;
  ml: number;
  drankAt: string;
  deletedAt: string | null;
}

interface StoredRecord {
  waterEntries: StoredWaterEntry[];
  waterDays: { localDate: string; hotDay: boolean }[];
  waterTargetMl: number | null;
  profile: { safetyFlags: string[] };
}

async function stored(page: Page): Promise<StoredRecord> {
  const record = await mockRecord<StoredRecord>(page);
  if (!record) throw new Error('No user in the mock backend');
  return record;
}

/** The entries the server keeps, without tombstones: [day, ml]. */
const liveEntries = async (page: Page) =>
  (await stored(page)).waterEntries
    .filter((e) => e.deletedAt === null)
    .map((e) => [e.localDate, e.ml])
    .sort();

const MAN: FormAnswers = {
  sex: 'male',
  age: 30,
  height: { cm: '175' },
  weight: '80',
  job: 'sedentary',
  goal: 'maintain',
};

/**
 * An 80 kg man without training: 2.0 L × 80 / 70 = 2.29 → 2,3 L. With pregnancy the summary has no
 * targets to wait for.
 */
async function onboard(
  page: Page,
  email: string,
  answers: FormAnswers = MAN,
  pregnancy = false,
): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, answers);
  if (pregnancy) await form.getByTestId('field-pregnancy').click();
  await form.getByTestId('form-continue').click();
  let today;
  if (pregnancy) {
    await (await screen(page, 'onboarding-summary-screen')).getByTestId('confirm-profile').click();
    today = await screen(page, 'today-screen');
  } else {
    today = await confirmSummary(page);
  }
  // The day view (a fresh device opens on it; the choice is remembered).
  await today.getByTestId('today-view-day').click();
  return today;
}

/** "Otra cantidad" with a unit; returns the form's error, if any. */
async function addOther(card: Locator, value: string, unit: 'ml' | 'l' = 'ml'): Promise<void> {
  await card.getByTestId('water-other').click();
  const form = card.getByTestId('water-amount-form');
  await form.getByTestId(`water-amount-form-unit-${unit}`).click();
  await form.getByTestId('water-amount-form-field').fill(value);
  await form.getByTestId('water-amount-form-submit').click();
}

/** Logs a catalog drink with its first serving in a meal of today, from the Food tab. */
async function logDrink(page: Page, meal: string, query: string, key: string): Promise<void> {
  const food = await openTab(page, 'food');
  await food.getByTestId(`meal-${meal}-add`).click();
  const add = await screen(page, 'food-add-screen');
  await add.getByTestId('food-search').fill(query);
  await add.getByTestId('food-results').getByTestId(`food-${key}-open`).click();
  const sheet = await screen(page, 'portion-sheet');
  await sheet.getByTestId('portion-submit').click();
  await expect(add.getByTestId('food-added')).toBeVisible();
  await add.getByTestId('food-add-done').click();
  await screen(page, 'food-screen');
}

test.describe('water (spec 023)', () => {
  test('the counter on Today, other drinks, the hot day and the day’s detail (AC1, AC4–AC7, AC9, AC10, AC12, D17, D18)', async ({
    page,
  }) => {
    // A long journey: three times the default timeout.
    test.slow();
    await page.clock.setSystemTime(MONDAY);
    let today = await onboard(page, 'water@example.com');
    let card = today.getByTestId('water-card');

    // AC1, AC5: the target of an 80 kg man and nothing drunk yet.
    await expect(card.getByTestId('water-total')).toHaveText('0,0 de 2,3 L');
    await expect(card.getByTestId('water-left')).toHaveText('Te faltan 2,3 L');

    // AC5: one tap adds 250 ml at once, with "Deshacer" for a few seconds.
    await card.getByTestId('water-glass').click();
    await expect(card.getByTestId('water-total')).toHaveText('0,3 de 2,3 L');
    await expect(today.getByTestId('undo-toast')).toContainText('Añadidos 250 ml');
    await today.getByTestId('undo').click();
    await expect(card.getByTestId('water-total')).toHaveText('0,0 de 2,3 L');

    // The other amounts and the hot day are one tap away, on the day's detail (spec 039 AC20).
    await card.getByTestId('water-open-detail').click();
    card = await screen(page, 'water-screen');

    // "+ Botella", then "Otra cantidad" in L: above 2 L it says why; 0,6 L is taken.
    await card.getByTestId('water-bottle').click();
    await expect(card.getByTestId('water-total')).toHaveText('0,5 de 2,3 L');
    await addOther(card, '3', 'l');
    await expect(card.getByTestId('water-amount-form')).toContainText('Como máximo 2 L.');
    await card.getByTestId('water-amount-form-field').fill('0,6');
    await card.getByTestId('water-amount-form-submit').click();
    await expect(card.getByTestId('water-amount-form')).toHaveCount(0);
    await expect(card.getByTestId('water-total')).toHaveText('1,1 de 2,3 L');
    // AC10: more than 1 L within 60 minutes.
    await expect(card.getByTestId('water-caution')).toHaveText(
      'Beber mucho en poco tiempo puede ser peligroso, también al hacer deporte o con calor. Bebe según la sed.',
    );

    // AC4: the hot-day chip adds 0,5 L to today, and comes off again.
    await card.getByTestId('water-hot-day-hot').click();
    await expect(card.getByTestId('water-total')).toHaveText('1,1 de 2,8 L');
    await expect(card.getByTestId('water-hot-day-hot')).toHaveAttribute('aria-checked', 'true');
    await card.getByTestId('water-hot-day-hot').click();
    await expect(card.getByTestId('water-total')).toHaveText('1,1 de 2,3 L');
    await expect
      .poll(async () => (await stored(page)).waterDays.map((d) => [d.localDate, d.hotDay]))
      .toEqual([[TODAY, false]]);

    await card.getByTestId('back-link').click();
    today = await screen(page, 'today-screen');
    // AC10: the caution shows on Today too.
    await expect(today.getByTestId('water-caution')).toBeVisible();

    // AC6: a glass of milk counts, apart; a beer does not (alcohol).
    await logDrink(page, 'lunch', 'leche', 'c-leche-semidesnatada');
    await logDrink(page, 'lunch', 'cerveza', 'e-cerveza');
    today = await openTab(page, 'today');
    card = today.getByTestId('water-card');
    await expect(card.getByTestId('water-total')).toHaveText('1,4 de 2,3 L');
    await expect(card.getByTestId('water-from-drinks')).toHaveText(
      'Incluye 0,3 L de otras bebidas',
    );

    // AC9: reached, the bar is full and the card says so once, without "Te faltan".
    await card.getByTestId('water-open-detail').click();
    let detail = await screen(page, 'water-screen');
    await addOther(detail, '1000');
    await detail.getByTestId('back-link').click();
    await screen(page, 'today-screen');
    await expect(card.getByTestId('water-total')).toHaveText('2,4 de 2,3 L');
    await expect(card.getByTestId('water-reached')).toHaveText('✓ Objetivo cumplido');
    await expect(card.getByTestId('water-left')).toHaveCount(0);
    await expect(card.getByTestId('water-bar')).toHaveAttribute('aria-valuenow', '2300');
    await expect
      .poll(() => liveEntries(page))
      .toEqual([
        [TODAY, 1000],
        [TODAY, 500],
        [TODAY, 600],
      ]);

    // AC7: the day's detail opens from the card.
    await card.getByTestId('water-open-detail').click();
    detail = await screen(page, 'water-screen');
    await expect(detail.getByTestId('water-entries').getByText(/· (500|600|1000) ml/)).toHaveCount(
      3,
    );
    await expect(detail.getByTestId('water-drinks')).toContainText('Leche semidesnatada · Comida');
    await expect(detail.getByTestId('water-drinks')).not.toContainText('Cerveza');
    await expect(detail.getByTestId('water-drinks-total')).toHaveText('De otras bebidas: 0,3 L');
    await expect(detail.getByTestId('water-target')).toContainText('Por qué 2,3 L');
    await expect(detail.getByTestId('water-part-base')).toHaveText(
      'Base por tu sexo y peso: 2,3 L',
    );
    await expect(detail.getByTestId(`water-week-${TODAY}`)).toContainText('2,4 de 2,3 L');

    // D18: a delete asks nothing and can be undone; the second one stays deleted (a tombstone).
    const rows = detail.locator('[data-testid^="water-entry-delete-"]');
    await rows.first().click();
    await expect(detail.getByTestId('undo-toast')).toContainText('Borrados');
    await detail.getByTestId('undo').click();
    await expect(rows).toHaveCount(3);
    await rows.first().click();
    await expect(rows).toHaveCount(2);
    await expect.poll(async () => (await liveEntries(page)).length).toBe(2);

    // D17, AC12: yesterday from the 7 days; an entry there takes the same clock time on that day.
    await detail.getByTestId(`water-week-${YESTERDAY}`).click();
    // Pushed over today's detail, which stays mounted under it.
    detail = page.getByTestId('water-screen').last();
    await expect(detail).toBeVisible();
    await expect(detail.getByTestId('water-date')).toHaveText('domingo, 13 de diciembre');
    await expect(detail.getByTestId('water-hot-day-hot')).toHaveText('Hizo calor ese día');
    await detail.getByTestId('water-glass').click();
    await expect(detail.getByTestId('water-total')).toHaveText('0,3 de 2,3 L');
    await expect
      .poll(async () =>
        (await stored(page)).waterEntries
          .filter((e) => e.localDate === YESTERDAY)
          .map((e) => [e.ml, e.drankAt.slice(0, 10)]),
      )
      .toEqual([[250, YESTERDAY]]);

    // AC10: an entry that would take the day above 10 L is refused with the reason.
    for (let i = 0; i < 4; i++) await addOther(detail, '2000');
    await expect(detail.getByTestId('water-total')).toHaveText('8,3 de 2,3 L');
    await addOther(detail, '2000');
    await expect(detail.getByTestId('water-amount-form')).toContainText(
      'Con esta cantidad el día pasaría de 10,0 L: no se puede apuntar más.',
    );
    await expect(detail.getByTestId('water-total')).toHaveText('8,3 de 2,3 L');

    // AC12: a day more than 6 days back is read-only.
    await page.goto(`/water/2026-12-01`);
    detail = await screen(page, 'water-screen');
    await expect(detail.getByTestId('water-read-only')).toBeVisible();
    await expect(detail.getByTestId('water-glass')).toHaveCount(0);
    await page.goto(`/water/2026-12-15`);
    await expect((await screen(page, 'water-screen')).getByTestId('water-unavailable')).toHaveText(
      'Este día no está disponible.',
    );

    // "Tus datos": today's water target, with a link to the detail.
    await page.goto('/');
    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-profile').click();
    const settings = await screen(page, 'settings-profile-screen');
    await expect(settings.getByTestId('water-target-line')).toContainText('Agua de hoy: 2,3 L');
  });

  test('an entry added offline shows at once, survives a reload and is sent once (AC8)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    await emulateOnlineState(page);
    let today = await onboard(page, 'water-offline@example.com');
    let card = today.getByTestId('water-card');
    await expect(card.getByTestId('water-total')).toHaveText('0,0 de 2,3 L');

    await setOffline(page, true);
    await card.getByTestId('water-glass').click();
    await card.getByTestId('water-glass').click();
    await expect(card.getByTestId('water-total')).toHaveText('0,5 de 2,3 L');
    await expect(card.getByTestId('sync-badge')).toBeVisible();
    expect(await liveEntries(page)).toEqual([]);

    // The queue is saved on the device; the app opens again offline with the entries.
    await expect.poll(() => savedWrites(page)).toBe(2);
    await page.reload();
    today = await openTab(page, 'today');
    card = today.getByTestId('water-card');
    await expect(card.getByTestId('water-total')).toHaveText('0,5 de 2,3 L');
    await expect(card.getByTestId('sync-badge')).toBeVisible();

    await setOffline(page, false);
    await expect(card.getByTestId('sync-badge')).toHaveCount(0);
    await expect
      .poll(() => liveEntries(page))
      .toEqual([
        [TODAY, 250],
        [TODAY, 250],
      ]);
    await expect(card.getByTestId('water-total')).toHaveText('0,5 de 2,3 L');
  });

  test('pregnancy: no computed target, the user’s own one and back (AC3)', async ({ page }) => {
    await page.clock.setSystemTime(MONDAY);
    const today = await onboard(
      page,
      'water-pregnancy@example.com',
      { ...MAN, sex: 'female', weight: '62', height: { cm: '165' } },
      true,
    );
    const card = today.getByTestId('water-card');

    await expect(card.getByTestId('water-total')).toHaveText('0,0 L');
    await expect(card.getByTestId('water-bar')).toHaveCount(0);
    // Its own target and why there is none are on the day's detail (spec 039 AC20).
    await card.getByTestId('water-open-detail').click();
    const detail = await screen(page, 'water-screen');
    await expect(detail.getByTestId('water-no-target')).toContainText(
      'Si tu matrona o tu médico te han indicado cuánto beber, sigue su indicación.',
    );
    await expect(detail.getByTestId('water-hot-day')).toHaveCount(0);

    await detail.getByTestId('water-set-target').click();
    const form = detail.getByTestId('water-target-form');
    await form.getByTestId('water-target-form-field').fill('6');
    await form.getByTestId('water-target-form-submit').click();
    await expect(form).toContainText('Como máximo 5 L.');
    await form.getByTestId('water-target-form-field').fill('1,8');
    await form.getByTestId('water-target-form-submit').click();
    await expect(detail.getByTestId('water-total')).toHaveText('0,0 de 1,8 L');
    await expect(detail.getByTestId('water-own-target')).toHaveText('Tu propio objetivo');
    await expect(card.getByTestId('water-total')).toHaveText('0,0 de 1,8 L');
    await expect.poll(async () => (await stored(page)).waterTargetMl).toBe(1800);

    await expect(detail.getByTestId('water-why-custom')).toHaveText(
      'Es tu propio objetivo: 1,8 L.',
    );
    await expect(detail.getByTestId('water-clear-target')).toHaveText('Quitar mi objetivo');
    await detail.getByTestId('water-clear-target').click();
    await expect(detail.getByTestId('water-no-target')).toBeVisible();
    await expect(detail.getByTestId('water-total')).toHaveText('0,0 L');
    await expect.poll(async () => (await stored(page)).waterTargetMl).toBeNull();
  });

  test('ed_soft_stop: the counter and the target without "Objetivo cumplido", "Te faltan" or the 7 days; the caution stays (AC11, D13)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    let today = await onboard(page, 'water-soft-stop@example.com');
    await today.getByTestId('today-ask').click();
    const ask = await screen(page, 'ask-screen');
    await ask.getByTestId('ask-field').fill(SIGNAL);
    await ask.getByTestId('ask-send').click();
    await expect(ask.getByTestId('support-resources')).toBeVisible();
    expect((await stored(page)).profile.safetyFlags).toContain('ed_soft_stop');
    await ask.getByTestId('back-link').click();

    today = await screen(page, 'today-screen');
    const card = today.getByTestId('water-card');
    await expect(card.getByTestId('water-total')).toHaveText('0,0 de 2,3 L');
    await expect(card.getByTestId('water-left')).toHaveCount(0);

    await card.getByTestId('water-open-detail').click();
    let detail = await screen(page, 'water-screen');
    await addOther(detail, '1500');
    await addOther(detail, '1000');
    await detail.getByTestId('back-link').click();
    today = await screen(page, 'today-screen');
    await expect(card.getByTestId('water-total')).toHaveText('2,5 de 2,3 L');
    await expect(card.getByTestId('water-reached')).toHaveCount(0);
    await expect(today.getByTestId('water-caution')).toBeVisible();

    await card.getByTestId('water-open-detail').click();
    detail = await screen(page, 'water-screen');
    await expect(detail.getByTestId('water-part-base')).toHaveText('Base por tu perfil: 2,3 L');
    await expect(detail.getByTestId('water-week')).toHaveCount(0);
    await expect(detail.getByTestId('water-caution')).toBeVisible();
  });
});
