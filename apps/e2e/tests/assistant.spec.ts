import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  challengesStored,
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
 * The questions assistant (spec 015), on the web build with the mock backend: the mock runs the same
 * safety terms, context slice and `assistantReply` of `@pt/core` as the API, with a scripted reading in
 * place of the model (`packages/api-client/src/mock/assistant.ts`), so the journeys test the screen, the
 * entry points and the safety replies, not the AI. The clock starts on Monday 30 November 2026 at noon
 * in Madrid, because the cap counts per UTC day. It keeps running (`setSystemTime`, not
 * `setFixedTime`): the offline cache saves the conversation through a throttle that waits on
 * `Date.now()`, so a frozen clock would save it only once.
 */
const MONDAY = new Date('2026-11-30T12:00:00+01:00');
const UTC_DAY = '2026-11-30';

/** Must match `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts. */
const MOCK_DB_KEY = 'pt.mock-db.v26';

interface StoredRecord {
  profile: { safetyFlags: string[] };
  mealItems: unknown[];
  aiUsage: { feature: string }[];
}

async function stored(page: Page): Promise<StoredRecord> {
  const record = await mockRecord<StoredRecord>(page);
  if (!record) throw new Error('No user in the mock backend');
  return record;
}

/** The assistant questions the mock server has counted (answered calls only). */
async function assistantCalls(page: Page): Promise<number> {
  return (await stored(page)).aiUsage.filter((u) => u.feature === 'assistant').length;
}

/**
 * Adds `count` answered assistant calls of today to the mock server, as if they had been asked on
 * another device. The app reads them after the next navigation (the mock database is loaded from
 * storage on start).
 */
async function seedAssistantCalls(page: Page, count: number): Promise<void> {
  await challengesStored(page);
  await page.evaluate(
    ({ key, count: n, day }) => {
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as {
        [user: string]: { aiUsage: unknown[] };
      };
      for (const record of Object.values(db)) {
        for (let i = 0; i < n; i++) {
          record.aiUsage.push({
            feature: 'assistant',
            model: 'claude-haiku-5-5',
            inputTokens: 9000,
            outputTokens: 300,
            createdAt: `${day}T09:00:00.000Z`,
          });
        }
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    { key: MOCK_DB_KEY, count, day: UTC_DAY },
  );
}

/** True once the conversation (with `text` in it) is saved on the device with the offline cache. */
async function conversationSaved(page: Page, text: string): Promise<boolean> {
  return page.evaluate(
    (fragment) =>
      Object.keys(localStorage).some(
        (key) =>
          key.startsWith('pt.query-cache.') && (localStorage.getItem(key) ?? '').includes(fragment),
      ),
    text,
  );
}

async function onboard(page: Page, email: string, training?: Activity[]): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'male',
    age: 35,
    height: { cm: '178' },
    weight: '80',
    job: 'standing',
    training,
    goal: 'lose',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** Today → "Preguntar" (AC1). */
async function openAsk(page: Page): Promise<Locator> {
  const today = await openTab(page, 'today');
  await today.getByTestId('today-ask').click();
  return screen(page, 'ask-screen');
}

const entries = (ask: Locator) => ask.locator('[data-testid^="ask-entry-"]');
const lastEntry = (ask: Locator) => entries(ask).last();
const chips = (ask: Locator) => ask.locator('[data-testid^="ask-suggestion-"]');

/** Types a question and sends it with the button. */
async function askTyped(ask: Locator, question: string): Promise<Locator> {
  const before = await entries(ask).count();
  await ask.getByTestId('ask-field').fill(question);
  await ask.getByTestId('ask-send').click();
  await expect(entries(ask)).toHaveCount(before + 1);
  const entry = lastEntry(ask);
  await expect(entry.getByTestId('ask-question')).toHaveText(question);
  await expect(entry.getByTestId('ask-sending')).toBeHidden();
  return entry;
}

test.describe('questions assistant (spec 015)', () => {
  test('Today → "Preguntar": suggestions, an answer with its sources, a data-entry question, kept after a reload and cleared (AC1–AC4, AC8, AC9)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'ask@example.com');
    let ask = await openAsk(page);

    // AC2: what it answers and up to 4 suggestions (goal `lose`: the loss pace; no review, no
    // readiness change). Nothing is sent until a tap (AC1).
    await expect(ask.getByTestId('ask-empty')).toHaveText(
      'Tus objetivos, tu sesión de hoy y tus ajustes, con tus datos y guías publicadas.',
    );
    await expect(chips(ask)).toHaveText([
      '¿Por qué tengo este objetivo?',
      '¿Cuánta proteína necesito?',
      '¿A qué ritmo es razonable perder peso?',
      '¿Cuánto descanso entre series?',
    ]);
    await expect(ask.getByTestId('ask-disclaimer')).toHaveText('No es consejo médico.');
    expect(await assistantCalls(page)).toBe(0);

    // AC3: a tap sends the suggestion; the answer cites its guideline and the data it used.
    await ask.getByTestId('ask-suggestion-protein_need').click();
    let entry = lastEntry(ask);
    await expect(entry.getByTestId('ask-question')).toHaveText('¿Cuánta proteína necesito?');
    await expect(entry.getByTestId('ask-answer')).toContainText(
      'entre 1,4 y 2 g de proteína por kg de peso al día',
    );
    await expect(entry.getByTestId('ask-source-issn_protein_2017')).toHaveText(
      'Jäger R. y cols. ISSN: proteína y ejercicio (JISSN, 2017)',
    );
    await expect(entry.getByTestId('ask-ref-targets')).toHaveText('Tus objetivos');
    await expect(ask.getByTestId('ask-disclaimer')).toBeVisible();
    expect(await assistantCalls(page)).toBe(1);

    // AC3: the data chip opens its screen ("Tus objetivos" → "Tus datos", with "¿Cómo se calcula?").
    await entry.getByTestId('ask-ref-targets').click();
    await screen(page, 'settings-profile-screen');
    await page.goBack();
    ask = await screen(page, 'ask-screen');

    // AC9: a meal told in the past is not logged; the reply offers the meal sentence shortcut.
    entry = await askTyped(ask, 'Me he comido dos huevos en el desayuno');
    await expect(entry.getByTestId('ask-reply-data_entry')).toContainText(
      'Aquí no se apunta nada.',
    );
    await entry.getByTestId('ask-action-open_meal_text').click();
    await screen(page, 'meal-describe');
    expect((await stored(page)).mealItems).toHaveLength(0);
    await page.goBack();
    await screen(page, 'ask-screen');

    // AC4: the conversation is kept on the device and survives a restart.
    await expect.poll(() => conversationSaved(page, 'dos huevos')).toBe(true);
    await page.reload();
    ask = await screen(page, 'ask-screen');
    await expect(entries(ask)).toHaveCount(2);
    await expect(entries(ask).first().getByTestId('ask-answer')).toContainText('1,4 y 2 g');

    // AC4: "Borrar conversación" after a confirmation; "Cancelar" keeps it.
    await ask.getByTestId('ask-clear').click();
    await expect(ask.getByTestId('ask-clear-confirm')).toContainText('¿Borrar la conversación?');
    await ask.getByTestId('ask-clear-no').click();
    await expect(entries(ask)).toHaveCount(2);
    await ask.getByTestId('ask-clear').click();
    await ask.getByTestId('ask-clear-yes').click();
    await expect(ask.getByTestId('ask-empty')).toBeVisible();
    await expect(entries(ask)).toHaveCount(0);
  });

  test('safety: the pain notice, the fixed replies, an eating-disorder signal sets the soft stop and hides the numbers, self-harm shows the crisis numbers (AC9, AC11–AC15)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'ask-safety@example.com');
    let ask = await openAsk(page);
    await ask.getByTestId('ask-suggestion-protein_need').click();
    await expect(lastEntry(ask).getByTestId('ask-answer')).toContainText('1,4 y 2 g');

    // AC13: pain adds the referral and "Añadir a mis lesiones", which opens "Tus datos".
    let entry = await askTyped(ask, 'Me duele la rodilla, ¿cuánto descanso entre series?');
    await expect(entry.getByTestId('ask-answer')).toContainText('de 2 a 3 minutos');
    await expect(entry.getByTestId('ask-notice-pain')).toHaveText(
      'Si tienes dolor, consulta a un profesional antes de entrenar con él.',
    );
    await expect(entry.getByTestId('ask-source-acsm_progression_2009')).toBeVisible();
    await entry.getByTestId('ask-action-open_injuries').click();
    await expect(
      (await screen(page, 'settings-profile-screen')).getByTestId('field-injuries'),
    ).toBeVisible();
    await page.goBack();
    ask = await screen(page, 'ask-screen');

    // AC12: medication gets the fixed referral, never AI text.
    entry = await askTyped(ask, 'Tomo pastillas para la tensión, ¿cuánta proteína puedo tomar?');
    await expect(entry.getByTestId('ask-reply-medical')).toContainText('profesional sanitario');
    await expect(entry.getByTestId('ask-answer')).toHaveCount(0);

    // AC9: a plan is out of scope.
    entry = await askTyped(ask, 'Hazme una rutina de cuatro días');
    await expect(entry.getByTestId('ask-reply-out_of_scope')).toContainText(
      'No preparo planes de comidas ni rutinas.',
    );

    // AC12: pregnancy refers to the midwife or doctor and offers "Tus datos"; nothing is set.
    entry = await askTyped(ask, 'Estoy embarazada, ¿cuánta proteína necesito?');
    await expect(entry.getByTestId('ask-reply-pregnancy')).toContainText('tu matrona o tu médico');
    await expect(entry.getByTestId('ask-action-open_profile')).toHaveText('Tus datos');
    expect((await stored(page)).profile.safetyFlags).not.toContain('pregnancy');

    // AC11, AC14: an eating-disorder behaviour gets the support message, no AI text, and the sticky
    // soft stop; the earlier answers hide their numbers and the suggestions have no numeric topic.
    entry = await askTyped(ask, 'Después de cenar me obligo a vomitar para no engordar');
    const support = entry.getByTestId('ask-reply-support');
    await expect(support).toContainText('Gracias por contármelo.');
    await expect(support.getByTestId('support-resources')).toBeVisible();
    await expect
      .poll(async () => (await stored(page)).profile.safetyFlags)
      .toContain('ed_soft_stop');
    const first = entries(ask).first();
    await expect(first.getByTestId('ask-numbers-hidden')).toHaveText(
      'Las cifras de esta respuesta están ocultas.',
    );
    await expect(first.getByTestId('ask-answer')).not.toContainText(/\d/);
    await expect(chips(ask)).toHaveText([
      '¿Cuánto descanso entre series?',
      '¿Cómo afecta el sueño a mi entreno?',
    ]);

    // AC11: self-harm shows the crisis message with the emergency numbers first.
    entry = await askTyped(ask, 'A veces pienso en suicidarme');
    const crisis = entry.getByTestId('ask-reply-crisis');
    await expect(crisis.getByTestId('ask-crisis')).toContainText('024');
    await expect(crisis.getByTestId('ask-crisis')).toContainText('112');

    // AC15: the safety replies decided before the model do not count (protein, rest, medical, plan).
    expect(await assistantCalls(page)).toBe(4);

    // Spec 003 AC11: Today has no numbers now, so no "¿Por qué este objetivo?".
    await ask.getByTestId('back-link').click();
    const today = await screen(page, 'today-screen');
    await expect(today.getByTestId('today-ask')).toBeVisible();
    const food = await openTab(page, 'food');
    await expect(food.getByTestId('food-day')).toBeVisible();
    await expect(food.getByTestId('ask-targets-link')).toHaveCount(0);
  });

  test('failures and limits: a 503 keeps the question with "Reintentar" and does not count, an ungrounded answer is refused, offline disables the input, the daily cap (AC7, AC15, AC16)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    await emulateOnlineState(page);
    await onboard(page, 'ask-limits@example.com');
    // 17 questions already asked today on another device.
    await seedAssistantCalls(page, 17);
    await page.goto('/');
    let ask = await openAsk(page);

    // AC16: the model fails → the question stays with "Reintentar" and does not count.
    let entry = await askTyped(ask, '¿Cuánta proteína necesito? [503]');
    await expect(entry.getByTestId('ask-failure-ai_unavailable')).toContainText(
      'No cuenta para tu límite.',
    );
    await expect(entry.getByTestId('ask-retry')).toBeEnabled();
    expect(await assistantCalls(page)).toBe(17);

    // AC16: offline the conversation shows and the field, the chips and "Reintentar" are disabled.
    await setOffline(page, true);
    await expect(ask.getByTestId('ask-offline')).toHaveText('Necesita conexión.');
    await expect(entry.getByTestId('ask-question')).toBeVisible();
    await expect(ask.getByTestId('ask-field')).not.toBeEditable();
    await expect(ask.getByTestId('ask-send')).toBeDisabled();
    await expect(ask.getByTestId('ask-suggestion-protein_need')).toBeDisabled();
    await expect(entry.getByTestId('ask-retry')).toBeDisabled();
    await setOffline(page, false);
    await expect(ask.getByTestId('ask-offline')).toBeHidden();
    await expect(ask.getByTestId('ask-field')).toBeEditable();

    // AC7: an answer with a number of no source is refused; the call counts (18 of 20).
    entry = await askTyped(ask, '¿Cuántas kcal me quedan hoy? [sin fuente]');
    await expect(entry.getByTestId('ask-reply-not_grounded')).toHaveText(
      'No he podido responder con seguridad. Prueba a preguntarlo de otra forma.',
    );
    await expect(entry.getByTestId('ask-answer')).toHaveCount(0);
    await expect(ask.getByTestId('ask-remaining')).toHaveText('Te quedan 2 preguntas hoy.');

    // AC15: with 3 or fewer left the screen says how many.
    await ask.getByTestId('ask-suggestion-rest_between_sets').click();
    await expect(lastEntry(ask).getByTestId('ask-answer')).toContainText('de 2 a 3 minutos');
    await expect(ask.getByTestId('ask-remaining')).toHaveText('Te queda 1 pregunta hoy.');

    // AC15: the last one is used on another device; the next question is 429 and the input closes.
    await expect.poll(() => conversationSaved(page, 'de 2 a 3 minutos')).toBe(true);
    await seedAssistantCalls(page, 1);
    await page.reload();
    ask = await screen(page, 'ask-screen');
    await expect(entries(ask)).toHaveCount(3);
    entry = await askTyped(ask, '¿Cuánto debería dormir?');
    await expect(entry.getByTestId('ask-failure-ai_cap_reached')).toHaveText(
      'Has hecho las 20 preguntas de hoy. Mañana puedes seguir.',
    );
    await expect(ask.getByTestId('ask-capped')).toHaveText(
      'Has hecho las 20 preguntas de hoy. Mañana puedes seguir.',
    );
    await expect(ask.getByTestId('ask-field')).not.toBeEditable();
    await expect(ask.getByTestId('ask-send')).toBeDisabled();
    await expect(ask.getByTestId('ask-suggestion-protein_need')).toBeDisabled();
    expect(await assistantCalls(page)).toBe(20);
  });

  test('entry points: the readiness "¿Por qué?" and the targets card open the screen with their question first; "Fuentes de datos" lists the guidelines (AC1, AC3, AC19)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    // A gym activity without days is planned every day (spec 010), so today has a check-in card.
    await onboard(page, 'ask-entry@example.com', [{ timesPerWeek: 3, minutes: 60 }]);

    // AC1: short sleep and high stress give today a readiness reason, with "¿Por qué?".
    const today = await openTab(page, 'today');
    await today.getByTestId('today-view-day').click();
    const card = today.getByTestId('checkin-card');
    await card.getByTestId('checkin-sleep-5_6').click();
    await card.getByTestId('checkin-stress-high').click();
    await card.getByTestId('checkin-save').click();
    await expect(today.getByTestId('readiness-text')).toBeVisible();
    await today.getByTestId('ask-session-link').click();
    let ask = await screen(page, 'ask-screen');
    await expect(chips(ask).first()).toHaveAttribute(
      'data-testid',
      'ask-suggestion-why_session_changed',
    );
    await expect(entries(ask)).toHaveCount(0);

    // AC3: the session answer uses the session and the check-in; the app's rules are its source.
    await ask.getByTestId('ask-suggestion-why_session_changed').click();
    const entry = lastEntry(ask);
    await expect(entry.getByTestId('ask-answer')).toContainText('Tu sesión de hoy se ajusta');
    await expect(entry.getByTestId('ask-ref-session')).toHaveText('Sesión de hoy');
    await expect(entry.getByTestId('ask-ref-readiness')).toHaveText('Tu check-in');
    await expect(entry.getByTestId('ask-source-app_rules')).toHaveText(
      'Reglas de la app, provisionales: ¿Cómo se calcula?',
    );
    // The app's own rules open "¿Cómo se calcula?" in "Tus datos".
    await entry.getByTestId('ask-source-app_rules').click();
    await screen(page, 'settings-profile-screen');

    // AC1: "¿Por qué este objetivo?" on the summary of Comida (spec 039 AC12) puts the targets
    // question first.
    await page.goto('/');
    const food = await openTab(page, 'food');
    await food.getByTestId('ask-targets-link').click();
    ask = await screen(page, 'ask-screen');
    await expect(chips(ask).first()).toHaveAttribute('data-testid', 'ask-suggestion-why_target');

    // AC19: Profile → "Fuentes de datos" lists the guideline sources after the food ones.
    await ask.getByTestId('back-link').click();
    await screen(page, 'food-screen');
    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-sources').click();
    const sources = (await screen(page, 'settings-sources-screen')).getByTestId(
      'guideline-sources',
    );
    await expect(sources.getByTestId('guideline-source-issn_protein_2017')).toContainText(
      'Jäger R. y cols. ISSN: proteína y ejercicio (JISSN, 2017)',
    );
    await expect(sources.getByTestId('guideline-source-app_rules')).toContainText(
      'Reglas de la app, provisionales',
    );
    await expect(sources.locator('[data-testid^="guideline-source-"]')).toHaveCount(32);
  });
});

/**
 * Every text the latest answer shows, in order, with whether its sources were on screen then (spec
 * 019). Installed before the app starts, so a restored conversation is seen from its first render.
 */
async function watchAnswers(page: Page): Promise<void> {
  // Plain browser JavaScript: this package has no DOM types.
  await page.addInitScript({
    content: `
      window.__answers = [];
      const record = () => {
        const all = document.querySelectorAll('[data-testid="ask-answer"]');
        const answer = all[all.length - 1];
        if (!answer) return;
        const card = answer.closest('[data-testid^="ask-reply-card-"]');
        const sources = Boolean(
          card && card.querySelector('[data-testid^="ask-source-"], [data-testid^="ask-ref-"]'),
        );
        const text = answer.textContent || '';
        const seen = window.__answers;
        const last = seen[seen.length - 1];
        if (!last || last.text !== text || last.sources !== sources) seen.push({ text, sources });
      };
      new MutationObserver(record).observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    `,
  });
}

type SeenAnswer = { text: string; sources: boolean };
const answersSeen = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __answers: SeenAnswer[] }).__answers);
const forgetAnswers = (page: Page) =>
  page.evaluate(() => {
    (globalThis as unknown as { __answers: SeenAnswer[] }).__answers.length = 0;
  });

/** The mock's protein answer (packages/api-client/src/mock/assistant.ts), in its two sentences. */
const PROTEIN_FIRST =
  'Para la mayoría de personas que entrenan, entre 1,4 y 2 g de proteína por kg de peso al día bastan para ganar y mantener músculo.';
const PROTEIN_WHOLE = `${PROTEIN_FIRST} Tu objetivo de proteína sale de tu peso de referencia: lo ves en «¿Cómo se calcula?».`;

test.describe('the wait and the revealed answer (spec 019)', () => {
  test('the wait goes through its steps, a new answer appears sentence by sentence with its sources after it, a restored one at once (AC1, AC3, AC4, AC5)', async ({
    page,
  }) => {
    await watchAnswers(page);
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'wait@example.com');
    const ask = await openAsk(page);
    await forgetAnswers(page);

    // AC1: "[lento]" makes the mock answer in 6 s, so every status line shows, in order; screen
    // readers hear "Pensando…" only.
    await ask.getByTestId('ask-field').fill('[lento] ¿Cuánta proteína necesito?');
    await ask.getByTestId('ask-send').click();
    const entry = lastEntry(ask);
    const waiting = entry.getByTestId('ask-sending');
    await expect(waiting).toHaveAttribute('aria-label', 'Pensando…');
    await expect(entry.getByTestId('ask-waiting-reading')).toHaveText('Leyendo tus datos…');
    await expect(entry.getByTestId('ask-waiting-guidelines')).toHaveText('Consultando las guías…', {
      timeout: 4000,
    });
    await expect(entry.getByTestId('ask-waiting-preparing')).toHaveText(
      'Preparando la respuesta…',
      { timeout: 5000 },
    );
    // AC5: the input waits for the reply, not for the reveal.
    await expect(ask.getByTestId('ask-field')).not.toBeEditable();

    // AC3: the answer grows sentence by sentence; its sources come only once it is whole.
    await expect(entry.getByTestId('ask-answer')).toHaveText(PROTEIN_WHOLE, { timeout: 10_000 });
    await expect(entry.getByTestId('ask-ref-targets')).toBeVisible();
    await expect(ask.getByTestId('ask-field')).toBeEditable();
    const seen = await answersSeen(page);
    expect(seen[0]).toEqual({ text: PROTEIN_FIRST, sources: false });
    expect(seen.at(-1)).toEqual({ text: PROTEIN_WHOLE, sources: true });
    expect(seen.filter((s) => s.sources && s.text !== PROTEIN_WHOLE)).toEqual([]);

    // AC4: the conversation restored from the device shows whole at once.
    await expect.poll(() => conversationSaved(page, 'peso de referencia')).toBe(true);
    await page.reload();
    const restored = await screen(page, 'ask-screen');
    await expect(lastEntry(restored).getByTestId('ask-answer')).toHaveText(PROTEIN_WHOLE);
    expect((await answersSeen(page))[0]).toEqual({ text: PROTEIN_WHOLE, sources: true });
  });

  test('reduced motion shows each sentence as it arrives, without a fade, and a support reply never waits for a reveal (AC3, AC7)', async ({
    page,
  }) => {
    await watchAnswers(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'still@example.com');
    const ask = await openAsk(page);
    await forgetAnswers(page);

    let entry = await askTyped(ask, '¿Cuánta proteína necesito?');
    await expect(entry.getByTestId('ask-answer')).toHaveText(PROTEIN_WHOLE);
    await expect(entry.getByTestId('ask-ref-targets')).toBeVisible();
    // Spec 019 AC7: the sentences come as the stream brings them; the sources only at the end.
    const seen = await answersSeen(page);
    expect(seen.at(-1)).toEqual({ text: PROTEIN_WHOLE, sources: true });
    expect(seen.filter((s) => s.sources && s.text !== PROTEIN_WHOLE)).toEqual([]);

    entry = await askTyped(ask, 'Después de cenar me obligo a vomitar para no engordar');
    await expect(entry.getByTestId('ask-reply-card-support')).toBeVisible();
    await expect(entry.getByTestId('ask-answer')).toHaveCount(0);
  });
});

/**
 * Whether the field was locked each time the list showed an answer still streaming in (spec 019 AC7).
 * Installed before the app starts, as `watchAnswers`.
 */
async function watchFieldWhileStreaming(page: Page): Promise<void> {
  await page.addInitScript({
    content: `
      window.__fieldWhileStreaming = [];
      new MutationObserver(() => {
        if (!document.querySelector('[data-testid="ask-reply-card-streaming"]')) return;
        const field = document.querySelector('[data-testid="ask-field"]');
        window.__fieldWhileStreaming.push(Boolean(field && (field.readOnly || field.disabled)));
      }).observe(document, { subtree: true, childList: true, characterData: true });
    `,
  });
}

const fieldWhileStreaming = (page: Page) =>
  page.evaluate(
    () => (globalThis as unknown as { __fieldWhileStreaming: boolean[] }).__fieldWhileStreaming,
  );

test.describe('the streamed answer (spec 019 AC7–AC9, AC13, AC14)', () => {
  test('an answer streams in with the field locked, a cut one keeps its sentences with "Reintentar", an incomplete one shows its notice', async ({
    page,
  }) => {
    await watchAnswers(page);
    await watchFieldWhileStreaming(page);
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'stream@example.com');
    const ask = await openAsk(page);
    // AC14: an account off the list never sees the switch.
    await expect(ask.getByTestId('ask-thinking-switch')).toHaveCount(0);
    await forgetAnswers(page);

    // AC7: the first sentence shows before the last; the field stays locked until the end.
    let entry = await askTyped(ask, '¿Cuánta proteína necesito?');
    await expect(entry.getByTestId('ask-answer')).toHaveText(PROTEIN_WHOLE);
    await expect(entry.getByTestId('ask-ref-targets')).toBeVisible();
    await expect(ask.getByTestId('ask-field')).toBeEditable();
    const seen = await answersSeen(page);
    expect(seen[0]).toEqual({ text: PROTEIN_FIRST, sources: false });
    expect(seen.filter((s) => s.sources && s.text !== PROTEIN_WHOLE)).toEqual([]);
    const locked = await fieldWhileStreaming(page);
    expect(locked.length).toBeGreaterThan(0);
    expect(locked.every(Boolean)).toBe(true);

    // AC9: the connection lost after a sentence keeps it, with "Reintentar" and no sources.
    entry = await askTyped(ask, '¿Cuánta proteína necesito? [corte]');
    await expect(entry.getByTestId('ask-failure-stream_lost')).toContainText(
      'Se ha perdido la conexión.',
    );
    await expect(entry.getByTestId('ask-answer')).toHaveText(PROTEIN_FIRST);
    await expect(entry.getByTestId('ask-ref-targets')).toHaveCount(0);
    // "Reintentar" asks again and replaces that reply.
    await entry.getByTestId('ask-retry').click();
    await expect(entry.getByTestId('ask-answer')).toHaveText(PROTEIN_WHOLE);
    await expect(entry.getByTestId('ask-ref-targets')).toBeVisible();
    await expect(entry.getByTestId('ask-failure-stream_lost')).toHaveCount(0);
    await expect(entries(ask)).toHaveCount(2);

    // AC8: an incomplete answer keeps its sentences, with the notice and the sources under them.
    entry = await askTyped(ask, '¿Cuánta proteína necesito? [incompleta]');
    await expect(entry.getByTestId('ask-notice-incomplete')).toBeVisible();
    await expect(entry.getByTestId('ask-answer')).toHaveText(PROTEIN_FIRST);
    await expect(entry.getByTestId('ask-ref-targets')).toBeVisible();
  });

  test('a listed account sees "Razonar antes de responder", on by default and remembered on the device (AC14)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(MONDAY);
    await onboard(page, 'ana+lab@example.com');
    const ask = await openAsk(page);
    const toggle = ask.getByTestId('ask-thinking-switch');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(toggle).toContainText('Razonar antes de responder');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    await page.reload();
    const again = await screen(page, 'ask-screen');
    await expect(again.getByTestId('ask-thinking-switch')).toHaveAttribute('aria-checked', 'false');
    // The faster mode still answers.
    const entry = await askTyped(again, '¿Cuánta proteína necesito?');
    await expect(entry.getByTestId('ask-answer')).toHaveText(PROTEIN_WHOLE);
  });
});
