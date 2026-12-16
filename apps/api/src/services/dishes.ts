import { DISH_VARIANTS, type Dish, type DishListResponse, type Locale } from '@pt/contracts';
import type { Store, StoredDish } from '../deps';
import { toFood, type Catalog } from './foods';

/** The dishes change only when the importer runs, so each API instance keeps them for a while. */
const DISHES_TTL_MS = 10 * 60 * 1000;

export interface DishCatalog {
  dishes: StoredDish[];
  byId: Map<string, StoredDish>;
  version: string;
}

/** Loads the dish catalog once per instance (spec 025), as the food catalog. */
export function createDishCache(store: Store, now: () => Date) {
  let cached: { catalog: DishCatalog; loadedAt: number } | null = null;
  let loading: Promise<DishCatalog> | null = null;

  return async function getDishes(): Promise<DishCatalog> {
    if (cached && now().getTime() - cached.loadedAt < DISHES_TTL_MS) return cached.catalog;
    loading ??= store
      .listDishes()
      .then(({ dishes, version }) => {
        const catalog = { dishes, byId: new Map(dishes.map((d) => [d.id, d])), version };
        cached = { catalog, loadedAt: now().getTime() };
        return catalog;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  };
}

const variantOrder = (variant: StoredDish['variants'][number]) =>
  DISH_VARIANTS.indexOf(variant.variant);

/**
 * A stored dish in one language (AC3): its variants as catalog foods, `balanced` first, with their
 * ingredients named in that language, and every name of the dish and its ingredients in es and en for
 * the allergy and dislike checks. A variant whose food the catalog does not have (an import that one
 * cache has seen and the other not yet) is left out, and a dish without variants is null.
 */
export function toDish(stored: StoredDish, foods: Catalog, locale: Locale): Dish | null {
  const names = new Set([stored.nameEs, stored.nameEn]);
  const variants = [...stored.variants].sort((a, b) => variantOrder(a) - variantOrder(b));
  const shown = variants.flatMap((variant) => {
    const food = foods.byId.get(variant.foodId);
    if (!food) return [];
    return [
      {
        variant: variant.variant,
        food: toFood(food, locale),
        ingredients: variant.ingredients.map((ingredient) => {
          const ingredientFood = ingredient.foodId ? foods.byId.get(ingredient.foodId) : undefined;
          if (!ingredientFood) {
            names.add(ingredient.label);
            return ingredient;
          }
          names.add(ingredientFood.nameEs);
          names.add(ingredientFood.nameEn);
          const label = locale === 'en' ? ingredientFood.nameEn : ingredientFood.nameEs;
          return { ...ingredient, label };
        }),
      },
    ];
  });
  if (shown.length === 0) return null;
  return {
    id: stored.id,
    key: stored.key,
    name: locale === 'en' ? stored.nameEn : stored.nameEs,
    names: [...names],
    steps: locale === 'en' ? stored.stepsEn : stored.stepsEs,
    mealTypes: stored.mealTypes,
    diets: stored.diets,
    allergens: stored.allergens,
    prepMinutes: stored.prepMinutes,
    pregnancyAvoid: stored.pregnancyAvoid,
    variants: shown,
  };
}

/**
 * `GET /dishes`: the whole catalog in one language, for the plan built on the device (AC5). The version
 * also counts what is served, so a list cut short by a stale cache is fetched again once it is whole.
 */
export function listDishes(dishes: DishCatalog, foods: Catalog, locale: Locale): DishListResponse {
  const list = dishes.dishes.flatMap((stored) => {
    const dish = toDish(stored, foods, locale);
    return dish ? [dish] : [];
  });
  const variants = list.reduce((n, d) => n + d.variants.length, 0);
  return { version: `${dishes.version}:${list.length}-${variants}`, dishes: list };
}
