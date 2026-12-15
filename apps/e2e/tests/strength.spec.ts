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
  type FormAnswers,
} from './app';

/**
 * Records celebrated, the percentile and the leagues (spec 024), on the web build with the mock
 * backend, which builds the standing with the same `@pt/core` rules as the API: the real references of
 * the mock catalog's lifts, and cohorts of 320 men and 180 women per anchor lift, 140 and 70 per
 * derived lift (`mock/strength.ts`). The users are 25 (the 18–29 band), so the numbers below do not
 * depend on the day the tests run.
 */
const MAN: FormAnswers = {
  sex: 'male',
  age: 25,
  height: { cm: '175' },
  weight: '80',
  job: 'sedentary',
  goal: 'maintain',
};
const WOMAN: FormAnswers = { ...MAN, sex: 'female', height: { cm: '165' }, weight: '60' };

interface StoredRecord {
  strengthComparison: { enabled: boolean; group: string | null };
  workouts: { deleted: boolean }[];
}

async function stored(page: Page): Promise<StoredRecord> {
  const record = await mockRecord<StoredRecord>(page);
  if (!record) throw new Error('No user in the mock backend');
  return record;
}

async function onboard(page: Page, email: string, answers: FormAnswers): Promise<void> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, answers);
  await form.getByTestId('form-continue').click();
  await confirmSummary(page);
}

/** The screens these tests open over the tabs, top of the stack first. */
const STACKED = ['exercise-screen', 'library-screen', 'leagues-screen', 'settings-privacy-screen'];

/** A tab, after going back from the screens over the tabs (they hide the tab bar). */
async function tab(page: Page, name: Parameters<typeof openTab>[1]): Promise<Locator> {
  for (const id of STACKED) {
    const stacked = page.getByTestId(id);
    if (!(await stacked.isVisible())) continue;
    await stacked.getByTestId('back-link').click();
    await expect(stacked).toBeHidden();
  }
  return openTab(page, name);
}

/** Several exercises in one visit to the picker. */
async function addExercises(page: Page, picks: [query: string, key: string][]): Promise<Locator> {
  await (await screen(page, 'session-screen')).getByTestId('session-add-exercise').click();
  const picker = await screen(page, 'exercise-picker');
  for (const [query, key] of picks) {
    await picker.getByTestId('picker-search').fill(query);
    await picker.getByTestId(`exercise-option-${key}`).click();
  }
  await picker.getByTestId('picker-add').click();
  return screen(page, 'session-screen');
}

/** A weight-and-reps set typed, then ✓. */
async function logSet(session: Locator, exercise: number, set: number, kg: string, reps: string) {
  const row = `exercise-${exercise}-set-${set}`;
  await session.getByTestId(`${row}-weight`).fill(kg);
  await session.getByTestId(`${row}-reps`).fill(reps);
  await session.getByTestId(`${row}-complete`).click();
  await expect(session.getByTestId(`${row}-complete`)).toHaveAttribute('aria-checked', 'true');
}

/** "Terminar" → "Guardar"; back on the Training tab. */
async function finish(page: Page): Promise<Locator> {
  await (await screen(page, 'session-screen')).getByTestId('session-finish').click();
  const sheet = await screen(page, 'finish-sheet');
  await sheet.getByTestId('finish-save').click();
  return screen(page, 'training-screen');
}

/** A live session of the bench press with one set, saved: the lift's first session. */
async function firstBenchSession(page: Page, kg: string, reps: string): Promise<Locator> {
  const training = await tab(page, 'training');
  await training.getByTestId('training-start').click();
  const session = await addExercises(page, [['banca', 'press-banca']]);
  await logSet(session, 0, 0, kg, reps);
  // Never done before: a first set is never celebrated (AC2).
  await expect(page.getByTestId('record-celebration')).toBeHidden();
  return finish(page);
}

/** "Registrar entreno pasado" (an hour ago) with one set of each exercise, saved. */
async function pastSession(
  page: Page,
  sets: [query: string, key: string, kg: string, reps: string][],
): Promise<Locator> {
  const training = await tab(page, 'training');
  await training.getByTestId('training-log-past').click();
  await screen(page, 'session-screen');
  const session = await addExercises(
    page,
    sets.map(([query, key]) => [query, key]),
  );
  for (const [i, [, , kg, reps]] of sets.entries()) await logSet(session, i, 0, kg, reps);
  return finish(page);
}

/** The exercise screen from the library. */
async function openExercise(page: Page, query: string, key: string): Promise<Locator> {
  const training = await tab(page, 'training');
  await training.getByTestId('training-library').click();
  const library = await screen(page, 'library-screen');
  await library.getByTestId('library-search').fill(query);
  await library.getByTestId(`exercise-option-${key}`).click();
  return screen(page, 'exercise-screen');
}

test.describe('records, percentile and leagues (spec 024)', () => {
  test('a record in the live session is celebrated with the percentile and the league rise; "Tu posición" and "Ligas" (AC1–AC3, AC10–AC12)', async ({
    page,
  }) => {
    test.slow();
    await onboard(page, 'strength-live@example.com', MAN);

    // AC12: no lift yet.
    let training = await tab(page, 'training');
    await expect(training.getByTestId('league-row-hint')).toHaveText(
      'Registra un ejercicio básico (press de banca, sentadilla…) para conocer tu liga',
    );

    // 60 kg × 8: an estimated 1RM of 76 kg, 0.95 × 80 kg, 33 % of the men: Plata.
    training = await firstBenchSession(page, '60', '8');
    await expect(training.getByTestId('league-row-badge')).toHaveText('★ Plata');

    // "Repetir": the first set ties (nothing), the second beats both bests.
    await training.getByTestId('training-repeat-0').click();
    const session = await screen(page, 'session-screen');
    await session.getByTestId('exercise-0-set-0-complete').click();
    await expect(page.getByTestId('record-celebration')).toBeHidden();
    await session.getByTestId('exercise-0-add-set').click();
    await logSet(session, 0, 1, '70', '8');

    // AC1, AC3: the record and the old value; 88.5 kg is 1.11 × 80 kg, 56 %: Oro, lift and "Tu liga".
    const celebration = page.getByTestId('record-celebration');
    await expect(celebration).toBeVisible();
    await expect(celebration).toContainText('¡Nuevo récord!');
    await expect(celebration.getByTestId('record-celebration-record-0')).toHaveText(
      'Press de banca: 70 kg · antes 60 kg',
    );
    await expect(celebration.getByTestId('record-celebration-record-1')).toHaveText(
      '1RM estimado: 88,5 kg · antes 76 kg',
    );
    await expect(celebration.getByTestId('record-celebration-percentile')).toHaveText(
      'Ahora superas al 56 % de los hombres de referencia en press de banca',
    );
    await expect(celebration.getByTestId('record-celebration-rise-lift')).toHaveText(
      '¡Subes a Oro!',
    );
    await expect(celebration.getByTestId('record-celebration-rise-overall')).toContainText(
      '¡Tu liga sube a Oro!',
    );
    // The rest timer runs under it, and the set keeps its badge.
    await expect(page.getByTestId('rest-timer')).toBeVisible();
    await expect(session.getByTestId('exercise-0-set-1-record-heaviestKg')).toContainText('70 kg');
    // AC1: it closes by itself after 3 s.
    await expect(celebration).toBeHidden({ timeout: 6000 });

    // AC2: a second record of the same exercise in the session updates the badge only.
    await session.getByTestId('exercise-0-add-set').click();
    await logSet(session, 0, 2, '72,5', '8');
    await expect(session.getByTestId('exercise-0-set-2-record-heaviestKg')).toContainText(
      '72,5 kg',
    );
    await expect(celebration).toBeHidden();

    // 72.5 kg × 8: 92 kg, 1.15 × 80 kg, 61 %: Platino, on the device and then from the server.
    training = await finish(page);
    await expect(training.getByTestId('league-row-badge')).toHaveText('★ Platino');

    // AC12: "Ligas".
    await training.getByTestId('league-row').click();
    const leagues = await screen(page, 'leagues-screen');
    await expect(leagues.getByTestId('leagues-overall-badge')).toHaveText('★ Platino');
    await expect(leagues.getByTestId('leagues-overall')).toContainText(
      'La media de tus mejores ejercicios: press de banca.',
    );
    const lift = leagues.getByTestId('leagues-lifts');
    await expect(lift).toContainText('Press de banca');
    await expect(lift).toContainText('61 %');
    await expect(leagues.getByTestId('leagues-without')).toHaveCount(0);
    const thresholds = leagues.getByTestId('leagues-thresholds');
    await expect(thresholds).toContainText('Del 95 % en adelante');
    await expect(thresholds).toContainText('Del 80 al 94 %');
    await expect(thresholds).toContainText('Menos del 20 %');
    await expect(thresholds).toContainText('entrenar más días o con más volumen no las sube');

    // AC10: the lift opens "Tu posición".
    await leagues.locator('[data-testid^="league-lift-"]').first().click();
    const exercise = await screen(page, 'exercise-screen');
    const card = exercise.getByTestId('standing-card');
    await expect(card.getByTestId('standing-percentile')).toHaveText(
      'Superas al 61 % de los hombres de referencia',
    );
    await expect(card).toContainText('★ Platino');
    await expect(card.getByTestId('standing-approximate')).toHaveCount(0);
    await expect(card.getByTestId('standing-ratio')).toHaveText('1,15 × tu peso corporal');
    await expect(card.getByTestId('standing-best-set')).toContainText('72,5 kg');
    await expect(card).toContainText('1RM estimado: 92 kg · peso corporal: 80 kg');
    await card.getByTestId('standing-how').click();
    const how = card.getByTestId('standing-how-lines');
    await expect(how).toContainText('no hace falta probar tu máximo');
    await expect(how).toContainText(
      'Te comparamos con estándares de fuerza publicados y con 320 hombres de la app.',
    );
    await expect(how).toContainText('Nadie ve tus cifras ni las de otra persona');
  });

  test('a past session with records shows the toast; a derived lift is approximate and a lift without a reference has no comparison (AC4, AC9, AC10, AC12)', async ({
    page,
  }) => {
    test.slow();
    await onboard(page, 'strength-past@example.com', WOMAN);

    // A first session of each exercise: nothing to celebrate.
    let training = await pastSession(page, [
      ['banca', 'press-banca', '30', '8'],
      ['militar', 'press-militar', '20', '8'],
      ['jalon', 'jalon-pecho', '35', '10'],
    ]);
    await expect(training.getByTestId('training-history')).toBeVisible();
    // Every tab's footer has the toast: none of them.
    await expect(page.getByTestId('record-toast')).toHaveCount(0);

    // AC4: three exercises beaten, one toast that opens the first exercise.
    training = await pastSession(page, [
      ['banca', 'press-banca', '35', '8'],
      ['militar', 'press-militar', '22,5', '8'],
      ['jalon', 'jalon-pecho', '40', '10'],
    ]);
    const toast = training.getByTestId('record-toast');
    await expect(toast).toHaveText('🏆 Nuevo récord en press de banca: 35 kg y 2 más›');
    await toast.getByTestId('record-toast-open').click();
    let exercise = await screen(page, 'exercise-screen');
    await expect(exercise).toContainText('Press de banca');
    // 35 kg × 8: 44.5 kg, 0.74 × 60 kg, 70 % of the women: Platino.
    let card = exercise.getByTestId('standing-card');
    await expect(card.getByTestId('standing-percentile')).toHaveText(
      'Superas al 70 % de las mujeres de referencia',
    );
    await expect(card).toContainText('★ Platino');
    await expect(page.getByTestId('record-toast')).toHaveCount(0);

    // AC12: both compared lifts, best first, and the one without a comparison with its reason.
    training = await tab(page, 'training');
    await expect(training.getByTestId('league-row-badge')).toHaveText('★ Platino');
    await training.getByTestId('league-row').click();
    const leagues = await screen(page, 'leagues-screen');
    await expect(leagues.getByTestId('leagues-overall')).toContainText(
      'La media de tus mejores ejercicios: press de banca y press militar.',
    );
    const rows = leagues.getByTestId('leagues-lifts').locator('[data-testid^="league-lift-"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Press de banca');
    await expect(rows.nth(0)).toContainText('70 %');
    await expect(rows.nth(1)).toContainText('Press militar');
    await expect(rows.nth(1)).toContainText('67 % · aproximado');
    const without = leagues.getByTestId('leagues-without');
    await expect(without).toContainText('Jalón al pecho');
    await expect(without).toContainText('Aún no hay suficientes datos para compararte.');

    // AC10: a derived lift says "Aproximado" and where its reference comes from.
    await rows.nth(1).click();
    exercise = await screen(page, 'exercise-screen');
    card = exercise.getByTestId('standing-card');
    await expect(card.getByTestId('standing-percentile')).toHaveText(
      'Superas al 67 % de las mujeres de referencia',
    );
    await expect(card.getByTestId('standing-approximate')).toHaveText('Aproximado');
    await card.getByTestId('standing-how').click();
    const how = card.getByTestId('standing-how-lines');
    await expect(how).toContainText(
      'Es aproximado: la referencia sale de su relación con el ejercicio «Press de banca».',
    );
    await expect(how).toContainText('con 70 mujeres de la app');

    // AC9: no reference and fewer than 50 users of the lift: no percentile, no league.
    exercise = await openExercise(page, 'jalon', 'jalon-pecho');
    card = exercise.getByTestId('standing-card');
    await expect(card.getByTestId('standing-reason')).toHaveText(
      'Aún no hay suficientes datos para compararte.',
    );
    await expect(card.getByTestId('standing-percentile')).toHaveCount(0);
    await expect(card).not.toContainText('★');
    await expect(card.getByTestId('standing-ratio')).toHaveText('0,89 × tu peso corporal');
  });

  test('offline, "Tu posición", "Ligas" and the celebration work from the cached standing (AC3, AC15)', async ({
    page,
  }) => {
    test.slow();
    // The celebration shows at once with "reducir movimiento" (AC1).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await emulateOnlineState(page);
    await onboard(page, 'strength-offline@example.com', MAN);
    let training = await firstBenchSession(page, '60', '8');
    await expect(training.getByTestId('league-row-badge')).toHaveText('★ Plata');
    // The exercise screen and "Ligas" read the standing the tab cached.
    await openExercise(page, 'banca', 'press-banca');

    await setOffline(page, true);
    let exercise = await screen(page, 'exercise-screen');
    await expect(exercise.getByTestId('standing-percentile')).toHaveText(
      'Superas al 33 % de los hombres de referencia',
    );
    await expect(exercise.getByTestId('standing-updated')).toHaveText(/^Actualizado el /);

    // A record offline: celebrated with the percentile of the cached table and the rise.
    training = await tab(page, 'training');
    await training.getByTestId('training-repeat-0').click();
    const session = await screen(page, 'session-screen');
    await session.getByTestId('exercise-0-add-set').click();
    await logSet(session, 0, 1, '72,5', '8');
    const celebration = page.getByTestId('record-celebration');
    await expect(celebration.getByTestId('record-celebration-percentile')).toHaveText(
      'Ahora superas al 61 % de los hombres de referencia en press de banca',
    );
    await expect(celebration.getByTestId('record-celebration-rise-overall')).toContainText(
      '¡Tu liga sube a Platino!',
    );
    // A tap closes it.
    await celebration.getByTestId('record-celebration-card').click();
    await expect(celebration).toBeHidden();

    // Saved on the device only; the league follows the new record without coverage.
    training = await finish(page);
    await expect(training.getByTestId('sync-badge')).toBeVisible();
    await expect(training.getByTestId('league-row-badge')).toHaveText('★ Platino');
    await training.getByTestId('league-row').click();
    const leagues = await screen(page, 'leagues-screen');
    await expect(leagues.getByTestId('leagues-overall-badge')).toHaveText('★ Platino');
    await expect(leagues.getByTestId('leagues-updated')).toHaveText(/^Actualizado el /);

    // Back online: the workout syncs and the server agrees.
    await setOffline(page, false);
    await expect
      .poll(async () => (await stored(page)).workouts.filter((w) => !w.deleted).length)
      .toBe(2);
    await expect(leagues.getByTestId('leagues-updated')).toBeHidden();
    exercise = await openExercise(page, 'banca', 'press-banca');
    await expect(exercise.getByTestId('standing-percentile')).toHaveText(
      'Superas al 61 % de los hombres de referencia',
    );
  });

  test('"Comparaciones con otros usuarios" off hides the league and "Tu posición"; on brings them back (AC13)', async ({
    page,
  }) => {
    test.slow();
    await onboard(page, 'strength-setting@example.com', MAN);
    let training = await firstBenchSession(page, '60', '8');
    await expect(training.getByTestId('league-row-badge')).toHaveText('★ Plata');

    // On by default, with the anonymous, aggregate use.
    await (await tab(page, 'profile')).getByTestId('open-privacy').click();
    let privacy = await screen(page, 'settings-privacy-screen');
    const card = privacy.getByTestId('compare-strength-card');
    await expect(card).toContainText('de forma anónima y agregada');
    const toggle = card.getByTestId('compare-strength');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(card.getByTestId('compare-strength-off')).toContainText(
      'no verás percentiles ni ligas',
    );
    await expect.poll(async () => (await stored(page)).strengthComparison.enabled).toBe(false);

    training = await tab(page, 'training');
    await expect(training.getByTestId('league-row')).toHaveCount(0);
    let exercise = await openExercise(page, 'banca', 'press-banca');
    await expect(exercise.getByTestId('exercise-bests')).toBeVisible();
    await expect(exercise.getByTestId('standing-card')).toHaveCount(0);

    // On again: the league and the card come back.
    await (await tab(page, 'profile')).getByTestId('open-privacy').click();
    privacy = await screen(page, 'settings-privacy-screen');
    await privacy.getByTestId('compare-strength').click();
    await expect(privacy.getByTestId('compare-strength')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => (await stored(page)).strengthComparison.enabled).toBe(true);
    training = await tab(page, 'training');
    await expect(training.getByTestId('league-row-badge')).toHaveText('★ Plata');
    exercise = await openExercise(page, 'banca', 'press-banca');
    await expect(exercise.getByTestId('standing-percentile')).toHaveText(
      'Superas al 33 % de los hombres de referencia',
    );
  });

  test('with a low BMI the record is celebrated without a percentile or a league (AC5)', async ({
    page,
  }) => {
    test.slow();
    // 58 kg at 175 cm: a BMI of 18.9, `low_bmi`.
    await onboard(page, 'strength-low-bmi@example.com', { ...MAN, weight: '58' });
    let training = await firstBenchSession(page, '50', '8');
    await expect(training.getByTestId('league-row')).toHaveCount(0);

    await training.getByTestId('training-repeat-0').click();
    const session = await screen(page, 'session-screen');
    await session.getByTestId('exercise-0-add-set').click();
    await logSet(session, 0, 1, '55', '8');
    const celebration = page.getByTestId('record-celebration');
    await expect(celebration.getByTestId('record-celebration-record-0')).toHaveText(
      'Press de banca: 55 kg · antes 50 kg',
    );
    await expect(celebration.getByTestId('record-celebration-percentile')).toHaveCount(0);
    await expect(celebration.locator('[data-testid^="record-celebration-rise-"]')).toHaveCount(0);
    await celebration.getByTestId('record-celebration-card').click();

    training = await finish(page);
    await expect(training.getByTestId('league-row')).toHaveCount(0);
    const exercise = await openExercise(page, 'banca', 'press-banca');
    await expect(exercise.getByTestId('exercise-bests')).toBeVisible();
    await expect(exercise.getByTestId('standing-card')).toHaveCount(0);
  });
});
