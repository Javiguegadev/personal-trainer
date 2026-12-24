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
 * The AI's memory (spec 032) on the web build with the mock backend: a few phrases stand for the model
 * (`packages/api-client/src/mock/memory.ts`), and `@pt/core` screens them as the API does. The clock
 * starts on Tuesday 22 December 2026 at noon in Madrid and keeps running.
 */
const TUESDAY = new Date('2026-12-22T12:00:00+01:00');
/** Must match `MOCK_PLAN_KEY` and `MOCK_MEAL_PLAN_KEY` in packages/api-client/src/mock. */
const MOCK_PLAN_KEY = 'pt.mock-plan.v1';
const MOCK_MEAL_PLAN_KEY = 'pt.mock-meal-plan.v1';
/** Must match `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts. */
const MOCK_DB_KEY = 'pt.mock-db.v26';
const PRESS = 'No me gusta la prensa, ¿cuánto descanso entre series?';

interface StoredRecord {
  memories: { text: string | null; status: string; source: string }[];
  memoryEnabled: boolean;
  aiJobs?: { snapshot: { memories?: unknown[] } | null }[];
}

const memories = async (page: Page) => (await mockRecord<StoredRecord>(page))?.memories ?? [];

async function onboard(page: Page, email: string): Promise<Locator> {
  await page.clock.setSystemTime(TUESDAY);
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 30,
    height: { cm: '178' },
    weight: '78',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

async function openAsk(page: Page): Promise<Locator> {
  const today = await openTab(page, 'today');
  await today.getByTestId('today-ask').click();
  return screen(page, 'ask-screen');
}

/** Sends a typed question and waits for the card of its reply. */
async function askTyped(ask: Locator, question: string, kind = 'answer'): Promise<Locator> {
  await ask.getByTestId('ask-field').fill(question);
  await ask.getByTestId('ask-send').click();
  const entry = ask.locator('[data-testid^="ask-entry-"]').last();
  await expect(entry.getByTestId('ask-question')).toHaveText(question);
  await expect(entry.getByTestId(`ask-reply-card-${kind}`)).toBeVisible();
  return entry;
}

test.describe('the AI memory (spec 032)', () => {
  test('a question: "Recordar", the chip of an answer that used it, the section, edit, delete, delete all (AC1, AC7–AC10, AC13, AC15)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await onboard(page, 'memory@example.com');
    const ask = await openAsk(page);

    // AC1: the card shows under the answer; nothing is active before "Recordar".
    let entry = await askTyped(ask, PRESS);
    const card = entry.getByTestId('memory-proposal');
    await expect(card).toContainText('¿Quieres que lo recuerde?');
    await expect(card.getByTestId('memory-proposal-text')).toHaveText('No te gusta la prensa');
    expect(await memories(page)).toMatchObject([{ status: 'proposed' }]);
    await card.getByTestId('memory-remember').click();
    await expect(entry.getByTestId('memory-remembered')).toBeVisible();
    expect(await memories(page)).toMatchObject([{ status: 'active', source: 'assistant' }]);

    // AC6, AC15: the same fact is not proposed again, and the answer that used it carries the chip.
    entry = await askTyped(ask, PRESS);
    await expect(entry.getByTestId('ask-ref-memory')).toHaveText('Lo que recuerdo');
    await expect(entry.getByTestId('memory-proposal')).toBeHidden();
    await entry.getByTestId('ask-ref-memory').click();

    // AC7: the section, by category, with the origin and the date.
    const about = await screen(page, 'about-me-screen');
    const section = about.getByTestId('memory-section');
    const training = section.getByTestId('memory-group-training');
    await expect(training).toContainText('No te gusta la prensa');
    await expect(training).toContainText('De una pregunta · 22 dic');

    // AC10: health is refused with the way to its field; a taste is saved.
    await training.getByTestId('memory-row-edit').click();
    await training.getByTestId('memory-text').fill('Tengo diabetes');
    await training.getByTestId('memory-save').click();
    await expect(training).toContainText('Aquí no guardamos datos de salud.');
    await expect(training.getByTestId('memory-open-profile')).toBeVisible();
    await training.getByTestId('memory-text').fill('Prefieres la sentadilla');
    await training.getByTestId('memory-save').click();
    await expect(training.getByTestId('memory-row-text')).toHaveText('Prefieres la sentadilla');

    // AC13: offline the list stays and the actions wait for a connection.
    await setOffline(page, true);
    await expect(section.getByTestId('memory-offline')).toHaveText('Necesita conexión');
    await expect(training.getByTestId('memory-row-delete')).toBeDisabled();
    await setOffline(page, false);

    // AC9: "Borrar" waits 5 s with an undo.
    await training.getByTestId('memory-row-delete').click();
    await expect(training).toBeHidden();
    await expect(page.getByTestId('undo-toast')).toContainText('Borrado: Prefieres la sentadilla');
    await page.getByTestId('undo').click();
    await expect(training).toBeVisible();
    expect(await memories(page)).toHaveLength(1);
    await training.getByTestId('memory-row-delete').click();
    await expect.poll(() => memories(page)).toEqual([]);
    await expect(section.getByTestId('memory-empty')).toBeVisible();
  });

  test('"No recordar" is not asked again until "Borrar todo"; an unanswered one waits; the switch (AC6, AC8, AC9, AC12)', async ({
    page,
  }) => {
    await onboard(page, 'memory-dismiss@example.com');
    let ask = await openAsk(page);
    let entry = await askTyped(ask, PRESS);
    await entry.getByTestId('memory-dismiss').click();
    await expect(entry.getByTestId('memory-proposal')).toBeHidden();
    expect(await memories(page)).toMatchObject([{ status: 'dismissed', text: null }]);

    // Left unanswered, it waits in the section.
    entry = await askTyped(ask, 'Prefiero mancuernas, ¿cuánto descanso entre series?');
    await expect(entry.getByTestId('memory-proposal')).toBeVisible();
    await page.goBack();
    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-about-me').click();
    const about = await screen(page, 'about-me-screen');
    const section = about.getByTestId('memory-section');
    await expect(section.getByTestId('memory-proposal')).toContainText('Prefieres las mancuernas');
    await expect(section.getByTestId('memory-proposal')).toContainText('De una pregunta');

    // AC8: "Editar" before remembering.
    await section.getByTestId('memory-edit').click();
    await section.getByTestId('memory-text').fill('Prefieres mancuernas a barra');
    await section.getByTestId('memory-save').click();
    await expect(section.getByTestId('memory-row-text')).toHaveText('Prefieres mancuernas a barra');

    // AC12: off, nothing is looked for; what is stored stays.
    await section.getByTestId('memory-enabled').click();
    await expect(section.getByTestId('memory-note')).toContainText('No uso lo que recuerdo');
    await expect(section.getByTestId('memory-row-text')).toBeVisible();
    await section.getByTestId('memory-enabled').click();
    await expect(section.getByTestId('memory-note')).toContainText(
      'Solo guardo lo que tú confirmas',
    );

    // AC9: "Borrar todo" also forgets what was dismissed.
    await section.getByTestId('memory-delete-all').click();
    await section.getByTestId('memory-delete-all-yes').click();
    await expect(section.getByTestId('memory-empty')).toBeVisible();
    expect(await memories(page)).toEqual([]);
    await page.goBack();
    ask = await openAsk(page);
    entry = await askTyped(ask, PRESS);
    await expect(entry.getByTestId('memory-proposal')).toBeVisible();
  });

  test('a fact with a field points to it; plain questions, failures and other replies show nothing (AC2–AC4)', async ({
    page,
  }) => {
    await onboard(page, 'memory-pointer@example.com');
    const ask = await openAsk(page);
    let entry = await askTyped(ask, 'No me gusta el pescado, ¿cuánta proteína necesito?');
    const pointer = entry.getByTestId('memory-pointer-dislikes');
    await expect(pointer).toContainText('se guarda en «Alimentos que evitas»');
    await expect(pointer.getByTestId('memory-pointer-dislikes-open')).toBeVisible();

    const nothing = async (question: string, kind?: string) => {
      entry = await askTyped(ask, question, kind);
      await page.waitForTimeout(500);
      await expect(entry.getByTestId('memory-proposal')).toBeHidden();
      await expect(entry.locator('[data-testid^="memory-pointer-"]')).toHaveCount(0);
    };
    await nothing('¿Cuánto descanso entre series pesadas?');
    await nothing('Me he comido un filete y no me gusta la prensa', 'data_entry');
    expect(await memories(page)).toEqual([]);
  });

  test('a habit of the logs is offered once, with its origin (AC5, AC7)', async ({ page }) => {
    await onboard(page, 'memory-habit@example.com');
    const food = await openTab(page, 'food');
    await food.getByTestId('meal-breakfast-add').click();
    const add = await screen(page, 'food-add-screen');
    await add.getByTestId('food-search').fill('platano');
    await add.getByTestId('food-results').locator('[data-testid$="-open"]').first().click();
    await (await screen(page, 'portion-sheet')).getByTestId('portion-submit').click();
    await expect(add.getByTestId('food-added')).toBeVisible();
    type Item = { id: string; localDate: string };
    const items = async () => (await mockRecord<{ mealItems: Item[] }>(page))?.mealItems ?? [];
    await expect.poll(async () => (await items()).length).toBe(1);
    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    // The same breakfast on the seven days before, as if logged then.
    await page.evaluate((key) => {
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<
        string,
        { mealItems: { id: string; localDate: string }[] }
      >;
      for (const record of Object.values(db)) {
        const [item] = record.mealItems;
        for (let i = 1; i < 8; i++) {
          record.mealItems.push({
            ...item!,
            id: `e3200000-0000-4000-8000-00000000000${i}`,
            localDate: `2026-12-${22 - i}`,
          });
        }
      }
      localStorage.setItem(key, JSON.stringify(db));
    }, MOCK_DB_KEY);
    await page.goto('/settings/about-me');
    const about = await screen(page, 'about-me-screen');
    const pattern = about.getByTestId('memory-pattern-usual_food');
    await expect(pattern).toContainText('Sueles desayunar plátano');
    await expect(pattern).toContainText('De tus registros');
    await pattern.getByTestId('memory-remember').click();
    await expect(about.getByTestId('memory-group-food')).toContainText('Sueles desayunar plátano');
    await expect(pattern).toBeHidden();
  });

  test('the preference of an AI menu: the card on the wait, and the next menu reads it (AC1, AC14)', async ({
    page,
  }) => {
    await page.addInitScript(
      ([plan, menu]) => {
        localStorage.setItem(plan, JSON.stringify({ plan: 'beta_lab' }));
        localStorage.setItem(menu, JSON.stringify({ stepMs: 4000, fail: null }));
      },
      [MOCK_PLAN_KEY, MOCK_MEAL_PLAN_KEY] as const,
    );
    await onboard(page, 'memory-menu@example.com');
    const ask = async () => {
      const food = await openTab(page, 'food');
      await food.getByTestId('food-meal-plan').click();
      const form = await screen(page, 'meal-plan-form');
      await form.getByTestId('meal-plan-preference').fill('Me gusta el picante');
      await form.getByTestId('meal-plan-submit').click();
      return screen(page, 'meal-plan-ai-waiting');
    };
    const wait = await ask();
    await expect(wait.getByTestId('memory-proposal-text')).toHaveText('Te gusta la comida picante');
    await wait.getByTestId('memory-remember').click();
    await expect(wait.getByTestId('memory-remembered')).toBeVisible();
    await wait.getByTestId('meal-plan-ai-cancel').click();
    await screen(page, 'meal-plan-form');
    await page.goBack();
    const next = await ask();
    await expect(next.getByTestId('meal-plan-ai-step-choosing')).toBeVisible();
    await expect(next.getByTestId('memory-proposal')).toBeHidden();
    const jobs = (await mockRecord<StoredRecord>(page))?.aiJobs ?? [];
    expect(jobs.map((job) => job.snapshot?.memories).filter((m) => m && m.length > 0)).toEqual([
      [{ category: 'food', text: 'Te gusta la comida picante' }],
    ]);
  });
});
