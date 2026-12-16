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
 * Voice dictation (spec 016) on the web mock build. The web has no microphone (the browser's
 * recognition would send the audio away), so these journeys use the scripted recognizer of the mock
 * build (`apps/app/src/lib/voice/fakeRecognizer.ts`): `__ptVoiceFake` is set before the app starts and
 * `__ptVoice` plays the phone's recognizer (words, silence, errors). The real recognition is checked on
 * the iPhone (AC12).
 */

interface VoiceFake {
  availability: 'available' | 'needs_download' | 'hidden';
  permission: boolean;
}

interface VoiceState {
  listening: boolean;
  starts: number;
  aborts: number;
  downloads: string[];
  lastOptions: Record<string, unknown> | null;
}

interface VoiceControl extends VoiceState {
  say: (transcript: string, isFinal?: boolean) => void;
  fail: (error: string) => void;
}

/** Applies from the next navigation; a later call replaces an earlier one. */
async function withVoice(page: Page, fake: VoiceFake): Promise<void> {
  await page.addInitScript((config) => {
    (globalThis as { __ptVoiceFake?: unknown }).__ptVoiceFake = config;
  }, fake);
}

const control = (page: Page) => ({
  say: (transcript: string, isFinal = false) =>
    page.evaluate(
      ([text, final]) =>
        (globalThis as unknown as { __ptVoice: VoiceControl }).__ptVoice.say(text, final),
      [transcript, isFinal] as const,
    ),
  fail: (error: string) =>
    page.evaluate(
      (code) => (globalThis as unknown as { __ptVoice: VoiceControl }).__ptVoice.fail(code),
      error,
    ),
  state: () =>
    page.evaluate((): VoiceState => {
      const v = (globalThis as unknown as { __ptVoice: VoiceControl }).__ptVoice;
      return {
        listening: v.listening,
        starts: v.starts,
        aborts: v.aborts,
        downloads: [...v.downloads],
        lastOptions: v.lastOptions,
      };
    }),
});

interface StoredRecord {
  mealItems: unknown[];
  aiUsage: { feature: string }[];
}

async function stored(page: Page): Promise<StoredRecord> {
  const record = await mockRecord<StoredRecord>(page);
  if (!record) throw new Error('No user in the mock backend');
  return record;
}

async function onboard(page: Page, email: string): Promise<void> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 30,
    height: { cm: '165' },
    weight: '60',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  await confirmSummary(page);
}

async function openAsk(page: Page): Promise<Locator> {
  const today = await openTab(page, 'today');
  await today.getByTestId('today-ask').click();
  return screen(page, 'ask-screen');
}

test.describe('voice dictation (spec 016)', () => {
  test('the assistant: no microphone on the web; with the recognizer the words join the typed text, stay editable and go only with "Enviar" (AC1, AC3, AC4, AC8, AC10)', async ({
    page,
  }) => {
    await onboard(page, 'voice@example.com');
    let ask = await openAsk(page);

    // AC1, AC10: the web build has no recognizer, so no button and no dictation hint.
    await expect(ask.getByTestId('ask-field')).toBeVisible();
    await expect(ask.getByTestId('dictate')).toHaveCount(0);
    await expect(ask.getByTestId('dictate-hint')).toHaveCount(0);

    // A cold navigation right after the onboarding needs the saved account (app.ts).
    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    await withVoice(page, { availability: 'available', permission: true });
    await page.reload();
    ask = await screen(page, 'ask-screen');
    await expect(ask.getByTestId('dictate')).toHaveText('Dictar');
    await expect(ask.getByTestId('dictate-hint')).toHaveText(
      'Toca «Dictar»: tu voz se transcribe en tu móvil y no se envía.',
    );

    // AC3, AC4: listening; the words arrive after what was typed.
    await ask.getByTestId('ask-field').fill('Una duda:');
    await ask.getByTestId('dictate').click();
    await expect(ask.getByTestId('dictate-stop')).toHaveText('Parar');
    await expect(ask.getByTestId('dictate-hint')).toHaveText('Escuchando…');
    const voice = control(page);
    await voice.say('cuánta proteína');
    await expect(ask.getByTestId('ask-field')).toHaveValue('Una duda: cuánta proteína');
    await voice.say('cuánta proteína necesito al día');
    await expect(ask.getByTestId('ask-field')).toHaveValue(
      'Una duda: cuánta proteína necesito al día',
    );

    // AC8: recognition on the device, without any recording.
    const { lastOptions } = await voice.state();
    expect(lastOptions).toMatchObject({ lang: 'es-ES', requiresOnDeviceRecognition: true });
    expect(lastOptions).not.toHaveProperty('recordingOptions');

    // AC4: a tap stops it; the text stays, editable, and nothing is sent.
    await ask.getByTestId('dictate-stop').click();
    await expect(ask.getByTestId('dictate')).toBeVisible();
    await expect(ask.getByTestId('ask-field')).toHaveValue(
      'Una duda: cuánta proteína necesito al día',
    );
    expect((await voice.state()).listening).toBe(false);
    await expect(ask.locator('[data-testid^="ask-entry-"]')).toHaveCount(0);
    expect((await stored(page)).aiUsage).toHaveLength(0);

    await ask.getByTestId('ask-field').fill('Una duda: ¿cuánta proteína necesito al día?');
    await ask.getByTestId('ask-send').click();
    const entry = ask.locator('[data-testid^="ask-entry-"]').last();
    await expect(entry.getByTestId('ask-question')).toHaveText(
      'Una duda: ¿cuánta proteína necesito al día?',
    );
    await expect(entry.getByTestId('ask-answer')).toContainText('1,4 y 2 g');
  });

  test('what can go wrong: a refused microphone, a failure, no speech, the silence, the limit and leaving the screen (AC2–AC5)', async ({
    page,
  }) => {
    await withVoice(page, { availability: 'available', permission: false });
    await onboard(page, 'voice-errors@example.com');
    let ask = await openAsk(page);
    const voice = control(page);

    // AC2: refused → the way to Settings; typing still works and nothing listens.
    await ask.getByTestId('dictate').click();
    await expect(ask.getByTestId('dictate-notice-denied')).toContainText(
      'Para dictar, permite el micrófono en Ajustes.',
    );
    await expect(ask.getByTestId('dictate-open-settings')).toHaveText('Abrir Ajustes');
    expect((await voice.state()).starts).toBe(0);
    await expect(ask.getByTestId('ask-field')).toBeEditable();

    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    await withVoice(page, { availability: 'available', permission: true });
    await page.reload();
    ask = await screen(page, 'ask-screen');

    // AC5: the microphone fails while listening.
    await ask.getByTestId('dictate').click();
    await expect(ask.getByTestId('dictate-stop')).toBeVisible();
    await voice.fail('mic_failed');
    await expect(ask.getByTestId('dictate-notice-mic_failed')).toHaveText(
      'No he podido usar el micrófono.',
    );
    await expect(ask.getByTestId('dictate')).toBeVisible();

    // AC5: no word at all → it stops by itself and says so; the field is untouched.
    await ask.getByTestId('dictate').click();
    await expect(ask.getByTestId('dictate-notice-mic_failed')).toHaveCount(0);
    await expect(ask.getByTestId('dictate-notice-no_speech')).toHaveText(
      'No te he oído. Prueba otra vez.',
      { timeout: 10_000 },
    );
    await expect(ask.getByTestId('ask-field')).toHaveValue('');

    // AC3: 3 seconds without new words stop it; the words stay.
    await ask.getByTestId('dictate').click();
    await voice.say('cuánto descanso entre series');
    await expect(ask.getByTestId('dictate')).toBeVisible({ timeout: 6_000 });
    await expect(ask.getByTestId('ask-field')).toHaveValue('cuánto descanso entre series');
    expect((await voice.state()).listening).toBe(false);

    // AC4: the field's limit (500) is never passed: the last whole word that fits, then it stops.
    const typed = 'x'.repeat(490);
    await ask.getByTestId('ask-field').fill(typed);
    await ask.getByTestId('dictate').click();
    await voice.say('una frase que ya no cabe');
    await expect(ask.getByTestId('dictate-notice-limit')).toHaveText(
      'Has llegado al límite de caracteres.',
    );
    await expect(ask.getByTestId('ask-field')).toHaveValue(`${typed} una frase`);
    expect((await voice.state()).listening).toBe(false);

    // AC3: leaving the screen stops listening.
    await ask.getByTestId('ask-field').fill('');
    await ask.getByTestId('dictate').click();
    await expect(ask.getByTestId('dictate-stop')).toBeVisible();
    const { aborts } = await voice.state();
    await ask.getByTestId('back-link').click();
    await screen(page, 'today-screen');
    await expect.poll(async () => (await voice.state()).listening).toBe(false);
    expect((await voice.state()).aborts).toBe(aborts + 1);
  });

  test('the button follows the field: off with the assistant offline; the meal sentence dictates offline and waits for "Preparar borrador" (AC6)', async ({
    page,
  }) => {
    await emulateOnlineState(page);
    await withVoice(page, { availability: 'available', permission: true });
    await onboard(page, 'voice-offline@example.com');
    const ask = await openAsk(page);
    await setOffline(page, true);
    await expect(ask.getByTestId('ask-offline')).toBeVisible();
    await expect(ask.getByTestId('dictate')).toBeDisabled();
    await setOffline(page, false);
    await expect(ask.getByTestId('dictate')).toBeEnabled();

    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    await page.goto('/food/add?describe=1');
    const meal = await screen(page, 'meal-describe');
    await expect(meal.getByTestId('meal-describe-text')).toBeVisible();
    await setOffline(page, true);
    await expect(meal.getByTestId('meal-describe-submit')).toBeDisabled();
    await meal.getByTestId('dictate').click();
    await control(page).say('dos huevos fritos y una tostada', true);
    await meal.getByTestId('dictate-stop').click();
    await expect(meal.getByTestId('meal-describe-text')).toHaveValue(
      'dos huevos fritos y una tostada',
    );
    await expect(meal.getByTestId('meal-describe-submit')).toBeDisabled();
    await setOffline(page, false);
    await expect(meal.getByTestId('meal-describe-submit')).toBeEnabled();
    expect((await stored(page)).mealItems).toHaveLength(0);
  });

  test('Android without the language model: "Descargar" opens the system download and nothing listens (AC7)', async ({
    page,
  }) => {
    await withVoice(page, { availability: 'needs_download', permission: true });
    await onboard(page, 'voice-download@example.com');
    // A cold navigation right after the onboarding needs the saved account (app.ts).
    await expect.poll(() => hasSavedAccount(page)).toBe(true);
    await page.goto('/training/describe');
    const workout = await screen(page, 'workout-describe');
    await expect(workout.getByTestId('dictate')).toHaveText('Dictar');
    await workout.getByTestId('dictate').click();
    await expect(workout.getByTestId('dictate-notice-download_needed')).toContainText(
      'Para dictar sin enviar tu voz, tu móvil tiene que descargar el idioma una vez.',
    );
    await workout.getByTestId('dictate-download').click();
    await expect(workout.getByTestId('dictate-notice-download_started')).toHaveText(
      'Descargando el idioma. Cuando termine, toca «Dictar».',
    );
    const state = await control(page).state();
    expect(state.downloads).toEqual(['es-ES']);
    expect(state.starts).toBe(0);
  });
});
