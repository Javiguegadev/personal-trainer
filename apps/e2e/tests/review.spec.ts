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
  type Activity,
} from './app';

/**
 * The weekly review, the logging streak and "Lo que sé de ti" (spec 014), on the web build with the
 * mock backend. The account is created on Monday 26 October 2026 and a four-week history is written
 * into the mock server; the review is read on Tuesday 24 November, so the reviewed week is 16–22
 * November, compared with 2–8 November.
 */
const ONBOARDED = new Date('2026-10-26T12:00:00+01:00');
const TUESDAY = new Date('2026-11-24T12:00:00+01:00');
const REVIEWED_WEEK = '2026-11-16';

/** Must match `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts. */
const MOCK_DB_KEY = 'pt.mock-db.v26';

interface StoredReview {
  weekStart: string;
  status: string;
  proposal: { kcalDelta: number; fromKcal: number; toKcal: number } | null;
  reasons: string[];
}
interface StoredRecord {
  profile: { energyCalibrationKcal: number; injuries: string | null; safetyFlags: string[] };
  targets: { kcal: number; validTo: string | null }[];
  weeklyReviews: StoredReview[];
  checkins: { deletedAt: string | null }[];
}

async function stored(page: Page): Promise<StoredRecord> {
  const record = await mockRecord<StoredRecord>(page);
  if (!record) throw new Error('No user in the mock backend');
  return record;
}

/** The kcal target in force on the mock server. */
async function currentKcal(page: Page): Promise<number> {
  return (await stored(page)).targets.find((t) => t.validTo === null)!.kcal;
}

/** kcal as the app writes them in Spanish ("1950"; four digits are not grouped). */
const kcal = (value: number) => new Intl.NumberFormat('es-ES').format(value);

/** Every date from `from` to `to`, both included. */
function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`);) {
    out.push(d.toISOString().slice(0, 10));
    d = new Date(d.getTime() + 86_400_000);
  }
  return out;
}

interface Seed {
  /** kg by local date. */
  weights?: Record<string, number>;
  /** kcal logged by local date, as one quick add. */
  meals?: Record<string, number>;
  checkins?: Record<string, { sleepMinutes: number; stress: 'low' | 'normal' | 'high' }>;
  flags?: string[];
}

/**
 * Writes logs straight into the mock server, as if they had been logged on those days. The app reads
 * them after the next navigation (the mock database is loaded from storage on start).
 */
async function seed(page: Page, data: Seed): Promise<void> {
  await page.evaluate(
    ({ key, data: s }) => {
      interface Row {
        localDate: string;
      }
      interface Record {
        profile: { safetyFlags: string[] };
        weights: (Row & { weightKg: number; recordedAt: string })[];
        mealItems: unknown[];
        checkins: (Row & { deletedAt: string | null })[];
      }
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as { [user: string]: Record };
      const at = (day: string) => `${day}T08:00:00.000Z`;
      for (const record of Object.values(db)) {
        for (const [localDate, weightKg] of Object.entries(s.weights ?? {})) {
          record.weights = record.weights.filter((w) => w.localDate !== localDate);
          record.weights.push({ localDate, weightKg, recordedAt: at(localDate) });
        }
        record.weights.sort((a, b) => a.localDate.localeCompare(b.localDate));
        for (const [localDate, kcal] of Object.entries(s.meals ?? {})) {
          record.mealItems.push({
            id: crypto.randomUUID(),
            localDate,
            mealType: 'lunch',
            foodId: null,
            servingId: null,
            servings: null,
            servingLabel: null,
            grams: null,
            unit: 'g',
            label: 'Comida del día',
            nutrients: { kcal, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null },
            inputMethod: 'quick_add',
            plannedItemId: null,
            recordedAt: at(localDate),
            deleted: false,
          });
        }
        for (const [localDate, answers] of Object.entries(s.checkins ?? {})) {
          record.checkins.push({
            localDate,
            ...answers,
            workShift: null,
            shiftStartMinute: null,
            shiftEndMinute: null,
            source: 'manual',
            recordedAt: at(localDate),
            deletedAt: null,
          } as Row & { deletedAt: null });
        }
        record.profile.safetyFlags.push(...(s.flags ?? []));
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    { key: MOCK_DB_KEY, data },
  );
}

async function onboard(
  page: Page,
  email: string,
  options: { training?: Activity[]; injuries?: string } = {},
): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 35,
    height: { cm: '178' },
    weight: '80',
    job: 'standing',
    training: options.training,
    goal: 'lose',
  });
  if (options.injuries) await form.getByTestId('field-injuries').fill(options.injuries);
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/**
 * Four weeks after the onboarding: three weights a week going down 0.1 kg a week (−0.12 %/week, a
 * slow loss for `lose`), and every day of the last three weeks logged at the target.
 */
async function slowLossAtTarget(page: Page, extra: Seed = {}): Promise<number> {
  const target = await currentKcal(page);
  await seed(page, {
    weights: {
      '2026-11-02': 80.2,
      '2026-11-04': 80.2,
      '2026-11-06': 80.2,
      '2026-11-09': 80.1,
      '2026-11-11': 80.1,
      '2026-11-13': 80.1,
      '2026-11-16': 80,
      '2026-11-18': 80,
      '2026-11-20': 80,
    },
    meals: Object.fromEntries(days('2026-11-02', '2026-11-22').map((day) => [day, target])),
    ...extra,
  });
  return target;
}

/** The account with its history, opened on the review day. */
async function openWithHistory(
  page: Page,
  email: string,
  extra: Seed = {},
): Promise<{ today: Locator; target: number }> {
  await page.clock.setFixedTime(ONBOARDED);
  await onboard(page, email);
  const target = await slowLossAtTarget(page, extra);
  await page.clock.setFixedTime(TUESDAY);
  await page.goto('/');
  return { today: await screen(page, 'today-screen'), target };
}

/** Progress → "Ver la revisión semanal". */
async function openReviewFromProgress(page: Page): Promise<Locator> {
  const progress = await openTab(page, 'progress');
  await progress.getByTestId('progress-open-review').click();
  return screen(page, 'review-screen');
}

test.describe('weekly review, streak and "Lo que sé de ti" (spec 014)', () => {
  test('a slow loss at the target proposes −100 kcal; "Aplicar" changes the target and the calculation, "Volver al cálculo inicial" undoes it (AC1–AC3, AC6, AC8, AC9, AC12)', async ({
    page,
  }) => {
    const { today, target } = await openWithHistory(page, 'review-apply@example.com');

    // AC1, AC2: the card of 16–22 November, in two neutral lines.
    const card = today.getByTestId('weekly-review-card');
    await expect(card).toContainText('Tu semana');
    await expect(card.getByTestId('review-card-summary')).toHaveText(
      `7 de 7 días con registro · ${kcal(target)} kcal de media · objetivo ${kcal(target)}` +
        'Peso: −0,1 kg por semana',
    );
    await expect(card.getByTestId('review-reason-slow_loss')).toHaveText(
      'Tu peso ha bajado menos de lo esperado con lo que has registrado.',
    );

    // AC3, AC7: stored with its numbers; the deficit is computed again on the calibrated expenditure,
    // so the target goes down a little less than 100 kcal.
    let record = await stored(page);
    expect(record.weeklyReviews).toHaveLength(1);
    const [review] = record.weeklyReviews;
    expect(review).toMatchObject({
      weekStart: REVIEWED_WEEK,
      status: 'proposed',
      reasons: ['slow_loss'],
      proposal: { kcalDelta: -100, fromKcal: target },
    });
    const to = review!.proposal!.toKcal;
    expect(to).toBeLessThan(target);
    expect(to).toBeGreaterThanOrEqual(target - 100);
    await expect(card.getByTestId('review-proposal')).toHaveText(
      `Te proponemos ajustar tu objetivo diario de ${kcal(target)} a ${kcal(to)} kcal.`,
    );

    // AC6: "Aplicar" recomputes the targets (a new row) and Today shows the old and new kcal.
    const apply = card.getByTestId('review-apply');
    await expect(apply).toHaveText(`Aplicar (${kcal(target)} → ${kcal(to)} kcal)`);
    await apply.click();
    await expect(card).toBeHidden();
    await expect(today.getByTestId('calibration-change-notice')).toContainText(
      `Tus calorías diarias pasan de ${kcal(target)} a ${kcal(to)} kcal.`,
    );
    await expect(today.getByTestId('targets-kcal')).toContainText(kcal(to));
    record = await stored(page);
    expect(record.profile.energyCalibrationKcal).toBe(-100);
    expect(record.weeklyReviews[0]!.status).toBe('accepted');
    expect(record.targets.map((t) => t.kcal)).toEqual([target, to]);

    // AC2, AC9: the review screen has the whole summary, the outcome and the streak (three weeks of
    // seven logged days; the onboarding week had one).
    const screenReview = await openReviewFromProgress(page);
    await expect(screenReview.getByTestId('streak-line')).toHaveText(
      'Racha: 3 semanas registrando',
    );
    await expect(screenReview.getByTestId('review-summary')).toHaveText(
      [
        '7 de 7 días con algo registrado',
        `Comida: 7 días · ${kcal(target)} kcal de media · objetivo ${kcal(target)}`,
        'Peso: 80 kg de media · −0,1 kg por semana',
        'Entreno: nada registrado',
        'Check-in: sin datos',
      ].join(''),
    );
    await expect(screenReview.getByTestId('review-outcome')).toContainText(
      `Aplicado (${kcal(target)} → ${kcal(to)} kcal)`,
    );
    await expect(screenReview.getByTestId('review-history')).toContainText(
      'Aún no hay revisiones anteriores.',
    );

    // AC8: "¿Cómo se calcula?" lists the calibration as its own line.
    await page.goto('/settings/profile');
    const profile = await screen(page, 'settings-profile-screen');
    await profile.getByTestId('how-calculated').click();
    await expect(profile.getByTestId('targets-breakdown')).toContainText(
      'Ajuste por tu evolución: −100 kcal (de tus revisiones semanales)',
    );

    // AC12: "Volver al cálculo inicial" sets it to 0 and shows the change, as "Aplicar" did.
    await page.goto('/settings/about-me');
    const about = await screen(page, 'about-me-screen');
    await expect(about.getByTestId('about-calibration-value')).toHaveText(
      '−100 kcal al día, de tus revisiones semanales',
    );
    await about.getByTestId('about-me-reset-calibration').click();
    await expect(about.getByTestId('calibration-change-notice')).toContainText(
      `Tus calorías diarias pasan de ${kcal(to)} a ${kcal(target)} kcal.`,
    );
    await expect(about.getByTestId('about-calibration-value')).toHaveText(
      'Ninguno: se usa el cálculo inicial',
    );
    await expect(about.getByTestId('about-me-reset-calibration')).toBeHidden();
    record = await stored(page);
    expect(record.profile.energyCalibrationKcal).toBe(0);
    expect(record.targets.map((t) => t.kcal)).toEqual([target, to, target]);
  });

  test('offline the decision is disabled and the last review and streak still show; "Ahora no" changes nothing (AC6, AC15)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    const { today, target } = await openWithHistory(page, 'review-reject@example.com');
    const card = today.getByTestId('weekly-review-card');
    await expect(card.getByTestId('review-apply')).toBeEnabled();

    // AC15: the last review received stays; its actions need a connection.
    await setOffline(page, true);
    await expect(card.getByTestId('review-apply')).toBeDisabled();
    await expect(card.getByTestId('review-reject')).toBeDisabled();
    await expect(card.getByTestId('review-needs-connection')).toHaveText('Necesita conexión');
    const progress = await openTab(page, 'progress');
    await expect(progress.getByTestId('streak-line')).toHaveText('Racha: 3 semanas registrando');

    await setOffline(page, false);
    await openTab(page, 'today');
    await card.getByTestId('review-reject').click();
    await expect(card).toBeHidden();
    await expect(today.getByTestId('calibration-change-notice')).toBeHidden();
    await expect(today.getByTestId('targets-kcal')).toContainText(kcal(target));
    const record = await stored(page);
    expect(record.weeklyReviews.map((r) => r.status)).toEqual(['rejected']);
    expect(record.profile.energyCalibrationKcal).toBe(0);
    expect(record.targets.map((t) => t.kcal)).toEqual([target]);

    const review = await openReviewFromProgress(page);
    await expect(review.getByTestId('review-outcome')).toContainText('No aplicado');
    await expect(review.getByTestId('review-apply')).toBeHidden();
  });

  test('three nights under 6 h block the decrease and the review says why; "Entendido" closes it (AC1, AC5)', async ({
    page,
  }) => {
    const poorSleep = { sleepMinutes: 330, stress: 'normal' } as const;
    const { today } = await openWithHistory(page, 'review-sleep@example.com', {
      checkins: { '2026-11-16': poorSleep, '2026-11-17': poorSleep, '2026-11-19': poorSleep },
    });
    const card = today.getByTestId('weekly-review-card');
    await expect(card.getByTestId('review-reason-slow_loss')).toBeVisible();
    await expect(card.getByTestId('review-reason-decrease_blocked_sleep_stress')).toHaveText(
      'Has tenido 3 días o más con poco sueño o estrés alto: esta semana no bajamos las calorías.',
    );
    await expect(card.getByTestId('review-apply')).toBeHidden();
    const record = await stored(page);
    expect(record.weeklyReviews).toEqual([
      expect.objectContaining({
        status: 'no_change',
        proposal: null,
        reasons: ['slow_loss', 'decrease_blocked_sleep_stress'],
      }),
    ]);

    const review = await openReviewFromProgress(page);
    await expect(review.getByTestId('review-summary')).toContainText(
      'Check-in: 3 días con poco sueño · 0 días con estrés alto',
    );
    await review.getByTestId('back-link').click();

    const back = await openTab(page, 'today');
    await back.getByTestId('review-dismiss').click();
    await expect(back.getByTestId('weekly-review-card')).toBeHidden();
    expect((await stored(page)).profile.energyCalibrationKcal).toBe(0);
  });

  test('the streak starts once the week reaches 4 logged days; before 21 days the review says when it comes (AC1, AC9, AC10)', async ({
    page,
  }) => {
    // Onboarded on Monday 16 November (the profile weight is that day's entry); three more weights on
    // Monday to Wednesday of the next week.
    await page.clock.setFixedTime(new Date('2026-11-16T12:00:00+01:00'));
    await onboard(page, 'review-streak@example.com');
    await seed(page, { weights: { '2026-11-23': 80, '2026-11-24': 80, '2026-11-25': 80 } });
    await page.clock.setFixedTime(new Date('2026-11-26T12:00:00+01:00'));
    await page.goto('/');
    const today = await screen(page, 'today-screen');

    let progress = await openTab(page, 'progress');
    await expect(progress.getByTestId('streak-line')).toHaveText(
      'Una racha empieza con una semana de 4 días con registro.',
    );

    // The fourth day of the week: today's weight.
    await openTab(page, 'today');
    await today.getByTestId('log-weight').click();
    const sheet = await screen(page, 'weight-sheet');
    await sheet.getByTestId('save-weight').click();
    await screen(page, 'today-screen');
    await expect(today.getByTestId('edit-weight')).toBeVisible();

    progress = await openTab(page, 'progress');
    await expect(progress.getByTestId('streak-line')).toHaveText('Racha: 1 semana registrando');

    // AC1: 21 days after 16 November is Monday 7 December.
    await progress.getByTestId('progress-open-review').click();
    const review = await screen(page, 'review-screen');
    await expect(review.getByTestId('review-none')).toContainText('7 de diciembre');
    await expect(review.getByTestId('streak-line')).toHaveText('Racha: 1 semana registrando');
    expect((await stored(page)).weeklyReviews).toHaveLength(0);
  });

  test('"Lo que sé de ti": a required item cannot be cleared, the injuries are cleared after the undo time, the check-ins are deleted (AC11–AC13, AC15)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await page.clock.setFixedTime(new Date('2026-11-25T12:00:00+01:00'));
    const today = await onboard(page, 'review-about@example.com', {
      training: [{}],
      injuries: 'Rodilla izquierda',
    });
    const checkin = today.getByTestId('checkin-card');
    await checkin.getByTestId('checkin-sleep-7_8').click();
    await checkin.getByTestId('checkin-save').click();
    await expect(checkin).toBeHidden();
    await expect
      .poll(async () => (await stored(page)).checkins.filter((c) => c.deletedAt === null).length)
      .toBe(1);

    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-about-me').click();
    const about = await screen(page, 'about-me-screen');

    // AC13, AC11, AC12.
    await expect(about.getByTestId('about-me-intro')).toContainText(
      'Lo que has introducido, lo que la app calcula a partir de tus registros y lo que me has pedido recordar.',
    );
    await expect(about.getByTestId('about-me-download')).toBeVisible();
    await expect(about.getByTestId('about-sex')).toContainText(
      'Necesario para calcular tus objetivos',
    );
    await expect(about.getByTestId('about-sex-clear')).toBeHidden();
    await expect(about.getByTestId('about-calibration-value')).toHaveText(
      'Ninguno: se usa el cálculo inicial',
    );
    const injuries = about.getByTestId('about-injuries-value');
    await expect(injuries).toHaveText('Rodilla izquierda');

    // AC15: deleting needs a connection.
    await setOffline(page, true);
    await expect(about.getByTestId('about-injuries-clear')).toBeDisabled();
    await expect(about.getByTestId('about-me-delete-checkins')).toBeDisabled();
    await setOffline(page, false);

    // AC12: "Borrar" waits 5 s with an undo; undone, nothing is sent.
    await about.getByTestId('about-injuries-clear').click();
    await expect(injuries).toHaveText('Ninguno');
    await expect(page.getByTestId('undo-toast')).toContainText(
      'Lesiones o condiciones médicas: borrado',
    );
    await page.getByTestId('undo').click();
    await expect(injuries).toHaveText('Rodilla izquierda');
    await page.waitForTimeout(5_500);
    expect((await stored(page)).profile.injuries).toBe('Rodilla izquierda');

    await about.getByTestId('about-injuries-clear').click();
    await expect.poll(async () => (await stored(page)).profile.injuries).toBeNull();
    await expect(page.getByTestId('undo-toast')).toBeHidden();
    await expect(injuries).toHaveText('Ninguno');
    await expect(about.getByTestId('about-injuries-clear')).toBeHidden();

    // AC12: "Borrar mis check-ins" after a confirmation.
    await about.getByTestId('about-me-delete-checkins').click();
    await expect(about.getByTestId('about-me-checkins-confirm')).toContainText(
      '¿Borrar todos tus check-ins? No se puede deshacer.',
    );
    await about.getByTestId('about-me-checkins-yes').click();
    await expect(about.getByTestId('about-me-checkins-deleted')).toBeVisible();
    await expect(about.getByTestId('about-me-delete-checkins')).toBeHidden();
    expect((await stored(page)).checkins.every((c) => c.deletedAt !== null)).toBe(true);
  });

  test('with ed_soft_stop there is no review and no streak (AC1, AC10)', async ({ page }) => {
    await page.clock.setFixedTime(ONBOARDED);
    await onboard(page, 'review-ed@example.com');
    // The flag is set on the mock server, as spec 010's test does.
    await slowLossAtTarget(page, { flags: ['ed_soft_stop'] });
    await page.clock.setFixedTime(TUESDAY);

    await page.goto('/review');
    const review = await screen(page, 'review-screen');
    await expect(review.getByTestId('review-none')).toHaveText('Aún no hay ninguna revisión.');
    await expect(review.getByTestId('streak-line')).toBeHidden();
    expect((await stored(page)).weeklyReviews).toHaveLength(0);

    // The review response is loaded: neither Today nor Progress shows anything of it.
    await review.getByTestId('back-link').click();
    const today = await screen(page, 'today-screen');
    await expect(today.getByTestId('weekly-review-card')).toBeHidden();
    const progress = await openTab(page, 'progress');
    await expect(progress.getByTestId('progress-review')).toBeHidden();
    await expect(progress.getByTestId('streak-line')).toBeHidden();
  });

  test('"Preguntar sobre esta revisión" opens the assistant with the review question first; the answer uses the review (spec 015 AC1, AC3)', async ({
    page,
  }) => {
    const { today } = await openWithHistory(page, 'review-ask@example.com');
    await today.getByTestId('weekly-review-card').getByTestId('ask-review-link').click();
    const ask = await screen(page, 'ask-screen');
    const chips = ask.locator('[data-testid^="ask-suggestion-"]');
    // Nothing is sent until a tap.
    await expect(chips.first()).toHaveAttribute('data-testid', 'ask-suggestion-why_review');
    await expect(ask.locator('[data-testid^="ask-entry-"]')).toHaveCount(0);

    await chips.first().click();
    await expect(ask.getByTestId('ask-answer')).toContainText('La revisión semanal compara');
    await expect(ask.getByTestId('ask-ref-review')).toHaveText('Revisión semanal');
    // The data chip opens the review, which can be asked about too.
    await ask.getByTestId('ask-ref-review').click();
    const review = await screen(page, 'review-screen');
    await expect(review.getByTestId('review-summary')).toBeVisible();
    await expect(review.getByTestId('ask-review-link')).toHaveText('Preguntar sobre esta revisión');
  });
});
