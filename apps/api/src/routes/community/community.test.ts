import {
  AliasResponseSchema,
  ApiErrorSchema,
  CommunityListResponseSchema,
  CommunityRecipeResponseSchema,
  CONSENT_VERSION,
  DishWithRatingResponseSchema,
  ExportResponseSchema,
  FoodSchema,
  OwnRecipeResponseSchema,
  PublicationResponseSchema,
  RatingResponseSchema,
  type CommunityListResponse,
  type CustomFoodUpsertRequest,
  type PublicationRequest,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DISH,
  FOOD,
  NOW,
  OTHER_USER_ID,
  TODAY,
  USER_ID,
  catalogFixture,
  createTestApp,
  dishFixture,
  profileInput,
} from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;
/** A second user: the community's reader. */
let other: string;

const RECIPE = '76000000-0000-4000-8000-000000000001';
const RECIPE_2 = '76000000-0000-4000-8000-000000000002';
const COPY = '76000000-0000-4000-8000-0000000000c1';
const YOGURT = '77000000-0000-4000-8000-000000000001';
const ITEM = '78000000-0000-4000-8000-000000000001';
const UNKNOWN = '76000000-0000-4000-8000-0000000000ff';
const RID = (n: number) => `79000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const USER = (n: number) => `7a000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** The catalog with curated allergens and origins (spec 025), as the import sets them. */
function curatedCatalog() {
  const tags: Record<string, string[]> = {
    [FOOD.egg]: ['en:eggs'],
    [FOOD.milk]: ['en:milk'],
    [FOOD.goatMilk]: ['en:milk'],
    [FOOD.bread]: ['en:gluten'],
  };
  const dairyEgg = new Set<string>([FOOD.egg, FOOD.milk, FOOD.goatMilk]);
  return catalogFixture().map((food) => ({
    ...food,
    allergens: tags[food.id] ?? [],
    allergensCurated: true,
    dietOrigin: dairyEgg.has(food.id) ? ('dairy_egg' as const) : ('plant' as const),
  }));
}

async function signIn(userId: string) {
  const token = await t.tokens.sign({ sub: userId });
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION }, token);
  return token;
}

beforeEach(async () => {
  t = await createTestApp();
  const dishes = dishFixture();
  t.store.catalog = [...curatedCatalog(), ...dishes.foods];
  t.store.dishes = dishes.dishes;
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  await t.call('PUT', '/me/profile', profileInput());
  other = await signIn(OTHER_USER_ID);
  await t.call('PUT', '/me/profile', profileInput(), other);
});

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());
const listOf = async (res: Response) => CommunityListResponseSchema.parse(await res.json());
const ids = (list: CommunityListResponse) => list.recipes.map((r) => r.id);

/** 2 medium eggs and 50 g of milk, 2 servings: 88.5 kcal and 7.8 g of protein a serving. */
const tortilla = (over: Partial<RecipeUpsertRequest> = {}): RecipeUpsertRequest => ({
  name: 'Tortilla francesa',
  unit: 'g',
  servings: 2,
  totalQuantity: null,
  ingredients: [
    {
      kind: 'food',
      id: '75000000-0000-4000-8000-000000000001',
      foodId: FOOD.egg,
      portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 2 },
    },
    {
      kind: 'food',
      id: '75000000-0000-4000-8000-000000000002',
      foodId: FOOD.milk,
      portion: { kind: 'grams', grams: 50 },
    },
  ],
  servingIds: {
    one: '74000000-0000-4000-8000-000000000001',
    whole: '74000000-0000-4000-8000-000000000002',
  },
  locale: 'es',
  ...over,
});

/** 4 eggs and bread, 1 serving: 27.9 g of protein in 467 kcal (high protein, over 400 kcal). */
const eggsOnToast = (over: Partial<RecipeUpsertRequest> = {}): RecipeUpsertRequest =>
  tortilla({
    name: 'Huevos con pan',
    servings: 1,
    ingredients: [
      {
        kind: 'food',
        id: '75000000-0000-4000-8000-000000000011',
        foodId: FOOD.egg,
        portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 4 },
      },
      {
        kind: 'food',
        id: '75000000-0000-4000-8000-000000000012',
        foodId: FOOD.bread,
        portion: { kind: 'grams', grams: 60 },
      },
    ],
    servingIds: {
      one: '74000000-0000-4000-8000-000000000011',
      whole: '74000000-0000-4000-8000-000000000012',
    },
    ...over,
  });

const yogurt = (over: Partial<CustomFoodUpsertRequest> = {}): CustomFoodUpsertRequest => ({
  name: 'Yogur de la abuela',
  brand: null,
  unit: 'g',
  per100g: { kcal: 61, proteinG: 3.5, carbsG: 4.7, fatG: 3.1, fiberG: null },
  serving: null,
  barcode: null,
  origin: 'manual',
  ...over,
});

/** A recipe with the author's own yogurt and an egg. */
const withYogurt = () =>
  tortilla({
    name: 'Yogur con huevo',
    servings: 1,
    ingredients: [
      {
        kind: 'food',
        id: '75000000-0000-4000-8000-000000000021',
        foodId: YOGURT,
        portion: { kind: 'grams', grams: 100 },
      },
      {
        kind: 'food',
        id: '75000000-0000-4000-8000-000000000022',
        foodId: FOOD.egg,
        portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 1 },
      },
    ],
    servingIds: {
      one: '74000000-0000-4000-8000-000000000021',
      whole: '74000000-0000-4000-8000-000000000022',
    },
  });

const publication = (over: Partial<PublicationRequest> = {}): PublicationRequest => ({
  description: 'Rápida y sencilla',
  steps: '1. Batir los huevos\n2. Cuajar en la sartén',
  mealTypes: ['dinner'],
  declaredDiet: null,
  prepMinutes: 10,
  ...over,
});

const putRecipe = (id: string, body: unknown, bearer?: string) =>
  t.call('PUT', `/me/recipes/${id}`, body, bearer);
const setAlias = (alias: string, bearer?: string) => t.call('PUT', '/me/alias', { alias }, bearer);
const publish = (id: string, body: unknown = publication(), bearer?: string) =>
  t.call('PUT', `/me/recipes/${id}/publication`, body, bearer);
const list = (query = '', bearer: string = other) =>
  t.call('GET', `/community/recipes${query}`, undefined, bearer);
const detail = (id: string, bearer: string = other) =>
  t.call('GET', `/community/recipes/${id}?locale=es`, undefined, bearer);
const rateRecipe = (id: string, stars: number | null, bearer: string = other) =>
  stars === null
    ? t.call('DELETE', `/community/recipes/${id}/rating`, undefined, bearer)
    : t.call('PUT', `/community/recipes/${id}/rating`, { stars }, bearer);
const report = (id: string, bearer: string = other) =>
  t.call('POST', `/community/recipes/${id}/reports`, { reason: 'spam', note: null }, bearer);

/** The author's tortilla, published as "Ana.Cocina". */
async function publishedTortilla(over: Partial<PublicationRequest> = {}) {
  expect((await putRecipe(RECIPE, tortilla())).status).toBe(200);
  expect((await setAlias('Ana.Cocina')).status).toBe(200);
  const res = await publish(RECIPE, publication(over));
  expect(res.status).toBe(200);
  return PublicationResponseSchema.parse(await res.json()).publication;
}

describe('every community route', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/me/alias'],
    ['PUT', '/me/alias', { alias: 'Ana.Cocina' }],
    ['PUT', `/me/recipes/${RECIPE}/publication`, publication()],
    ['DELETE', `/me/recipes/${RECIPE}/publication`],
    ['GET', '/community/recipes'],
    ['GET', `/community/recipes/${RECIPE}`],
    ['PUT', `/community/recipes/${RECIPE}/rating`, { stars: 4 }],
    ['DELETE', `/community/recipes/${RECIPE}/rating`],
    ['PUT', `/dishes/${DISH.toast}/rating`, { stars: 4 }],
    ['DELETE', `/dishes/${DISH.toast}/rating`],
    ['POST', `/community/recipes/${RECIPE}/reports`, { reason: 'spam', note: null }],
    ['POST', `/community/recipes/${RECIPE}/copy`, { newId: COPY }],
  ];

  it.each(routes)('%s %s needs a token (401)', async (method, path, body) => {
    expect((await t.call(method, path, body, null)).status).toBe(401);
  });

  it.each(routes)('%s %s needs the consent (403)', async (method, path, body) => {
    const token = await t.tokens.sign({ sub: USER(99) });
    const res = await t.call(method, path, body, token);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});

describe('the alias (AC1, AC2, D3)', () => {
  it('is null at first, then saved with the next allowed change', async () => {
    expect(AliasResponseSchema.parse(await (await t.call('GET', '/me/alias')).json())).toEqual({
      alias: null,
      changedAt: null,
      nextChangeAt: null,
    });
    const res = await setAlias('Ana.Cocina');
    expect(res.status).toBe(200);
    const saved = AliasResponseSchema.parse(await res.json());
    expect(saved).toEqual({
      alias: 'Ana.Cocina',
      changedAt: NOW.toISOString(),
      nextChangeAt: new Date(NOW.getTime() + 30 * 24 * 3600 * 1000).toISOString(),
    });
    expect(AliasResponseSchema.parse(await (await t.call('GET', '/me/alias')).json())).toEqual(
      saved,
    );
  });

  it.each([
    ['admin.ana', 'reserved'],
    ['dra.ana', 'reserved'],
    ['pr0ana', 'disordered_eating'],
  ])('refuses "%s" with the problem in the field (AC2)', async (alias, problem) => {
    const res = await setAlias(alias);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toMatchObject({ code: 'text_rejected', fields: { alias: problem } });
  });

  it('refuses an alias out of the pattern (AC1)', async () => {
    expect((await setAlias('ab')).status).toBe(400);
    expect((await setAlias('ana cocina')).status).toBe(400);
  });

  it('is unique without case or accents (409 alias_taken)', async () => {
    expect((await setAlias('Ána.Cocina', other)).status).toBe(200);
    const res = await setAlias('ana.cocina');
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('alias_taken');
  });

  it('changes once every 30 days; the same alias again changes nothing', async () => {
    await setAlias('Ana.Cocina');
    expect((await setAlias('Ana.Cocina')).status).toBe(200);
    t.clock.now = new Date(NOW.getTime() + 29 * 24 * 3600 * 1000);
    const res = await setAlias('Ana.Recetas');
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('alias_change_too_soon');
    t.clock.now = new Date(NOW.getTime() + 30 * 24 * 3600 * 1000);
    expect((await setAlias('Ana.Recetas')).status).toBe(200);
  });
});

describe('PUT and DELETE /me/recipes/:id/publication (AC1–AC4, AC13)', () => {
  it('asks for an alias first (409 alias_required, D13)', async () => {
    await putRecipe(RECIPE, tortilla());
    const res = await publish(RECIPE);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('alias_required');
  });

  it('publishes the recipe for every signed-in user, under the alias only (AC1, AC15)', async () => {
    const published = await publishedTortilla();
    expect(published).toMatchObject({
      status: 'published',
      removedReason: null,
      description: 'Rápida y sencilla',
      mealTypes: ['dinner'],
      prepMinutes: 10,
      rating: { mean: null, count: 0 },
      saveCount: 0,
      publishedAt: NOW.toISOString(),
    });
    const res = await list();
    const text = await res.clone().text();
    expect(text).not.toContain(USER_ID);
    expect((await listOf(res)).recipes).toMatchObject([
      { id: RECIPE, alias: 'Ana.Cocina', own: false, name: 'Tortilla francesa' },
    ]);
    const own = OwnRecipeResponseSchema.parse(
      await (await t.call('GET', `/me/recipes/${RECIPE}?locale=es`)).json(),
    );
    expect(own.publication).toMatchObject({ status: 'published' });
    expect(own.basedOn).toBeNull();
  });

  it('refuses a text with contact details, naming the field (AC2)', async () => {
    await putRecipe(RECIPE, tortilla());
    await setAlias('Ana.Cocina');
    const res = await publish(RECIPE, publication({ description: 'Escríbeme a ana@mail.com' }));
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toMatchObject({
      code: 'text_rejected',
      fields: { description: 'contact_details' },
    });
    expect(ids(await listOf(await list()))).toEqual([]);
  });

  it('screens the recipe name and the author’s own ingredients (D15)', async () => {
    await putRecipe(RECIPE, tortilla({ name: 'Tortilla www.mitienda.com' }));
    await t.call('PUT', `/me/foods/${YOGURT}`, yogurt({ name: 'Yogur thinspo' }));
    await putRecipe(RECIPE_2, withYogurt());
    await setAlias('Ana.Cocina');
    expect(await errorOf(await publish(RECIPE))).toMatchObject({
      code: 'text_rejected',
      fields: { name: 'contact_details' },
    });
    expect(await errorOf(await publish(RECIPE_2))).toMatchObject({
      code: 'text_rejected',
      fields: { 'ingredients.0': 'disordered_eating' },
    });
  });

  it('refuses a recipe with one ingredient or a deleted one (409 not_publishable)', async () => {
    await setAlias('Ana.Cocina');
    await putRecipe(RECIPE, tortilla({ ingredients: tortilla().ingredients.slice(0, 1) }));
    expect(await errorOf(await publish(RECIPE))).toMatchObject({
      code: 'not_publishable',
      fields: { recipe: 'too_few_ingredients' },
    });
    await t.call('PUT', `/me/foods/${YOGURT}`, yogurt());
    await putRecipe(RECIPE_2, withYogurt());
    await t.call('DELETE', `/me/foods/${YOGURT}`);
    expect(await errorOf(await publish(RECIPE_2))).toMatchObject({
      code: 'not_publishable',
      fields: { recipe: 'deleted_ingredient' },
    });
  });

  it('refuses a declared diet the ingredients contradict (diet_mismatch)', async () => {
    await putRecipe(RECIPE, tortilla());
    await setAlias('Ana.Cocina');
    const res = await publish(RECIPE, publication({ declaredDiet: 'vegan' }));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe('diet_mismatch');
    expect((await publish(RECIPE, publication({ declaredDiet: 'vegetarian' }))).status).toBe(200);
  });

  it('answers 404 for a recipe of another user', async () => {
    await putRecipe(RECIPE, tortilla());
    await setAlias('Otro.Usuario', other);
    expect((await publish(RECIPE, publication(), other)).status).toBe(404);
  });

  it('allows 10 publications a day (429 daily_limit)', async () => {
    await setAlias('Ana.Cocina');
    for (let n = 1; n <= 10; n++) {
      await putRecipe(RID(n), tortilla({ servingIds: { one: RID(100 + n), whole: RID(200 + n) } }));
      expect((await publish(RID(n))).status).toBe(200);
    }
    await putRecipe(RID(11), tortilla({ servingIds: { one: RID(111), whole: RID(211) } }));
    const res = await publish(RID(11));
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('daily_limit');
    // A change of what a published recipe shows is not a new publication.
    expect((await publish(RID(1), publication({ prepMinutes: 15 }))).status).toBe(200);
  });

  it('withdraws at once: gone for others, "No disponible" in their saved list (AC3)', async () => {
    await publishedTortilla();
    expect((await t.call('PUT', `/me/foods/favourites/${RECIPE}`, undefined, other)).status).toBe(
      204,
    );
    const res = await t.call('DELETE', `/me/recipes/${RECIPE}/publication`);
    expect(res.status).toBe(200);
    expect(PublicationResponseSchema.parse(await res.json())).toEqual({ publication: null });

    expect((await detail(RECIPE)).status).toBe(404);
    expect(ids(await listOf(await list()))).toEqual([]);
    expect((await listOf(await list('?source=saved'))).recipes).toEqual([
      {
        availability: 'unavailable',
        id: RECIPE,
        source: 'community',
        foodId: RECIPE,
        name: 'Tortilla francesa',
      },
    ]);
    expect((await t.call('DELETE', `/me/recipes/${RECIPE}/publication`)).status).toBe(404);
  });

  it('shows the edit of a published recipe, keeps its stars, screens it again (AC4)', async () => {
    await publishedTortilla();
    await rateRecipe(RECIPE, 4);
    expect((await putRecipe(RECIPE, tortilla({ name: 'Tortilla de la casa' }))).status).toBe(200);
    expect((await listOf(await list())).recipes).toMatchObject([
      { name: 'Tortilla de la casa', rating: { mean: 4, count: 1 } },
    ]);
    const res = await putRecipe(RECIPE, tortilla({ name: 'Tortilla en www.mitienda.com' }));
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toMatchObject({
      code: 'text_rejected',
      fields: { name: 'contact_details' },
    });
  });

  it('refuses an edit that breaks the declared diet (D2)', async () => {
    await putRecipe(RECIPE, tortilla());
    await setAlias('Ana.Cocina');
    await publish(RECIPE, publication({ declaredDiet: 'vegetarian' }));
    await t.call('PUT', `/me/foods/${YOGURT}`, yogurt({ name: 'Chorizo casero' }));
    const res = await putRecipe(RECIPE, withYogurt());
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe('diet_mismatch');
  });

  it('publishes a removed recipe again only after a change, then to review (AC13, D7)', async () => {
    await publishedTortilla();
    t.clock.now = new Date(NOW.getTime() + 3600_000);
    t.store.community.resolve(RECIPE, 'removed', t.clock.now, 'Publicidad');
    const own = OwnRecipeResponseSchema.parse(
      await (await t.call('GET', `/me/recipes/${RECIPE}?locale=es`)).json(),
    );
    expect(own.publication).toMatchObject({ status: 'removed', removedReason: 'Publicidad' });
    expect((await detail(RECIPE)).status).toBe(404);

    expect(await errorOf(await publish(RECIPE))).toMatchObject({
      code: 'not_publishable',
      fields: { recipe: 'unchanged_after_removal' },
    });
    t.clock.now = new Date(NOW.getTime() + 7200_000);
    await putRecipe(RECIPE, tortilla({ name: 'Tortilla francesa clásica' }));
    const res = await publish(RECIPE);
    expect(PublicationResponseSchema.parse(await res.json()).publication).toMatchObject({
      status: 'in_review',
    });
    expect(ids(await listOf(await list()))).toEqual([]);
  });

  it('keeps a recipe in review in review when it is withdrawn and published again (D14)', async () => {
    await publishedTortilla();
    for (const n of [1, 2, 3])
      expect((await report(RECIPE, await signIn(USER(n)))).status).toBe(201);
    await t.call('DELETE', `/me/recipes/${RECIPE}/publication`);
    const res = await publish(RECIPE);
    expect(PublicationResponseSchema.parse(await res.json()).publication).toMatchObject({
      status: 'in_review',
    });
  });
});

describe('GET /community/recipes (AC5–AC7, AC14)', () => {
  it('lists cards with values a serving, benefits, diets and allergens (AC5)', async () => {
    await publishedTortilla();
    const page = await listOf(await list());
    expect(page).toMatchObject({ total: 1, hiddenByAllergens: 0, nextCursor: null });
    expect(page.recipes).toEqual([
      {
        availability: 'available',
        id: RECIPE,
        source: 'community',
        foodId: RECIPE,
        name: 'Tortilla francesa',
        alias: 'Ana.Cocina',
        own: false,
        rating: { mean: null, count: 0 },
        saveCount: 0,
        saved: false,
        perServing: { kcal: 88.5, proteinG: expect.closeTo(7.81, 1) },
        benefits: ['high_fat', 'up_to_400_kcal'],
        prepMinutes: 10,
        mealTypes: ['dinner'],
        diets: ['omnivore', 'pescatarian', 'vegetarian'],
        dietByAuthor: false,
        allergens: ['en:eggs', 'en:milk'],
        allergensUnchecked: false,
        userAllergens: [],
        publishedAt: NOW.toISOString(),
      },
    ]);
    expect((await listOf(await list('', t.token))).recipes).toMatchObject([{ own: true }]);
  });

  it('combines the filters and sorts (AC6)', async () => {
    await publishedTortilla();
    await putRecipe(RECIPE_2, eggsOnToast());
    t.clock.now = new Date(NOW.getTime() + 60_000);
    await publish(RECIPE_2, publication({ mealTypes: ['breakfast'] }));

    expect(ids(await listOf(await list('?benefits=high_protein')))).toEqual([RECIPE_2]);
    expect(ids(await listOf(await list('?benefits=high_fat,up_to_400_kcal')))).toEqual([RECIPE]);
    expect(ids(await listOf(await list('?mealType=breakfast')))).toEqual([RECIPE_2]);
    expect(ids(await listOf(await list('?query=tort')))).toEqual([RECIPE]);
    expect(ids(await listOf(await list('?diet=vegan')))).toEqual([]);
    expect(ids(await listOf(await list('?sort=newest')))).toEqual([RECIPE_2, RECIPE]);
    expect((await list('?minStars=2')).status).toBe(400);

    for (const n of [1, 2, 3]) await rateRecipe(RECIPE, 5, await signIn(USER(n)));
    expect(ids(await listOf(await list('?minStars=4.5')))).toEqual([RECIPE]);
    expect(ids(await listOf(await list('?sort=top_rated')))).toEqual([RECIPE, RECIPE_2]);
  });

  it('hides recipes with the user’s allergens or unchecked ones, unless asked (AC7)', async () => {
    await publishedTortilla();
    await t.call('PUT', `/me/foods/${YOGURT}`, yogurt());
    await putRecipe(RECIPE_2, withYogurt());
    await publish(RECIPE_2);
    const reader = await signIn(USER(1));
    await t.call(
      'PUT',
      '/me/profile',
      profileInput({
        dietaryPrefs: {
          dietType: 'omnivore',
          allergies: ['lactosa'],
          dislikes: [],
          restrictions: [],
        },
      }),
      reader,
    );
    expect(await listOf(await list('', reader))).toMatchObject({
      recipes: [],
      total: 0,
      hiddenByAllergens: 2,
    });
    const all = await listOf(await list('?withAllergens=true&sort=newest', reader));
    expect(all.hiddenByAllergens).toBe(0);
    expect(all.recipes).toMatchObject([
      { id: RECIPE, userAllergens: ['en:milk'], allergensUnchecked: false },
      { id: RECIPE_2, allergensUnchecked: true },
    ]);
    // Without allergies the unchecked recipe shows, marked (AC7).
    expect((await listOf(await list('?sort=newest'))).recipes).toMatchObject([
      { id: RECIPE },
      { id: RECIPE_2, allergensUnchecked: true, diets: ['omnivore'] },
    ]);
  });

  it('offers no calorie benefit under ed_soft_stop or a low BMI (AC14, D9, D15)', async () => {
    await publishedTortilla();
    for (const flag of ['ed_soft_stop', 'low_bmi'] as const) {
      t.store.rows(OTHER_USER_ID).profile!.safetyFlags = [flag];
      const page = await listOf(await list('?benefits=up_to_400_kcal'));
      expect(ids(page)).toEqual([RECIPE]);
      expect(page.recipes).toMatchObject([{ benefits: ['high_fat'] }]);
    }
  });

  it('pages by 20', async () => {
    await setAlias('Ana.Cocina');
    for (let n = 1; n <= 21; n++) {
      await putRecipe(RID(n), tortilla({ servingIds: { one: RID(100 + n), whole: RID(200 + n) } }));
      t.store.community.publications.set(RID(n), {
        foodId: RID(n),
        authorId: USER_ID,
        description: null,
        steps: null,
        mealTypes: [],
        declaredDiet: null,
        prepMinutes: null,
        status: 'published',
        removedReason: null,
        removedAt: null,
        withdrawnAt: null,
        publishedAt: new Date(NOW.getTime() + n * 1000),
        updatedAt: NOW,
      });
    }
    const first = await listOf(await list('?sort=newest'));
    expect(first).toMatchObject({ total: 21, nextCursor: 20 });
    expect(first.recipes).toHaveLength(20);
    const second = await listOf(await list('?sort=newest&cursor=20'));
    expect(second).toMatchObject({ total: 21, nextCursor: null });
    expect(ids(second)).toEqual([RID(1)]);
  });

  it('lists the app’s dishes with their stars and the balanced version (AC5, D8)', async () => {
    await t.call('PUT', `/dishes/${DISH.toast}/rating`, { stars: 4 }, other);
    expect((await listOf(await list('?source=dishes', t.token))).recipes).toMatchObject([
      {
        availability: 'available',
        id: DISH.toast,
        source: 'dish',
        foodId: DISH.toastBalanced,
        name: 'Tostada con huevo',
        alias: null,
        own: false,
        rating: { mean: 4, count: 1 },
        allergens: ['en:gluten', 'en:eggs'],
        allergensUnchecked: false,
        publishedAt: null,
      },
    ]);
  });

  it('lists the saved recipes and dishes (AC5, AC8)', async () => {
    await publishedTortilla();
    await t.call('PUT', `/me/foods/favourites/${RECIPE}`, undefined, other);
    await t.call('PUT', `/me/foods/favourites/${DISH.toastBalanced}`, undefined, other);
    const saved = await listOf(await list('?source=saved'));
    expect(saved.recipes).toMatchObject([
      { id: RECIPE, saved: true, saveCount: 1 },
      { id: DISH.toast, saved: true, saveCount: 1 },
    ]);
    expect((await listOf(await list('', t.token))).recipes).toMatchObject([{ saveCount: 1 }]);
  });

  it('drops the author’s own saved recipe once withdrawn: it is only one of their recipes', async () => {
    await publishedTortilla();
    await t.call('PUT', `/me/foods/favourites/${RECIPE}`);
    expect(ids(await listOf(await list('?source=saved', t.token)))).toEqual([RECIPE]);
    await t.call('DELETE', `/me/recipes/${RECIPE}/publication`);
    expect((await listOf(await list('?source=saved', t.token))).recipes).toEqual([]);
  });
});

describe('GET /community/recipes/:id (AC8, AC12, AC15)', () => {
  it('shows the recipe in full; another user’s custom food has no id', async () => {
    await t.call('PUT', `/me/foods/${YOGURT}`, yogurt());
    await putRecipe(RECIPE, withYogurt());
    await setAlias('Ana.Cocina');
    await publish(RECIPE);
    await rateRecipe(RECIPE, 5);
    const res = await detail(RECIPE);
    expect(res.status).toBe(200);
    const text = await res.clone().text();
    expect(text).not.toContain(USER_ID);
    const { recipe } = CommunityRecipeResponseSchema.parse(await res.json());
    expect(recipe).toMatchObject({
      id: RECIPE,
      alias: 'Ana.Cocina',
      own: false,
      steps: ['Batir los huevos', 'Cuajar en la sartén'],
      servings: 1,
      rating: { mean: 5, count: 1, mine: 5 },
      saved: false,
      reported: false,
      food: { id: RECIPE, origin: 'recipe', name: 'Yogur con huevo' },
    });
    expect(recipe.ingredients.map((i) => [i.label, i.foodId])).toEqual([
      ['Yogur de la abuela', null],
      ['Huevo', FOOD.egg],
    ]);
    const own = CommunityRecipeResponseSchema.parse(await (await detail(RECIPE, t.token)).json());
    expect(own.recipe.own).toBe(true);
    expect(own.recipe.ingredients[0]?.foodId).toBe(YOGURT);
  });

  it('answers 404 for an unknown recipe or one in review, but not to its author (AC12)', async () => {
    expect((await detail(UNKNOWN)).status).toBe(404);
    await publishedTortilla();
    for (const n of [1, 2, 3]) await report(RECIPE, await signIn(USER(n)));
    expect((await detail(RECIPE)).status).toBe(404);
    expect((await detail(RECIPE, t.token)).status).toBe(200);
    const own = OwnRecipeResponseSchema.parse(
      await (await t.call('GET', `/me/recipes/${RECIPE}?locale=es`)).json(),
    );
    expect(own.publication?.status).toBe('in_review');
  });

  it('can be saved, logged and planned by others (AC8)', async () => {
    await publishedTortilla();
    expect((await t.call('PUT', `/me/foods/favourites/${RECIPE}`, undefined, other)).status).toBe(
      204,
    );
    const item = {
      kind: 'food',
      foodId: RECIPE,
      portion: { kind: 'serving', servingId: tortilla().servingIds.one, servings: 1 },
      inputMethod: 'custom',
      localDate: TODAY,
      mealType: 'dinner',
      recordedAt: new Date(NOW.getTime() + 60_000).toISOString(),
      today: TODAY,
      locale: 'es',
    };
    expect((await t.call('PUT', `/me/food-log/items/${ITEM}`, item, other)).status).toBe(200);
    const { recipe } = CommunityRecipeResponseSchema.parse(await (await detail(RECIPE)).json());
    expect(recipe).toMatchObject({ saved: true, saveCount: 1 });
  });
});

describe('stars (AC9)', () => {
  it('saves, replaces and removes the user’s stars', async () => {
    await publishedTortilla();
    const first = await rateRecipe(RECIPE, 4);
    expect(first.status).toBe(200);
    expect(RatingResponseSchema.parse(await first.json()).rating).toEqual({
      mean: 4,
      count: 1,
      mine: 4,
    });
    await rateRecipe(RECIPE, 2, await signIn(USER(1)));
    const replaced = await rateRecipe(RECIPE, 5);
    expect(RatingResponseSchema.parse(await replaced.json()).rating).toEqual({
      mean: 3.5,
      count: 2,
      mine: 5,
    });
    const removed = await rateRecipe(RECIPE, null);
    expect(RatingResponseSchema.parse(await removed.json()).rating).toEqual({
      mean: 2,
      count: 1,
      mine: null,
    });
  });

  it('refuses one’s own recipe (400), an unknown one (404) and invalid stars (400)', async () => {
    await publishedTortilla();
    const own = await rateRecipe(RECIPE, 5, t.token);
    expect(own.status).toBe(400);
    expect((await errorOf(own)).code).toBe('own_recipe');
    expect((await rateRecipe(UNKNOWN, 5)).status).toBe(404);
    expect((await rateRecipe(RECIPE, 6)).status).toBe(400);
  });

  it('allows 200 ratings a day (429 daily_limit); removing still works', async () => {
    await publishedTortilla();
    await rateRecipe(RECIPE, 3);
    for (let n = 0; n < 199; n++) {
      t.store.community.ratings.push({
        userId: OTHER_USER_ID,
        foodId: null,
        dishId: RID(n),
        stars: 3,
        updatedAt: NOW,
      });
    }
    const res = await rateRecipe(RECIPE, 4);
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('daily_limit');
    expect((await rateRecipe(RECIPE, null)).status).toBe(200);
  });

  it('rates a dish, shown on its screen with its saves (D8)', async () => {
    await t.call('PUT', `/me/foods/favourites/${DISH.toastBalanced}`, undefined, other);
    const res = await t.call('PUT', `/dishes/${DISH.toast}/rating`, { stars: 5 }, other);
    expect(RatingResponseSchema.parse(await res.json()).rating).toEqual({
      mean: 5,
      count: 1,
      mine: 5,
    });
    const dish = DishWithRatingResponseSchema.parse(
      await (await t.call('GET', `/dishes/${DISH.toast}?locale=es`, undefined, other)).json(),
    );
    expect(dish).toMatchObject({ rating: { mean: 5, count: 1, mine: 5 }, saveCount: 1 });
    expect((await t.call('DELETE', `/dishes/${DISH.toast}/rating`, undefined, other)).status).toBe(
      200,
    );
    expect((await t.call('PUT', `/dishes/${UNKNOWN}/rating`, { stars: 3 }, other)).status).toBe(
      404,
    );
  });
});

describe('reports (AC11, AC12)', () => {
  it('is sent once and hides the recipe for its reporter (AC11)', async () => {
    await publishedTortilla();
    const res = await report(RECIPE);
    expect(res.status).toBe(201);
    expect(await res.text()).toBe('');
    expect(ids(await listOf(await list()))).toEqual([]);
    expect(
      CommunityRecipeResponseSchema.parse(await (await detail(RECIPE)).json()).recipe,
    ).toMatchObject({ reported: true });
    const again = await report(RECIPE);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe('already_reported');
    expect(ids(await listOf(await list('', await signIn(USER(1)))))).toEqual([RECIPE]);
  });

  it('refuses one’s own recipe, an unknown one and a bad reason', async () => {
    await publishedTortilla();
    expect((await errorOf(await report(RECIPE, t.token))).code).toBe('own_recipe');
    expect((await report(UNKNOWN)).status).toBe(404);
    const bad = await t.call(
      'POST',
      `/community/recipes/${RECIPE}/reports`,
      { reason: 'boring', note: null },
      other,
    );
    expect(bad.status).toBe(400);
  });

  it('allows 10 reports a day (429 daily_limit)', async () => {
    await publishedTortilla();
    for (let n = 0; n < 10; n++) {
      t.store.community.reports.push({
        reporterId: OTHER_USER_ID,
        foodId: RID(n),
        reason: 'spam',
        note: null,
        createdAt: NOW,
        resolvedAt: null,
        resolution: null,
      });
    }
    const res = await report(RECIPE);
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('daily_limit');
  });

  it('sends the recipe to review at the third reporter, hidden from saved lists (AC12)', async () => {
    await publishedTortilla();
    await t.call('PUT', `/me/foods/favourites/${RECIPE}`, undefined, other);
    for (const n of [1, 2]) await report(RECIPE, await signIn(USER(n)));
    expect(ids(await listOf(await list()))).toEqual([RECIPE]);
    await report(RECIPE, await signIn(USER(3)));
    expect(ids(await listOf(await list()))).toEqual([]);
    expect((await listOf(await list('?source=saved'))).recipes).toMatchObject([
      { availability: 'unavailable', id: RECIPE },
    ]);
  });
});

describe('POST /community/recipes/:id/copy (D6, D11)', () => {
  it('copies the recipe among the user’s own, based on the author’s alias', async () => {
    await t.call('PUT', `/me/foods/${YOGURT}`, yogurt());
    await putRecipe(RECIPE, withYogurt());
    await setAlias('Ana.Cocina');
    await publish(RECIPE);
    const res = await t.call(
      'POST',
      `/community/recipes/${RECIPE}/copy`,
      { newId: COPY, locale: 'es' },
      other,
    );
    expect(res.status).toBe(200);
    const copy = OwnRecipeResponseSchema.parse(await res.json());
    expect(copy).toMatchObject({
      recipe: { food: { id: COPY, name: 'Yogur con huevo', origin: 'recipe' }, servings: 1 },
      publication: null,
      basedOn: { alias: 'Ana.Cocina' },
    });
    expect(copy.recipe.ingredients.map((i) => [i.label, i.foodId])).toEqual([
      ['Yogur de la abuela', null],
      ['Huevo', FOOD.egg],
    ]);
    expect(copy.recipe.food.per100g.kcal).toBeCloseTo(
      FoodSchema.parse(await (await t.call('GET', `/foods/${RECIPE}`)).json()).per100g.kcal,
      1,
    );
    // The device retried: the same copy.
    const again = await t.call('POST', `/community/recipes/${RECIPE}/copy`, { newId: COPY }, other);
    expect(OwnRecipeResponseSchema.parse(await again.json()).recipe.food.id).toBe(COPY);
    const own = OwnRecipeResponseSchema.parse(
      await (await t.call('GET', `/me/recipes/${COPY}?locale=es`, undefined, other)).json(),
    );
    expect(own.basedOn).toEqual({ alias: 'Ana.Cocina' });
  });

  it('answers 404 for a recipe no longer published, or a newId of another food', async () => {
    await publishedTortilla();
    expect(
      (await t.call('POST', `/community/recipes/${RECIPE}/copy`, { newId: FOOD.egg }, other))
        .status,
    ).toBe(404);
    await t.call('DELETE', `/me/recipes/${RECIPE}/publication`);
    expect(
      (await t.call('POST', `/community/recipes/${RECIPE}/copy`, { newId: COPY }, other)).status,
    ).toBe(404);
  });
});

describe('export and deletion (AC16)', () => {
  it('exports the alias, the publications, the stars given and the reports made', async () => {
    await publishedTortilla();
    await setAlias('Lector.Uno', other);
    await rateRecipe(RECIPE, 4);
    await report(RECIPE);
    const mine = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(mine.community).toMatchObject({
      alias: 'Ana.Cocina',
      publications: [{ recipeId: RECIPE, status: 'published', withdrawnAt: null }],
      ratings: [],
      reports: [],
    });
    const theirs = ExportResponseSchema.parse(
      await (await t.call('GET', '/me/export', undefined, other)).json(),
    );
    expect(theirs.community).toMatchObject({
      alias: 'Lector.Uno',
      publications: [],
      ratings: [{ foodId: RECIPE, dishId: null, stars: 4 }],
      reports: [{ foodId: RECIPE, reason: 'spam', note: null }],
    });
  });

  it('deletes the author’s recipes with the account; others keep their snapshots', async () => {
    await publishedTortilla();
    await t.call('PUT', `/me/foods/favourites/${RECIPE}`, undefined, other);
    const item = {
      kind: 'food',
      foodId: RECIPE,
      portion: { kind: 'serving', servingId: tortilla().servingIds.one, servings: 1 },
      inputMethod: 'custom',
      localDate: TODAY,
      mealType: 'dinner',
      recordedAt: new Date(NOW.getTime() + 60_000).toISOString(),
      today: TODAY,
      locale: 'es',
    };
    await t.call('PUT', `/me/food-log/items/${ITEM}`, item, other);
    await rateRecipe(RECIPE, 5);
    expect((await t.call('DELETE', '/me')).status).toBe(204);

    expect(ids(await listOf(await list()))).toEqual([]);
    expect((await listOf(await list('?source=saved'))).recipes).toEqual([]);
    const log = (await (
      await t.call('GET', `/me/food-log?from=${TODAY}&to=${TODAY}`, undefined, other)
    ).json()) as { items: unknown[] };
    expect(log.items).toMatchObject([{ id: ITEM, foodId: null, label: 'Tortilla francesa' }]);
    const theirs = ExportResponseSchema.parse(
      await (await t.call('GET', '/me/export', undefined, other)).json(),
    );
    expect(theirs.community.ratings).toEqual([]);
  });
});
