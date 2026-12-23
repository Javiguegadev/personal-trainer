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
 * The weekly insights (spec 035), on the web build with the mock backend. The account is created on
 * Monday 26 October 2026 and eight weeks of logs are written into the mock server; the review is read on
 * Tuesday 24 November, so the reviewed week is 16–22 November.
 */
const ONBOARDED = new Date('2026-10-26T12:00:00+01:00');
const TUESDAY = new Date('2026-11-24T12:00:00+01:00');
const NEXT_TUESDAY = new Date('2026-12-01T12:00:00+01:00');
const REVIEWED_WEEK = '2026-11-16';

/** Must match `MOCK_DB_KEY`, `MOCK_PLAN_KEY` and `MOCK_INSIGHTS_KEY` in packages/api-client/src/mock. */
const MOCK_DB_KEY = 'pt.mock-db.v25';
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';
const MOCK_INSIGHTS_KEY = 'pt.mock-insights.v1';

interface StoredRecord {
  aiUsage: { feature: string }[];
  weeklyInsights: { weekStart: string; texts: unknown }[];
}
const calls = async (page: Page) =>
  (await mockRecord<StoredRecord>(page))!.aiUsage.filter((u) => u.feature === 'weekly_insights')
    .length;

/**
 * Eight weeks to Sunday 22 November. In the reviewed week: an hour less of sleep, 200 minutes of sport
 * instead of 60, and 60 % of the protein target as in every week. `calm`: the same nights every week.
 */
async function seed(page: Page, options: { calm?: boolean; flags?: string[] } = {}) {
  await page.evaluate(
    ({ key, week, calm, flags }) => {
      interface Row {
        localDate: string;
        [field: string]: unknown;
      }
      interface UserRecord {
        profile: { safetyFlags: string[] };
        targets: { kcal: number; proteinG: number; validTo: string | null }[];
        mealItems: Row[];
        checkins: Row[];
        workouts: Row[];
      }
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as { [user: string]: UserRecord };
      const day = (i: number) =>
        new Date(Date.parse('2026-09-28T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10);
      for (const record of Object.values(db)) {
        const target = record.targets.find((t) => t.validTo === null)!;
        for (let i = 0; i < 56; i++) {
          const localDate = day(i);
          const recordedAt = `${localDate}T08:00:00.000Z`;
          const reviewed = localDate >= week;
          record.checkins.push({
            localDate,
            sleepMinutes: reviewed && !calm ? 390 : 450,
            stress: 'normal',
            workShift: null,
            shiftStartMinute: null,
            shiftEndMinute: null,
            source: 'manual',
            recordedAt,
            deletedAt: null,
          });
          if (calm) continue;
          for (const mealType of ['breakfast', 'lunch', 'dinner']) {
            record.mealItems.push({
              id: crypto.randomUUID(),
              localDate,
              mealType,
              foodId: null,
              servingId: null,
              servings: null,
              servingLabel: null,
              grams: null,
              unit: 'g',
              label: 'Comida',
              nutrients: {
                kcal: target.kcal / 3,
                proteinG: (target.proteinG * 0.6) / 3,
                carbsG: 0,
                fatG: 0,
                fiberG: null,
              },
              inputMethod: 'quick_add',
              plannedItemId: null,
              recordedAt,
              deleted: false,
            });
          }
          if (i % 7 === 2) {
            record.workouts.push({
              id: crypto.randomUUID(),
              localDate,
              kind: 'sport',
              activity: 'padel',
              name: 'Pádel',
              startedAt: null,
              minutes: reviewed ? 200 : 60,
              sessionRpe: null,
              inputMethod: 'manual',
              programSessionId: null,
              plannedWorkoutId: null,
              importPlatform: null,
              originName: null,
              exercises: [],
              recordedAt,
              deletedAt: null,
            });
          }
        }
        record.profile.safetyFlags.push(...flags);
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    {
      key: MOCK_DB_KEY,
      week: REVIEWED_WEEK,
      calm: options.calm ?? false,
      flags: options.flags ?? [],
    },
  );
}

async function openToday(
  page: Page,
  email: string,
  options: {
    plan?: string;
    mock?: { delayMs?: number; fail?: boolean };
    calm?: boolean;
    flags?: string[];
  } = {},
): Promise<Locator> {
  await page.clock.setFixedTime(ONBOARDED);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 35,
    height: { cm: '178' },
    weight: '80',
    job: 'standing',
    training: undefined,
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  await confirmSummary(page);
  await seed(page, options);
  await page.evaluate(
    ([planKey, plan, insightsKey, mock]) => {
      localStorage.setItem(planKey!, plan!);
      localStorage.setItem(insightsKey!, mock!);
    },
    [
      MOCK_PLAN_KEY,
      JSON.stringify({ plan: options.plan ?? 'beta' }),
      MOCK_INSIGHTS_KEY,
      JSON.stringify(options.mock ?? {}),
    ],
  );
  await page.clock.setFixedTime(TUESDAY);
  await page.goto('/');
  return screen(page, 'today-screen');
}

async function openReview(page: Page): Promise<Locator> {
  const progress = await openTab(page, 'progress');
  await progress.getByTestId('progress-open-review').click();
  return screen(page, 'review-screen');
}

test.describe('weekly insights (spec 035)', () => {
  test('the beta plan sees three facts with their numbers, period, source and way to act, and nothing about AI (AC1, AC5, AC7)', async ({
    page,
  }) => {
    const today = await openToday(page, 'insights-free@example.com');
    await expect(today.getByTestId('review-card-insights')).toHaveText(
      'Y 3 cosas que vemos en tus semanas.',
    );
    const review = await openReview(page);
    const card = review.getByTestId('insights');
    await expect(card.getByTestId('insight-sleep_change-text')).toHaveText(
      'Has dormido alrededor de 6 h 30 min de media, 1 h menos que en las semanas anteriores.',
    );
    await expect(card.getByTestId('insight-sleep_change-period')).toHaveText(
      'La semana y las 4 anteriores',
    );
    await expect(card.locator('[data-testid^="insight-sleep_change-source-"]')).toHaveCount(1);
    await expect(card.getByTestId('insight-training_change-text')).toHaveText(
      'Has entrenado 200 min, frente a 60 de media en las semanas anteriores.',
    );
    await expect(card.getByTestId('insight-sleep_change-action')).toHaveCount(0);
    await expect(card).not.toContainText('IA');
    expect(await calls(page)).toBe(0);

    await card.getByTestId('insight-protein_gap-action').click();
    await expect(page).toHaveURL(/\/food\/add/);
  });

  test('a premium plan reads the fixed words, then the AI text in their place, once (AC7)', async ({
    page,
  }) => {
    await openToday(page, 'insights-premium@example.com', {
      plan: 'beta_lab',
      mock: { delayMs: 2500 },
    });
    const review = await openReview(page);
    const text = review.getByTestId('insight-sleep_change-text');
    await expect(text).toContainText('6 h 30 min');
    await expect(review.getByTestId('insights-writing')).toBeVisible();

    await expect(text).toHaveText('Tu descanso ha sido distinto al de otras semanas.');
    await expect(review.getByTestId('insights-opening')).toBeVisible();
    await expect(review.getByTestId('insight-sleep_change-idea')).toBeVisible();
    await expect(review.getByTestId('insights-note')).toContainText('Escrito con IA.');
    await expect(review.locator('[data-testid^="insight-sleep_change-source-"]')).toHaveCount(1);

    await page.reload();
    const again = await screen(page, 'review-screen');
    await expect(again.getByTestId('insights-opening')).toBeVisible();
    expect(await calls(page)).toBe(1);
  });

  test('a failed call leaves the fixed words, without an error (AC8)', async ({ page }) => {
    await openToday(page, 'insights-fail@example.com', {
      plan: 'beta_lab',
      mock: { fail: true },
    });
    const review = await openReview(page);
    await expect.poll(() => calls(page)).toBe(1);
    await expect(review.getByTestId('insights-writing')).toHaveCount(0);
    await expect(review.getByTestId('insight-sleep_change-text')).toContainText('6 h 30 min');
    await expect(review.getByTestId('insights-note')).not.toContainText('IA');
  });

  test('nothing stands out: it says so, and which data would help (AC4)', async ({ page }) => {
    const today = await openToday(page, 'insights-calm@example.com', { calm: true });
    await expect(today.getByTestId('weekly-review-card')).toBeVisible();
    await expect(today.getByTestId('review-card-insights')).toHaveCount(0);
    const review = await openReview(page);
    await expect(review.getByTestId('insights-none')).toHaveText('Nada destaca esta semana.');
    await expect(review.getByTestId('insights-missing')).toHaveText(
      'Con más días de comida completos podremos ver más cosas.',
    );
  });

  test('nothing with an eating-disorder signal (AC12)', async ({ page }) => {
    await openToday(page, 'insights-ed@example.com', { flags: ['ed_soft_stop'] });
    await page.goto('/review');
    const review = await screen(page, 'review-screen');
    await expect(review.getByTestId('review-none')).toBeVisible();
    await expect(review.getByTestId('insights')).toHaveCount(0);
  });

  test('offline it keeps the last facts and asks for no text (AC15)', async ({ page }) => {
    await emulateOnlineState(page);
    const today = await openToday(page, 'insights-offline@example.com', { plan: 'beta_lab' });
    await expect(today.getByTestId('review-card-insights')).toBeVisible();
    await setOffline(page, true);
    const review = await openReview(page);
    await expect(review.getByTestId('insight-sleep_change-text')).toContainText('6 h 30 min');
    await expect(review.getByTestId('insights-writing')).toHaveCount(0);
    expect(await calls(page)).toBe(0);
  });

  test('a week later the facts of the week before unfold under its review (AC6)', async ({
    page,
  }) => {
    const today = await openToday(page, 'insights-history@example.com');
    await expect(today.getByTestId('review-card-insights')).toBeVisible();
    await page.clock.setFixedTime(NEXT_TUESDAY);
    await page.goto('/');
    await screen(page, 'today-screen');
    const review = await openReview(page);
    const fold = review.getByTestId(`past-insights-${REVIEWED_WEEK}`);
    await expect(review.getByTestId('past-insight-sleep_change')).toHaveCount(0);
    await fold.click();
    await expect(review.getByTestId('past-insight-sleep_change-text')).toContainText('6 h 30 min');
  });
});
