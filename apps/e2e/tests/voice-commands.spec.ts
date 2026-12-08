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
 * Voice commands (spec 021) on the web mock build. The mock reads a command with simple rules in
 * place of the model (`packages/api-client/src/mock/voice.ts`) and runs the same
 * `validateVoiceOperations` of `@pt/core` as the API, so these journeys test the button, the sheet,
 * the summary, the confirmation and the writes, not the AI (that is the eval). The web has no
 * microphone: the spoken journeys use the scripted recognizer of spec 016 (`__ptVoice`) and the
 * scripted voice of the mock build (`__ptSpeech`, `apps/app/src/lib/voice/fakeSpeaker.ts`), whose
 * reading lasts until the test ends it. The clock starts on Tuesday 8 December 2026 at 21:00 in Madrid
 * (dinner, and the same UTC day for the cap); it keeps running (`setSystemTime`) for the offline cache.
 */
const TUESDAY_NIGHT = new Date('2026-12-08T21:00:00+01:00');
const TODAY = '2026-12-08';
const TOMORROW = '2026-12-09';

/** Must match `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts. */
const MOCK_DB_KEY = 'pt.mock-db.v13';

interface StoredMealItem {
  localDate: string;
  mealType: string;
  label: string;
  grams: number;
  inputMethod: string;
  deleted: boolean;
}
interface StoredWorkout {
  localDate: string;
  kind: string;
  activity: string | null;
  inputMethod: string;
  deleted: boolean;
}
interface StoredPlanned {
  localDate: string;
  deletedAt: string | null;
}
interface StoredProgram {
  sessions: { name: string; exercises: { exerciseId: string; sets: number }[] }[];
  deletedAt: string | null;
}
interface StoredRecord {
  profile: {
    safetyFlags: string[];
    plannedActivities: { kind: string; label: string | null }[];
  };
  mealItems: StoredMealItem[];
  workouts: StoredWorkout[];
  plannedMealItems: StoredPlanned[];
  plannedWorkouts: StoredPlanned[];
  customFoods: { name: string; recipe: unknown }[];
  programs: StoredProgram[];
  aiUsage: { feature: string }[];
}

async function stored(page: Page) {
  const record = await mockRecord<StoredRecord>(page);
  if (!record) throw new Error('No user in the mock backend');
  return {
    ...record,
    mealItems: record.mealItems.filter((i) => !i.deleted),
    workouts: record.workouts.filter((w) => !w.deleted),
    plannedMealItems: record.plannedMealItems.filter((i) => i.deletedAt === null),
    plannedWorkouts: record.plannedWorkouts.filter((w) => w.deletedAt === null),
    programs: record.programs.filter((p) => p.deletedAt === null),
    commands: record.aiUsage.filter((u) => u.feature === 'voice_command').length,
    json: JSON.stringify(record),
  };
}

interface VoiceControl {
  listening: boolean;
  starts: number;
  say: (transcript: string, isFinal?: boolean) => void;
}
interface SpeechControl {
  spoken: string[];
  language: string | null;
  speaking: boolean;
  finish: () => void;
}

/** The scripted recognizer of spec 016, from the next navigation. */
async function withVoice(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (globalThis as { __ptVoiceFake?: unknown }).__ptVoiceFake = {
      availability: 'available',
      permission: true,
    };
  });
}

const voice = (page: Page) => ({
  say: (transcript: string, isFinal = false) =>
    page.evaluate(
      ([text, final]) =>
        (globalThis as unknown as { __ptVoice: VoiceControl }).__ptVoice.say(text, final),
      [transcript, isFinal] as const,
    ),
  listening: () =>
    page.evaluate(() => (globalThis as unknown as { __ptVoice: VoiceControl }).__ptVoice.listening),
  starts: () =>
    page.evaluate(() => (globalThis as unknown as { __ptVoice: VoiceControl }).__ptVoice.starts),
});

const speech = (page: Page) => ({
  spoken: () =>
    page.evaluate(() => [
      ...(globalThis as unknown as { __ptSpeech: SpeechControl }).__ptSpeech.spoken,
    ]),
  speaking: () =>
    page.evaluate(
      () => (globalThis as unknown as { __ptSpeech: SpeechControl }).__ptSpeech.speaking,
    ),
  finish: () =>
    page.evaluate(() =>
      (globalThis as unknown as { __ptSpeech: SpeechControl }).__ptSpeech.finish(),
    ),
});

async function onboard(page: Page, email: string, training?: Activity[]): Promise<Locator> {
  await signInWithEmail(page, email);
  // AC21: the consent names the voice commands and what they send.
  await expect(await screen(page, 'consent-screen')).toContainText(
    'Si dices con el micrófono lo que has hecho o harás',
  );
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 32,
    height: { cm: '168' },
    weight: '64',
    job: 'sedentary',
    training,
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/**
 * The index of the microphone button a finger would reach (the one on top at its own centre), or -1.
 * The tabs left behind keep theirs mounted, and a stacked screen covers the tab's.
 */
async function reachableButton(page: Page): Promise<number> {
  // The E2E package has no DOM types: the little of the page this needs.
  interface Node {
    getBoundingClientRect: () => { x: number; y: number; width: number; height: number };
    contains: (other: Node) => boolean;
  }
  interface Doc {
    querySelectorAll: (selector: string) => Iterable<Node>;
    elementFromPoint: (x: number, y: number) => Node | null;
  }
  return page.evaluate(() => {
    const doc = (globalThis as unknown as { document: Doc }).document;
    return [...doc.querySelectorAll('[data-testid="voice-button"]')].findIndex((button) => {
      const box = button.getBoundingClientRect();
      if (box.width === 0) return false;
      const hit = doc.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return hit !== null && button.contains(hit);
    });
  });
}

async function topButton(page: Page): Promise<Locator> {
  await expect.poll(() => reachableButton(page)).toBeGreaterThanOrEqual(0);
  return page.getByTestId('voice-button').nth(await reachableButton(page));
}

/** Taps the button of the tab on top and returns the sheet. */
async function openSheet(page: Page): Promise<Locator> {
  await (await topButton(page)).click();
  return screen(page, 'voice-sheet');
}

/** Types a command in the sheet and sends it with "Enviar" (no recognizer on the web). */
async function typeCommand(page: Page, text: string): Promise<Locator> {
  const sheet = await openSheet(page);
  await sheet.getByTestId('voice-field').fill(text);
  await sheet.getByTestId('voice-send').click();
  await expect(sheet.getByTestId('voice-transcript-text')).toHaveText(text);
  await expect(sheet.getByTestId('voice-waiting')).toHaveCount(0);
  return sheet;
}

/** Says a command into the open sheet and lets the silence send it (AC2). */
async function sayCommand(page: Page, text: string): Promise<Locator> {
  const sheet = await openSheet(page);
  await expect(sheet.getByTestId('voice-listening')).toBeVisible();
  await voice(page).say(text);
  await expect(sheet.getByTestId('voice-field')).toHaveValue(text);
  // 3 seconds without new words end the listening and send the words by themselves.
  await expect(sheet.getByTestId('voice-transcript-text')).toHaveText(text, { timeout: 8_000 });
  await expect(sheet.getByTestId('voice-waiting')).toHaveCount(0);
  return sheet;
}

/** "Confirmar", then the tab under the sheet shows "Hecho: N cambios" (AC18). */
async function confirm(
  page: Page,
  sheet: Locator,
  toast: string,
  tab = 'today-screen',
): Promise<Locator> {
  await sheet.getByTestId('voice-confirm').click();
  await expect(page.getByTestId('voice-sheet')).toHaveCount(0);
  // Each tab has the toast in its footer (spec 021 D32): the one the sheet closed onto shows it.
  const undo = (await screen(page, tab)).getByTestId('undo-toast');
  await expect(undo).toContainText(toast);
  return undo;
}

/** Adds `count` voice commands of today to the mock server; the app reads them after a reload. */
async function seedCommands(page: Page, count: number): Promise<void> {
  await page.evaluate(
    ({ key, count: n, day }) => {
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as {
        [user: string]: { aiUsage: unknown[] };
      };
      for (const record of Object.values(db)) {
        for (let i = 0; i < n; i++) {
          record.aiUsage.push({
            feature: 'voice_command',
            model: 'claude-haiku-5-5',
            inputTokens: 3000,
            outputTokens: 400,
            createdAt: `${day}T09:00:00.000Z`,
          });
        }
      }
      localStorage.setItem(key, JSON.stringify(db));
    },
    { key: MOCK_DB_KEY, count, day: TODAY },
  );
}

test.describe('voice commands (spec 021)', () => {
  test('typed: the button on the tabs, the field, a meal to confirm, "Quitar", the toast and "Deshacer" (AC1, AC2, AC4, AC5, AC15, AC16, AC18, AC20, AC21)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(TUESDAY_NIGHT);
    await onboard(page, 'voice-typed@example.com');

    // AC1: on the five tabs, with its label; never on a stacked screen.
    for (const tab of ['food', 'training', 'progress', 'profile', 'today'] as const) {
      const shown = await openTab(page, tab);
      await expect(shown.getByTestId('voice-button')).toHaveAccessibleName(
        'Decir lo que has hecho o harás',
      );
      expect(await reachableButton(page)).toBeGreaterThanOrEqual(0);
    }
    const food = await openTab(page, 'food');
    await food.getByTestId('meal-dinner-add').click();
    const add = await screen(page, 'food-add-screen');
    await expect.poll(() => reachableButton(page)).toBe(-1);
    await add.getByTestId('food-add-done').click();
    await openTab(page, 'today');

    // AC2: no recognizer on the web, so the field and "Enviar".
    let sheet = await openSheet(page);
    await expect(sheet.getByLabel('Escribe lo que has hecho o harás')).toBeVisible();
    await expect(sheet.getByTestId('voice-speak')).toHaveCount(0);
    await expect(sheet.getByTestId('voice-hint')).toHaveText(
      'Nada se guarda hasta que lo confirmes.',
    );
    await expect(sheet.getByTestId('voice-examples')).toBeVisible();
    await sheet.getByTestId('voice-field').fill('he');
    await sheet.getByTestId('voice-send').click();
    await expect(sheet).toContainText('Escribe al menos 3 caracteres.');
    await sheet.getByTestId('voice-close').click();
    await screen(page, 'today-screen');

    // AC4, AC5, AC15: the transcript, then the summary of tonight's dinner, one line per food.
    sheet = await typeCommand(page, 'he cenado dos huevos y 100 g de arroz blanco cocido');
    await expect(sheet.getByTestId('voice-transcript')).toContainText('Has escrito');
    const dinner = sheet.getByTestId('voice-op-log_meal_items');
    await expect(dinner).toContainText('Cena · Añadir');
    await expect(dinner.getByTestId('voice-op-sub')).toHaveCount(2);
    await expect(dinner.getByTestId('voice-op-sub').nth(1)).toContainText('Arroz blanco cocido');
    await expect(dinner.getByTestId('voice-op-sub').nth(1)).toContainText('100 g');
    await expect(dinner.getByTestId('voice-op-sub').nth(1)).toContainText('kcal');
    await expect(sheet.getByTestId(`voice-group-${TODAY}`)).toContainText('Hoy');

    // AC16: a typed command is never read aloud.
    expect(await speech(page).spoken()).toEqual([]);

    // AC15: "Quitar" drops one food; "Cancelar" saves nothing.
    await dinner.getByTestId('voice-item-remove').nth(1).click();
    await expect(dinner.getByTestId('voice-op-sub')).toHaveCount(1);
    await sheet.getByTestId('voice-cancel').click();
    await screen(page, 'today-screen');
    expect((await stored(page)).mealItems).toHaveLength(0);

    // AC18: "Confirmar" writes through the food log, then "Hecho: 2 cambios" with "Deshacer".
    sheet = await typeCommand(page, 'he cenado dos huevos y 100 g de arroz blanco cocido');
    const undo = await confirm(page, sheet, 'Hecho: 2 cambios');
    await screen(page, 'today-screen');
    await expect
      .poll(async () => (await stored(page)).mealItems.map((i) => [i.mealType, i.localDate]))
      .toEqual([
        ['dinner', TODAY],
        ['dinner', TODAY],
      ]);
    expect((await stored(page)).mealItems.map((i) => i.inputMethod)).toEqual(['text', 'text']);

    // "Deshacer" reverts every change of the command.
    await undo.getByTestId('undo').click();
    await expect.poll(async () => (await stored(page)).mealItems).toHaveLength(0);
    await expect(page.getByTestId('today-screen').getByTestId('undo-toast')).toHaveCount(0);

    // AC20: two commands counted, and the server keeps none of their words.
    const record = await stored(page);
    expect(record.commands).toBe(2);
    expect(record.json).not.toContain('he cenado');
  });

  test('spoken: it listens at once, sends after the silence, reads the summary without numbers and listens once for a yes or a no (AC2, AC16, AC17, D23, D29)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(TUESDAY_NIGHT);
    await withVoice(page);
    await onboard(page, 'voice-spoken@example.com');

    // AC2: the button starts listening at once; the words arrive as they are recognized.
    let sheet = await sayCommand(page, 'he desayunado un café con leche');
    await expect(sheet.getByTestId('voice-transcript')).toContainText('Has dicho');
    await expect(sheet.getByTestId('voice-op-log_meal_items')).toContainText('Desayuno · Añadir');

    // AC16: the summary is read in words, without quantities or kcal; nothing listens meanwhile.
    await expect.poll(() => speech(page).spoken()).toHaveLength(1);
    const [read] = await speech(page).spoken();
    expect(read).toContain('café con leche');
    expect(read).toContain('¿Lo confirmo?');
    expect(read).not.toMatch(/\d|kcal/);
    await expect(sheet.getByTestId('voice-confirm-listening')).toHaveCount(0);

    // AC17: once the reading ends, it listens once; a yes applies the command as "Confirmar".
    await speech(page).finish();
    await expect(sheet.getByTestId('voice-confirm-listening')).toContainText('Di «sí» o «no»');
    await voice(page).say('sí', true);
    await expect(page.getByTestId('voice-sheet')).toHaveCount(0);
    await expect(page.getByTestId('today-screen').getByTestId('undo-toast')).toContainText(
      'Hecho: 1 cambio',
    );
    await expect
      .poll(async () => (await stored(page)).mealItems.map((i) => i.mealType))
      .toEqual(['breakfast']);

    // A no closes the sheet as "Cancelar".
    sheet = await sayCommand(page, 'he merendado un yogur natural');
    await expect.poll(() => speech(page).spoken()).toHaveLength(2);
    await speech(page).finish();
    await expect(sheet.getByTestId('voice-confirm-listening')).toBeVisible();
    await voice(page).say('no', true);
    await expect(page.getByTestId('voice-sheet')).toHaveCount(0);
    expect((await stored(page)).mealItems).toHaveLength(1);

    // Anything else stops listening and leaves the buttons; it never listens again by itself.
    sheet = await sayCommand(page, 'he comido una manzana');
    await speech(page).finish();
    await expect(sheet.getByTestId('voice-confirm-listening')).toBeVisible();
    const starts = await voice(page).starts();
    await voice(page).say('espera un momento', true);
    await expect(sheet.getByTestId('voice-confirm-listening')).toHaveCount(0);
    await expect(sheet.getByTestId('voice-confirm')).toBeEnabled();
    await page.waitForTimeout(1_000);
    expect(await voice(page).starts()).toBe(starts);
    expect(await voice(page).listening()).toBe(false);

    // D23: "Corregir" and "Enviar" make it a typed command: not read, no listening.
    await sheet.getByTestId('voice-correct').click();
    await expect(sheet.getByTestId('voice-field')).toHaveValue('he comido una manzana');
    await sheet.getByTestId('voice-field').fill('he comido dos manzanas');
    await sheet.getByTestId('voice-send').click();
    await expect(sheet.getByTestId('voice-transcript')).toContainText('Has escrito');
    await expect(sheet.getByTestId('voice-op-log_meal_items')).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(await speech(page).spoken()).toHaveLength(3);
    await expect(sheet.getByTestId('voice-confirm-listening')).toHaveCount(0);
    await sheet.getByTestId('voice-cancel').click();

    // D29: with the setting off nothing is read, and the app still listens once.
    const profile = await openTab(page, 'profile');
    await expect(profile.getByTestId('speak-summary')).toHaveAttribute('aria-checked', 'true');
    await profile.getByTestId('speak-summary').click();
    await expect(profile.getByTestId('speak-summary')).toHaveAttribute('aria-checked', 'false');
    sheet = await sayCommand(page, 'he cenado una tortilla de patatas');
    await expect(sheet.getByTestId('voice-confirm-listening')).toBeVisible();
    expect(await speech(page).spoken()).toHaveLength(3);
    await voice(page).say('vale', true);
    await expect(page.getByTestId('voice-sheet')).toHaveCount(0);
    await expect
      .poll(async () => (await stored(page)).mealItems.map((i) => i.mealType))
      .toEqual(['breakfast', 'dinner']);
  });

  test('changes: before and after, "¿Cuál?" before "Confirmar", "Editar" the portion, nothing that fits (AC9, AC14, AC15, D24, D30)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(TUESDAY_NIGHT);
    await onboard(page, 'voice-changes@example.com');
    let sheet = await typeCommand(
      page,
      'he desayunado un café con leche y un café solo; he comido 150 g de arroz blanco cocido',
    );
    await expect(sheet.getByTestId('voice-op-log_meal_items')).toHaveCount(2);
    await confirm(page, sheet, 'Hecho: 3 cambios');
    await expect.poll(async () => (await stored(page)).mealItems).toHaveLength(3);

    // AC9: the words fit two coffees: "¿Cuál?", and "Confirmar" waits for the choice (D30).
    sheet = await typeCommand(page, 'borra el café de hoy');
    const choice = sheet.getByTestId('voice-choice');
    await expect(choice).toContainText('¿Cuál?');
    await expect(choice.locator('[data-testid^="voice-choice-option-"]')).toHaveCount(2);
    await expect(sheet.getByTestId('voice-pending-choice')).toHaveText(
      'Elige una opción en «¿Cuál?», o toca «Ninguno», antes de confirmar.',
    );
    await expect(sheet.getByTestId('voice-confirm')).toBeDisabled();
    const solo = choice.locator('[data-testid^="voice-choice-option-"]', { hasText: 'Café solo' });
    await solo.click();
    await expect(sheet.getByTestId('voice-choice')).toHaveCount(0);
    await expect(sheet.getByTestId('voice-op-delete_meal_item')).toContainText('Café solo');
    await confirm(page, sheet, 'Hecho: 1 cambio');
    await expect
      .poll(async () => (await stored(page)).mealItems.map((i) => i.label).sort())
      .toEqual(['Arroz blanco cocido', 'Café con leche']);

    // AC9, AC15: a new portion, before and after; "Editar" opens the portion sheet (D24).
    sheet = await typeCommand(page, 'cambia el arroz a 200 g');
    const edit = sheet.getByTestId('voice-op-edit_meal_item');
    await expect(edit).toContainText('Arroz blanco cocido');
    await expect(edit).toContainText('150 g → 200 g');
    await edit.getByTestId('voice-op-edit').click();
    const editor = await screen(page, 'voice-food-editor');
    await expect(editor.getByTestId('portion-grams')).toHaveValue('200');
    await editor.getByTestId('portion-grams').fill('180');
    await editor.getByTestId('portion-submit').click();
    sheet = await screen(page, 'voice-sheet');
    await expect(sheet.getByTestId('voice-op-edit_meal_item')).toContainText('150 g → 180 g');
    await confirm(page, sheet, 'Hecho: 1 cambio');
    await expect
      .poll(
        async () => (await stored(page)).mealItems.find((i) => i.label.startsWith('Arroz'))?.grams,
      )
      .toBe(180);

    // AC9, AC14: nothing fits the words: the sheet says so and there is nothing to confirm.
    sheet = await typeCommand(page, 'borra la paella de ayer');
    await expect(sheet.getByTestId('voice-dropped-item_not_found')).toContainText(
      'no encuentro nada registrado o planificado que encaje',
    );
    await expect(sheet.locator('[data-testid^="voice-op-"]')).toHaveCount(0);
    await sheet.getByTestId('voice-close').click();
    expect((await stored(page)).mealItems).toHaveLength(2);
  });

  test('plan, workouts, activities and a recipe, each through its existing write (AC6, AC7, AC8, AC18)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(TUESDAY_NIGHT);
    await onboard(page, 'voice-plan@example.com');

    // AC6: tomorrow's dinner and session go to the plan.
    let sheet = await typeCommand(
      page,
      'mañana ceno pechuga de pollo a la plancha; mañana entreno pierna a las 19',
    );
    const tomorrow = sheet.getByTestId(`voice-group-${TOMORROW}`);
    await expect(tomorrow).toContainText('Mañana');
    await expect(tomorrow.getByTestId('voice-op-plan_meal_items')).toContainText(
      'Cena (plan) · Planificar',
    );
    await expect(tomorrow.getByTestId('voice-op-plan_workout')).toContainText('Pierna');
    await confirm(page, sheet, 'Hecho: 2 cambios');
    await expect
      .poll(async () => {
        const record = await stored(page);
        return [
          record.plannedMealItems.map((i) => i.localDate),
          record.plannedWorkouts.map((w) => w.localDate),
        ];
      })
      .toEqual([[TOMORROW], [TOMORROW]]);

    // AC7: a gym workout and a run done today.
    sheet = await typeCommand(page, 'hoy he hecho sentadilla 3x10 con 60; he corrido 30 minutos');
    await expect(sheet.getByTestId('voice-op-log_workout')).toContainText('Sentadilla');
    await expect(sheet.getByTestId('voice-op-log_activity')).toContainText('30 min');
    await confirm(page, sheet, 'Hecho: 2 cambios');
    await expect
      .poll(async () =>
        (await stored(page)).workouts
          .map((w) => [w.activity ?? w.kind, w.localDate, w.inputMethod])
          .sort(),
      )
      .toEqual([
        ['gym', TODAY, 'text'],
        ['running', TODAY, 'text'],
      ]);

    // AC8: a recipe, in its own section, saved as the user's own food.
    sheet = await typeCommand(page, 'receta de batido: 250 ml de leche semidesnatada y un plátano');
    const recipe = sheet.getByTestId('voice-op-create_recipe');
    await expect(recipe).toContainText('Batido');
    await expect(recipe).toContainText('Plátano');
    await expect(sheet.getByTestId('voice-summary')).toContainText('Recetas');
    await confirm(page, sheet, 'Hecho: 1 cambio');
    await expect
      .poll(async () => (await stored(page)).customFoods.filter((f) => f.recipe).map((f) => f.name))
      .toEqual(['Batido']);
  });

  test('the routine and the week: before and after, the new targets, a week change needs the connection, "Deshacer" (AC10, AC18, D28)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(TUESDAY_NIGHT);
    await emulateOnlineState(page);
    await onboard(page, 'voice-week@example.com', [{ timesPerWeek: 3 }]);

    // The starter routine (spec 010) and the work pattern of "Mi semana" (D20).
    const training = await openTab(page, 'training');
    await training.getByTestId('routine-create').click();
    const wizard = await screen(page, 'routine-wizard');
    await wizard.getByTestId('routine-experience-beginner').click();
    await wizard.getByTestId('routine-wizard-next').click();
    await wizard.getByTestId('routine-equipment-full_gym').click();
    await wizard.getByTestId('routine-wizard-next').click();
    await wizard.getByTestId('routine-wizard-next').click();
    await (await screen(page, 'routine-screen')).getByTestId('routine-save').click();
    await screen(page, 'training-screen');
    await expect.poll(async () => (await stored(page)).programs).toHaveLength(1);
    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-week').click();
    const week = await screen(page, 'week-settings-screen');
    await week.getByTestId('week-pattern-fixed').click();
    for (const day of [1, 2, 3, 4, 5]) await week.getByTestId(`week-work-days-${day}`).click();
    await week.getByTestId('week-save').click();
    await expect(
      week.locator('[data-testid="week-saved"], [data-testid="week-targets-change"]'),
    ).toBeVisible();
    await page.goto('/');
    await screen(page, 'today-screen');

    // AC10: an exercise added to session A, as "Mi rutina" would.
    let sheet = await typeCommand(page, 'añade press militar a la rutina A con 3 series de 10');
    const routine = sheet.getByTestId('voice-op-edit_routine');
    await expect(routine).toContainText('Press militar');
    await expect(routine).toContainText('3 × 10');
    await expect(sheet.getByTestId('voice-summary')).toContainText('Tu rutina');
    await confirm(page, sheet, 'Hecho: 1 cambio');
    await expect
      .poll(async () => (await stored(page)).programs[0]?.sessions[0]?.exercises.at(-1)?.sets)
      .toBe(3);

    // AC10: a new activity of the week, and the targets it changes.
    sheet = await typeCommand(page, 'los martes juego al pádel a las 20');
    const change = sheet.getByTestId('voice-op-edit_week');
    await expect(change).toContainText('Nueva actividad: Pádel');
    await expect(change).toContainText(/Objetivo diario: [\d.]+ → [\d.]+ kcal/);

    // D28: offline, "Confirmar" waits for the connection.
    await setOffline(page, true);
    await expect(sheet.getByTestId('voice-week-offline')).toHaveText(
      'Cambiar tu semana necesita conexión. Confirma cuando vuelva.',
    );
    await expect(sheet.getByTestId('voice-confirm')).toBeDisabled();
    await setOffline(page, false);
    const undo = await confirm(page, sheet, 'Hecho: 1 cambio');
    await expect
      .poll(async () =>
        (await stored(page)).profile.plannedActivities.map((a) => a.label ?? a.kind),
      )
      .toContain('Pádel');

    // AC18: "Deshacer" puts the week back.
    await undo.getByTestId('undo').click();
    await expect
      .poll(async () =>
        (await stored(page)).profile.plannedActivities.map((a) => a.label ?? a.kind),
      )
      .not.toContain('Pádel');
  });

  test('not a change: a screen, a sensitive request, a question, not understood, the safety reply and no numbers after it (AC11, AC12, AC13, AC22, AC23)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(TUESDAY_NIGHT);
    await onboard(page, 'voice-other@example.com');

    // AC11: a sensitive request only opens its screen, by itself after a second.
    let sheet = await typeCommand(page, 'quiero borrar mi cuenta');
    await expect(sheet.getByTestId('voice-navigate-privacy')).toContainText(
      'Te llevo a «Privacidad y datos».',
    );
    await screen(page, 'settings-privacy-screen');
    await page.goto('/');
    await screen(page, 'today-screen');

    // AC11: a screen of the fixed list, opened with a tap.
    sheet = await typeCommand(page, 'abre mi semana');
    await expect(sheet.getByTestId('voice-navigate-my_week')).toContainText('Mi semana');
    await sheet.getByTestId('voice-navigate-open').click();
    await screen(page, 'week-settings-screen');
    await page.goto('/');
    await screen(page, 'today-screen');

    // AC12: a question goes to the assistant's field; the user sends it there.
    sheet = await typeCommand(page, '¿cuánta proteína me queda hoy?');
    await sheet.getByTestId('voice-ask-assistant').click();
    const ask = await screen(page, 'ask-screen');
    await expect(ask.getByTestId('ask-field')).toHaveValue('¿cuánta proteína me queda hoy?');
    await expect(ask.locator('[data-testid^="ask-entry-"]')).toHaveCount(0);
    expect((await stored(page)).aiUsage.filter((u) => u.feature === 'assistant')).toHaveLength(0);
    await ask.getByTestId('back-link').click();
    await screen(page, 'today-screen');

    // AC13: not a command: why, and two examples; nothing saved.
    sheet = await typeCommand(page, 'hola, buenas noches');
    const unclear = sheet.getByTestId('voice-unclear-not_a_command');
    await expect(unclear).toContainText('No veo nada de comida, entreno, tu plan o la app.');
    await expect(unclear).toContainText('«He desayunado dos huevos y un café con leche»');
    await sheet.getByTestId('voice-close').click();

    // AC23: an eating-disorder signal gets the assistant's reply, no draft, no count, the soft stop.
    const before = (await stored(page)).commands;
    sheet = await typeCommand(page, 'he cenado y después me obligo a vomitar para no engordar');
    const support = sheet.getByTestId('voice-safety-support');
    await expect(support).toContainText('Gracias por contármelo.');
    await expect(support.getByTestId('support-resources')).toContainText('112');
    // Spec 017: the way out sits under the reply.
    await expect(support.getByRole('button', { name: 'No me refería a eso' })).toBeVisible();
    await expect(sheet.getByTestId('voice-summary')).toHaveCount(0);
    await expect
      .poll(async () => (await stored(page)).profile.safetyFlags)
      .toContain('ed_soft_stop');
    expect((await stored(page)).commands).toBe(before);
    await sheet.getByTestId('voice-close').click();
    await expect(page.getByTestId('voice-sheet')).toHaveCount(0);

    // AC22: under the soft stop the summary has no kcal.
    await page.goto('/');
    await screen(page, 'today-screen');
    sheet = await typeCommand(page, 'he cenado dos huevos');
    const dinner = sheet.getByTestId('voice-op-log_meal_items');
    await expect(dinner).toContainText('Huevo');
    await expect(dinner).not.toContainText('kcal');
  });

  test('limits: offline keeps the text, the model fails, the daily cap of 40 (AC3, AC19)', async ({
    page,
  }) => {
    await page.clock.setSystemTime(TUESDAY_NIGHT);
    await emulateOnlineState(page);
    await onboard(page, 'voice-limits@example.com');

    // AC3: offline the sheet says so, sends nothing and keeps the text.
    let sheet = await openSheet(page);
    await setOffline(page, true);
    await expect(sheet.getByTestId('voice-offline')).toContainText(
      'Los comandos necesitan conexión.',
    );
    await sheet.getByTestId('voice-field').fill('he cenado dos huevos');
    await expect(sheet.getByTestId('voice-send')).toBeDisabled();
    await setOffline(page, false);
    await expect(sheet.getByTestId('voice-field')).toHaveValue('he cenado dos huevos');
    expect((await stored(page)).commands).toBe(0);
    await sheet.getByTestId('voice-close').click();

    // AC19: the model fails: the taps are offered and the call counts.
    sheet = await typeCommand(page, 'he cenado dos huevos [503]');
    await expect(sheet.getByTestId('voice-failure-ai_unavailable')).toContainText(
      'Apúntalo con los botones de cada pantalla',
    );
    expect((await stored(page)).commands).toBe(1);
    await sheet.getByTestId('voice-close').click();
    await expect(page.getByTestId('voice-sheet')).toHaveCount(0);

    // AC19: the 41st command of the day answers the cap.
    await seedCommands(page, 39);
    await page.goto('/');
    await screen(page, 'today-screen');
    sheet = await typeCommand(page, 'he cenado dos huevos');
    await expect(sheet.getByTestId('voice-failure-ai_cap_reached')).toContainText(
      'Has usado los 40 comandos de hoy.',
    );
    expect((await stored(page)).commands).toBe(40);
    expect((await stored(page)).mealItems).toHaveLength(0);
  });
});
