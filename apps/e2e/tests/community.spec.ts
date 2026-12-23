import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  hasSavedAccount,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/**
 * Community recipes (spec 026), on the web build with the mock backend: several accounts take turns in
 * one browser, as on the professional journeys (spec 022). The mock keeps every account in one
 * storage key, so what one publishes the next one finds; the human's `community:review` is the storage
 * key `MOCK_COMMUNITY_REVIEW_KEY` (D18).
 */

/** Must match `MOCK_DB_KEY` and `MOCK_COMMUNITY_REVIEW_KEY` in packages/api-client/src/mock. */
const MOCK_DB_KEY = 'pt.mock-db.v24';
const MOCK_COMMUNITY_REVIEW_KEY = 'pt.mock-community-review.v1';

interface StoredRecord {
  email: string | null;
  customFoods: { id: string; name: string; origin: string }[];
  mealItems: { label: string; deleted: boolean; nutrients: { kcal: number } }[];
  favourites: { foodId: string }[];
  /** Spec 026: by recipe id. */
  publications: Record<string, unknown>;
}

/** What the mock backend has stored for one account. */
async function recordOf(page: Page, email: string): Promise<StoredRecord | undefined> {
  return page.evaluate(
    ([key, target]) => {
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, StoredRecord>;
      return Object.values(db).find((record) => record.email === target);
    },
    [MOCK_DB_KEY, email] as const,
  );
}

/** The account's food log as [label, kcal] (the snapshot of each entry). */
async function loggedOf(page: Page, email: string): Promise<[string, number][]> {
  const record = await recordOf(page, email);
  return (record?.mealItems ?? [])
    .filter((item) => !item.deleted)
    .map((item) => [item.label, Math.round(item.nutrients.kcal)]);
}

async function onboard(page: Page, email: string): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
    age: 32,
    height: { cm: '165' },
    weight: '60',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  const today = await confirmSummary(page);
  // A cold navigation before the account is saved on the device starts from the onboarding.
  await expect.poll(() => hasSavedAccount(page)).toBe(true);
  return today;
}

/** Back to the tabs from any screen (a stacked screen has no tab bar), then the tab. */
async function openTabFresh(page: Page, tab: 'food' | 'profile'): Promise<Locator> {
  await page.goto('/');
  await screen(page, 'today-screen');
  return openTab(page, tab);
}

/** Out of the account from Perfil. */
async function signOut(page: Page): Promise<void> {
  const profile = await openTabFresh(page, 'profile');
  await profile.getByTestId('sign-out').click();
  await screen(page, 'sign-in-screen');
}

/** Signs out and in with another account that has done the onboarding. */
async function switchTo(page: Page, email: string): Promise<void> {
  await signOut(page);
  await signInWithEmail(page, email);
  await screen(page, 'today-screen');
}

/** The add screen, opened from the breakfast of the Food tab. */
async function openAdd(page: Page): Promise<Locator> {
  const food = await openTabFresh(page, 'food');
  await food.getByTestId('meal-breakfast-add').click();
  return screen(page, 'food-add-screen');
}

/** "Añadir ingrediente" → the picker → a catalog food found by name → "Añadir a la receta". */
async function addIngredient(page: Page, query: string, key: string): Promise<Locator> {
  await (await screen(page, 'recipe-form')).getByTestId('recipe-add-ingredient').click();
  const picker = await screen(page, 'food-pick-screen');
  await picker.getByTestId('food-search').fill(query);
  await picker.getByTestId('food-results').getByTestId(`food-${key}-open`).click();
  await (await screen(page, 'portion-sheet')).getByTestId('portion-submit').click();
  return screen(page, 'recipe-form');
}

/** A recipe of spec 020 with two catalog ingredients (a glass of milk and a banana), not logged. */
async function createRecipe(page: Page, name: string): Promise<void> {
  const add = await openAdd(page);
  await add.getByTestId('recipe-open').click();
  const form = await screen(page, 'recipe-form');
  await form.getByTestId('recipe-name').fill(name);
  await addIngredient(page, 'leche', 'c-leche-semidesnatada');
  await (await addIngredient(page, 'platano', 'b-platano')).getByTestId('recipe-submit').click();
  await (await screen(page, 'portion-sheet')).getByTestId('portion-cancel').click();
  await screen(page, 'food-add-screen');
  // Stored by the mock before the next cold navigation.
  await expect
    .poll(() =>
      page.evaluate(
        ([key, recipe]) =>
          (localStorage.getItem(key) ?? '').includes(`"name":${JSON.stringify(recipe)}`),
        [MOCK_DB_KEY, name] as const,
      ),
    )
    .toBe(true);
}

/** The recipe screen of one of the user's recipes: "Mis alimentos" → its sheet → "Editar". */
async function openOwnRecipe(page: Page, name: string): Promise<Locator> {
  const add = await openAdd(page);
  await add.getByTestId('food-mine').getByText(name, { exact: true }).click();
  await (await screen(page, 'portion-sheet')).getByTestId('custom-food-edit').click();
  const form = await screen(page, 'recipe-form');
  await expect(form.getByTestId('recipe-name')).toHaveValue(name);
  return form;
}

/** "Recetas" beside the Food tab's title (AC5, D23). */
async function openRecipes(page: Page): Promise<Locator> {
  const food = await openTabFresh(page, 'food');
  await food.getByTestId('food-recipes').click();
  return screen(page, 'community-screen');
}

/** A card of the list by the recipe's name (not the "Quitar de guardadas" button inside it). */
function cardOf(list: Locator, name: string): Locator {
  return list
    .locator('[data-testid^="community-card-"]:not([data-testid$="-unsave"])')
    .filter({ hasText: name });
}

/** Finds the recipe in "Comunidad" by its name and opens its screen. */
async function openCommunityRecipe(page: Page, query: string, name: string): Promise<Locator> {
  const list = await openRecipes(page);
  await list.getByTestId('community-search').fill(query);
  await cardOf(list, name).click();
  const recipe = await screen(page, 'community-recipe-screen');
  await expect(recipe.getByTestId('community-recipe-name')).toHaveText(name);
  return recipe;
}

/** "Denunciar" on the recipe's screen: a reason, an optional note, "Enviar" (AC11). */
async function report(page: Page, recipe: Locator, reason: string, note?: string): Promise<void> {
  await recipe.getByTestId('community-recipe-report').click();
  const sheet = await screen(page, 'report-sheet');
  await sheet.getByTestId(`report-reason-${reason}`).click();
  if (note) await sheet.getByTestId('report-note').fill(note);
  await sheet.getByTestId('report-submit').click();
  const gone = await screen(page, 'community-recipe-unavailable');
  await expect(gone.getByTestId('community-recipe-gone')).toContainText('Gracias por avisarnos');
}

/** The id of the account's recipe (its own food), from the mock's storage. */
async function recipeIdOf(page: Page, email: string, name: string): Promise<string> {
  const record = await recordOf(page, email);
  const recipe = record?.customFoods.find((f) => f.origin === 'recipe' && f.name === name);
  if (!recipe) throw new Error(`No recipe "${name}" for ${email}`);
  return recipe.id;
}

test.describe('community recipes (spec 026)', () => {
  test('an author publishes; another user finds the recipe, rates, saves, copies and logs it; withdrawn, it is "No disponible" (AC1–AC3, AC5, AC8, AC9)', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const AUTHOR = 'lucia@example.com';
    const READER = 'pablo@example.com';
    const NAME = 'Batido de plátano';

    await onboard(page, AUTHOR);
    await createRecipe(page, NAME);

    // AC1: "Publicar en la comunidad" on the recipe screen, then the sheet with the alias and what shows.
    let form = await openOwnRecipe(page, NAME);
    await expect(form.getByTestId('recipe-community')).toContainText('Otras personas podrán verla');
    await form.getByTestId('recipe-publish').click();
    const sheet = await screen(page, 'publish-sheet');
    await expect(sheet.getByTestId('publish-visibility')).toContainText(
      'nunca tu nombre ni tu email',
    );
    await expect(sheet.getByTestId('publish-visibility')).toContainText(
      'Puedes retirarla cuando quieras',
    );

    // AC2: the field says what to change and nothing is published.
    await sheet.getByTestId('publish-alias').fill('lu');
    await sheet.getByTestId('publish-submit').click();
    await expect(sheet).toContainText('Usa de 3 a 24 letras');
    await sheet.getByTestId('publish-alias').fill('lucia_cocina');
    await sheet.getByTestId('publish-description').fill('Pídeme más en lucia@example.com');
    await sheet.getByTestId('publish-submit').click();
    await expect(sheet).toContainText('No puede llevar emails');
    expect((await recordOf(page, AUTHOR))?.publications).toEqual({});

    await sheet.getByTestId('publish-description').fill('Un batido para después de entrenar.');
    await sheet.getByTestId('publish-steps').fill('Pela el plátano.\nBátelo con la leche fría.');
    await sheet.getByTestId('publish-meals-breakfast').click();
    await sheet.getByTestId('publish-meals-afternoon_snack').click();
    await sheet.getByTestId('publish-diet-vegetarian').click();
    await sheet.getByTestId('publish-prep').fill('5');
    await sheet.getByTestId('publish-submit').click();

    // AC3: "Publicada" with its stars and saves, and "Retirar de la comunidad".
    form = await screen(page, 'recipe-form');
    await expect(form.getByTestId('recipe-community-done')).toHaveText('Receta publicada.');
    await expect(form.getByTestId('recipe-community-status')).toHaveText('Publicada');
    await expect(form.getByTestId('recipe-community-stats')).toHaveText(
      'Sin valoraciones · Aún no la ha guardado nadie',
    );
    await expect(form.getByTestId('recipe-withdraw')).toBeVisible();

    // AC5: another account finds it in "Recetas" → "Comunidad" by name.
    await signOut(page);
    await onboard(page, READER);
    let list = await openRecipes(page);
    await expect(list.getByTestId('community-source-community')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await list.getByTestId('community-search').fill('plátano');
    await expect(list.getByTestId('community-count')).toHaveText('1 receta');
    let card = cardOf(list, NAME);
    await expect(card).toContainText('@lucia_cocina');
    await expect(card).toContainText('5 min');
    await expect(card.getByTestId('card-rating')).toHaveText('Sin valoraciones');
    await expect(card.getByTestId('card-numbers')).toContainText('kcal');
    await expect(card.getByTestId('card-numbers')).toContainText('g de proteína por ración');
    // Every ingredient comes from the catalog: its allergens are known (AC7).
    await expect(card.getByTestId('card-unchecked')).toHaveCount(0);

    // AC8: the screen.
    await card.click();
    let recipe = await screen(page, 'community-recipe-screen');
    await expect(recipe.getByTestId('community-recipe-name')).toHaveText(NAME);
    await expect(recipe.getByTestId('community-recipe-byline')).toContainText('@lucia_cocina');
    await expect(recipe.getByTestId('community-recipe-byline')).toContainText('5 min');
    await expect(recipe.getByTestId('community-recipe-description')).toHaveText(
      'Un batido para después de entrenar.',
    );
    await expect(recipe.getByTestId('community-recipe-ingredients')).toContainText(
      'Leche semidesnatada',
    );
    await expect(recipe.getByTestId('community-recipe-ingredients')).toContainText('Plátano');
    await expect(recipe.getByTestId('community-recipe-steps')).toContainText(
      'Bátelo con la leche fría.',
    );
    await expect(recipe.getByTestId('community-recipe-diets')).toContainText('vegetariana');
    await expect(recipe.getByTestId('community-recipe-value-kcal')).toBeVisible();
    await expect(recipe.getByTestId('community-recipe-report')).toBeVisible();

    // AC9: the stars, a second rating replacing the first, and "Quitar mi valoración".
    const stars = recipe.getByTestId('community-recipe-stars');
    await stars.getByTestId('community-recipe-stars-star-4').click();
    await expect(stars.getByTestId('community-recipe-stars-summary')).toHaveText(
      '4 de 5 · 1 valoración',
    );
    await expect(stars.getByTestId('community-recipe-stars-mine')).toHaveText(
      'Tu valoración: 4 estrellas de 5',
    );
    await stars.getByTestId('community-recipe-stars-star-5').click();
    await expect(stars.getByTestId('community-recipe-stars-summary')).toHaveText(
      '5 de 5 · 1 valoración',
    );
    await stars.getByTestId('community-recipe-stars-remove').click();
    await expect(stars.getByTestId('community-recipe-stars-summary')).toHaveText(
      'Sin valoraciones',
    );
    await stars.getByTestId('community-recipe-stars-star-4').click();
    await expect(stars.getByTestId('community-recipe-stars-summary')).toHaveText(
      '4 de 5 · 1 valoración',
    );

    // AC8: "Guardar" toggles the favourite of spec 005.
    await recipe.getByTestId('community-recipe-save').click();
    await expect(recipe.getByTestId('community-recipe-save')).toHaveText('✓ Guardada');
    await expect(recipe.getByTestId('community-recipe-saves')).toHaveText('Guardada 1 vez');

    // "Hacer una copia" opens the copy, one of the user's recipes: "Basada en una receta de @alias",
    // not published (D28).
    await recipe.getByTestId('community-recipe-copy').click();
    form = await screen(page, 'recipe-form');
    await expect(form.getByTestId('recipe-based-on')).toHaveText(
      'Basada en una receta de @lucia_cocina',
    );
    await expect(form.getByTestId('recipe-name')).toHaveValue(NAME);
    await expect(form.getByTestId('recipe-publish')).toHaveText('Publicar en la comunidad');
    await form.getByTestId('recipe-cancel').click();
    recipe = await screen(page, 'community-recipe-screen');
    await expect(recipe.getByTestId('community-recipe-copied')).toHaveText(
      'Ya tienes una copia en tus recetas.',
    );
    await expect(recipe.getByTestId('community-recipe-open-copy')).toBeVisible();

    // "Añadir al registro": the add screen on one serving.
    await recipe.getByTestId('community-recipe-add').click();
    await (await screen(page, 'portion-sheet')).getByTestId('portion-submit').click();
    const add = await screen(page, 'food-add-screen');
    await expect(add.getByTestId('food-added')).toContainText(`${NAME} · 1 ración`);
    // Stored by the mock before the next cold navigation.
    await expect.poll(() => loggedOf(page, READER)).toHaveLength(1);
    const logged = await loggedOf(page, READER);
    expect(logged[0]?.[0]).toBe(NAME);
    expect(logged[0]?.[1]).toBeGreaterThan(0);

    // "Guardadas" lists it.
    list = await openRecipes(page);
    await list.getByTestId('community-source-saved').click();
    card = cardOf(list, NAME);
    await expect(card.getByTestId('card-saved')).toBeVisible();
    await expect(card.getByTestId('card-rating')).toHaveText('4 de 5 · 1 valoración');

    // The author sees the rating and the save; their own recipe cannot be rated (AC9).
    await switchTo(page, AUTHOR);
    form = await openOwnRecipe(page, NAME);
    await expect(form.getByTestId('recipe-community-stats')).toHaveText(
      '4 de 5 · 1 valoración · Guardada 1 vez',
    );

    // AC3: withdrawn after a confirmation.
    await form.getByTestId('recipe-withdraw').click();
    await expect(form.getByTestId('recipe-withdraw-confirm')).toContainText(
      'Lo que otros ya registraron o planificaron no cambia',
    );
    await form.getByTestId('recipe-withdraw-yes').click();
    await expect(form.getByTestId('recipe-withdrawn')).toHaveText(
      'La receta ya no está en la comunidad.',
    );
    await expect(form.getByTestId('recipe-publish')).toHaveText('Publicar en la comunidad');

    // AC3: gone from the community and the search; "No disponible" among the saved ones (D16); the log
    // keeps its snapshot.
    await switchTo(page, READER);
    list = await openRecipes(page);
    await list.getByTestId('community-search').fill('plátano');
    await expect(list.getByTestId('community-empty')).toHaveText('Ninguna receta con «plátano».');
    await list.getByTestId('community-search').fill('');
    await list.getByTestId('community-source-saved').click();
    card = cardOf(list, NAME);
    await expect(card).toContainText('No disponible');
    await card.getByTestId(/-unsave$/).click();
    await expect(list.getByTestId('community-empty')).toBeVisible();
    await expect.poll(async () => (await recordOf(page, READER))?.favourites.length).toBe(0);
    expect(await loggedOf(page, READER)).toEqual(logged);
  });

  test('three reports send a recipe to review; removed with a reason, it goes back to review once changed (AC2, AC11–AC13)', async ({
    page,
  }) => {
    test.setTimeout(360_000);
    const AUTHOR = 'marta@example.com';
    const NAME = 'Batido de leche y plátano';
    const REPORTERS = [
      { email: 'reporta1@example.com', reason: 'spam', note: 'Es publicidad.' },
      { email: 'reporta2@example.com', reason: 'inappropriate' },
      { email: 'reporta3@example.com', reason: 'dangerous' },
    ] as const;

    await onboard(page, AUTHOR);
    await createRecipe(page, NAME);
    let form = await openOwnRecipe(page, NAME);
    await form.getByTestId('recipe-publish').click();
    let sheet = await screen(page, 'publish-sheet');
    await sheet.getByTestId('publish-alias').fill('chef_marta');
    await sheet.getByTestId('publish-description').fill('Para la merienda.');
    await sheet.getByTestId('publish-submit').click();
    form = await screen(page, 'recipe-form');
    await expect(form.getByTestId('recipe-community-status')).toHaveText('Publicada');
    const recipeId = await recipeIdOf(page, AUTHOR, NAME);

    // AC2: an alias taken (its normalised form) is refused on the alias screen.
    await signOut(page);
    await onboard(page, REPORTERS[0].email);
    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-alias').click();
    const alias = await screen(page, 'settings-alias-screen');
    await expect(alias.getByTestId('alias-value')).toHaveText('Aún no tienes alias');
    await alias.getByTestId('alias-input').fill('Chef_Marta');
    await alias.getByTestId('alias-submit').click();
    await expect(alias).toContainText('Ese alias ya lo usa otra persona');
    await expect(alias.getByTestId('alias-value')).toHaveText('Aún no tienes alias');

    // AC11: the first reporter saves it, then reports it with a note: hidden for them at once, and
    // "No disponible" among their saved ones (D16).
    let recipe = await openCommunityRecipe(page, 'leche y plátano', NAME);
    await recipe.getByTestId('community-recipe-save').click();
    await expect(recipe.getByTestId('community-recipe-save')).toHaveText('✓ Guardada');
    await recipe.getByTestId('community-recipe-report').click();
    const reportSheet = await screen(page, 'report-sheet');
    await reportSheet.getByTestId('report-submit').click();
    await expect(reportSheet).toContainText('Elige un motivo.');
    await reportSheet.getByTestId('report-cancel').click();
    recipe = await screen(page, 'community-recipe-screen');
    await report(page, recipe, REPORTERS[0].reason, REPORTERS[0].note);
    const list = await openRecipes(page);
    await list.getByTestId('community-search').fill('leche y plátano');
    await expect(list.getByTestId('community-empty')).toBeVisible();
    await list.getByTestId('community-search').fill('');
    await list.getByTestId('community-source-saved').click();
    await expect(cardOf(list, NAME)).toContainText('No disponible');

    // Two more accounts report it: still in the community after the second one.
    await signOut(page);
    await onboard(page, REPORTERS[1].email);
    recipe = await openCommunityRecipe(page, 'leche y plátano', NAME);
    await report(page, recipe, REPORTERS[1].reason);
    await signOut(page);
    await onboard(page, REPORTERS[2].email);
    recipe = await openCommunityRecipe(page, 'leche y plátano', NAME);
    await report(page, recipe, REPORTERS[2].reason);

    // AC12: the third report sends it to review: the author sees "En revisión" and can still withdraw.
    await switchTo(page, AUTHOR);
    form = await openOwnRecipe(page, NAME);
    await expect(form.getByTestId('recipe-community-in_review')).toContainText('En revisión');
    await expect(form.getByTestId('recipe-community-in_review')).toContainText(
      'La estamos revisando',
    );
    await expect(form.getByTestId('recipe-withdraw')).toBeVisible();

    // AC13: the review removes it with a reason, read by the author.
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
      MOCK_COMMUNITY_REVIEW_KEY,
      JSON.stringify({ reviews: [{ recipeId, action: 'remove', reason: 'Publicidad' }] }),
    ] as const);
    // Applied on the next call that reads the account: the cold navigation of `openOwnRecipe`.
    form = await openOwnRecipe(page, NAME);
    await expect(form.getByTestId('recipe-community-status')).toHaveText(
      'Retirada por moderación: Publicidad',
    );
    await expect(form.getByTestId('recipe-community-removed')).toContainText(
      'cambia la receta o sus textos',
    );

    // AC13: published again unchanged is refused; with new texts it goes to review.
    await form.getByTestId('recipe-publish').click();
    sheet = await screen(page, 'publish-sheet');
    await expect(sheet.getByTestId('publish-alias-as')).toHaveText('Publicarás como @chef_marta.');
    await expect(sheet.getByTestId('publish-description')).toHaveValue('Para la merienda.');
    await sheet.getByTestId('publish-submit').click();
    await expect(sheet.getByTestId('publish-error')).toHaveText(
      'Cambia la receta o sus textos antes de publicarla de nuevo.',
    );
    await sheet.getByTestId('publish-description').fill('Para la merienda, con leche fría.');
    await sheet.getByTestId('publish-submit').click();
    form = await screen(page, 'recipe-form');
    await expect(form.getByTestId('recipe-community-status')).toHaveText('En revisión');
  });
});
