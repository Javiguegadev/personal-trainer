/**
 * A small dish catalog for the meal plan tests (spec 025). Not exported from the package: only
 * `*.test.ts` files import it. Values are Atwater-consistent; variants are derived from the base.
 */
import {
  CATALOG_FOOD_FIELDS,
  DISH_VARIANTS,
  type DietType,
  type Dish,
  type DishDiet,
  type DishVariant,
  type EuAllergen,
  type Food,
  type MacroTotals,
  type MealType,
} from '@pt/contracts';
import type { MealPlanInput, MealPlanProfile, OwnRecipe } from './meal-plan';

let counter = 1;
const nextId = () => `00000000-0000-4000-9000-${String(counter++).padStart(12, '0')}`;

const ingredientIds = new Map<string, string>();
const ingredientId = (label: string) => {
  const known = ingredientIds.get(label);
  if (known) return known;
  const id = nextId();
  ingredientIds.set(label, id);
  return id;
};

type Macro3 = readonly [protein: number, carbs: number, fat: number];

const kcalOf = ([p, c, f]: Macro3) => p * 4 + c * 4 + f * 9;

/** How each variant changes the base (protein, carbohydrate, fat factors). */
const DERIVE: Record<DishVariant, Macro3> = {
  balanced: [1, 1, 1],
  high_protein: [1.5, 0.75, 0.95],
  light: [0.95, 0.65, 0.6],
  energy: [0.95, 1.5, 1],
};

const VARIANT_SUFFIX: Record<DishVariant, string> = {
  balanced: '',
  high_protein: ' · alto en proteína',
  light: ' · ligero',
  energy: ' · energético',
};

export function food(
  name: string,
  macros: Macro3,
  grams: number,
  origin: Food['origin'] = 'dish',
): Food {
  const per100 = (value: number) => Math.round(((value * 100) / grams) * 100) / 100;
  const kcal = kcalOf(macros);
  return {
    ...CATALOG_FOOD_FIELDS,
    id: nextId(),
    key: name.toLowerCase().replace(/[^a-z]+/g, '-'),
    name,
    per100g: {
      kcal: per100(kcal),
      proteinG: per100(macros[0]),
      carbsG: per100(macros[1]),
      fatG: per100(macros[2]),
      fiberG: null,
    },
    servings: [{ id: nextId(), label: '1 ración', grams }],
    source: 'own',
    origin,
  };
}

interface DishSpec {
  name: string;
  meals: MealType[];
  diets: DishDiet[];
  allergens?: EuAllergen[];
  prep?: number;
  base: Macro3;
  /** Variants besides `balanced`. */
  more?: DishVariant[];
  /** The first is the main protein food. */
  ingredients: string[];
  grams?: number;
  pregnancyAvoid?: boolean;
}

export function dish(spec: DishSpec): Dish {
  const grams = spec.grams ?? 300;
  const variants = DISH_VARIANTS.filter((v) => v === 'balanced' || spec.more?.includes(v)).map(
    (variant) => {
      const [fp, fc, ff] = DERIVE[variant];
      const [p, c, f] = spec.base;
      const macros: Macro3 = [p * fp, c * fc, f * ff];
      return {
        variant,
        food: food(`${spec.name}${VARIANT_SUFFIX[variant]}`, macros, grams),
        ingredients: spec.ingredients.map((label, i) => ({
          id: nextId(),
          foodId: ingredientId(label),
          servingId: null,
          servings: null,
          servingLabel: null,
          quantity: 100,
          unit: 'g' as const,
          label,
          nutrients: {
            kcal: 100,
            proteinG: i === 0 ? macros[0] * 0.7 : (macros[0] * 0.3) / spec.ingredients.length,
            carbsG: 0,
            fatG: 0,
            fiberG: null,
          },
        })),
      };
    },
  );
  return {
    id: nextId(),
    key: spec.name.toLowerCase().replace(/[^a-z]+/g, '-'),
    name: spec.name,
    names: [spec.name, ...spec.ingredients],
    steps: ['Paso 1'],
    mealTypes: spec.meals,
    diets: spec.diets,
    allergens: spec.allergens ?? [],
    prepMinutes: spec.prep ?? 20,
    pregnancyAvoid: spec.pregnancyAvoid ?? false,
    variants,
  };
}

const ALL_DIETS: DishDiet[] = ['omnivore', 'pescatarian', 'vegetarian', 'vegan'];
const VEGETARIAN: DishDiet[] = ['omnivore', 'pescatarian', 'vegetarian'];
const PESCATARIAN: DishDiet[] = ['omnivore', 'pescatarian'];
const OMNIVORE: DishDiet[] = ['omnivore'];
const MAIN: MealType[] = ['lunch', 'dinner'];
const BREAKFAST: MealType[] = ['breakfast'];
const SNACK: MealType[] = ['mid_morning', 'afternoon_snack'];
const ALL4: DishVariant[] = ['high_protein', 'light', 'energy'];

export const DISHES: Dish[] = [
  // Breakfasts
  dish({
    name: 'Tostadas con tomate y aceite',
    meals: BREAKFAST,
    diets: ALL_DIETS,
    allergens: ['en:gluten'],
    base: [12, 55, 12],
    more: ['energy', 'light'],
    ingredients: ['Pan integral', 'Tomate', 'Aceite de oliva'],
    grams: 150,
    prep: 5,
  }),
  dish({
    name: 'Yogur con avena y fruta',
    meals: [...BREAKFAST, ...SNACK],
    diets: VEGETARIAN,
    allergens: ['en:gluten', 'en:milk'],
    base: [20, 55, 10],
    more: ALL4,
    ingredients: ['Yogur natural', 'Copos de avena', 'Plátano'],
    grams: 250,
    prep: 5,
  }),
  dish({
    name: 'Tortilla francesa con pan',
    meals: BREAKFAST,
    diets: VEGETARIAN,
    allergens: ['en:eggs', 'en:gluten'],
    base: [24, 35, 18],
    more: ['high_protein', 'energy'],
    ingredients: ['Huevo', 'Pan integral', 'Aceite de oliva'],
    grams: 200,
    prep: 10,
  }),
  dish({
    name: 'Porridge de avena con bebida de soja',
    meals: BREAKFAST,
    diets: ALL_DIETS,
    allergens: ['en:gluten', 'en:soybeans'],
    base: [16, 62, 10],
    more: ['energy', 'light', 'high_protein'],
    ingredients: ['Bebida de soja', 'Copos de avena', 'Manzana'],
    grams: 300,
    prep: 10,
  }),
  dish({
    name: 'Yogur griego con fruta y nueces',
    meals: [...BREAKFAST, ...SNACK],
    diets: VEGETARIAN,
    allergens: ['en:milk', 'en:nuts'],
    base: [18, 30, 16],
    more: ['high_protein', 'light', 'energy'],
    ingredients: ['Yogur griego', 'Nueces', 'Fresas'],
    grams: 220,
    prep: 5,
  }),
  dish({
    name: 'Revuelto de huevos con patata',
    meals: BREAKFAST,
    diets: VEGETARIAN,
    allergens: ['en:eggs'],
    base: [22, 45, 16],
    more: ['high_protein', 'light', 'energy'],
    ingredients: ['Huevo', 'Patata', 'Aceite de oliva'],
    grams: 250,
    prep: 15,
  }),
  dish({
    name: 'Batido de plátano y cacahuete',
    meals: [...BREAKFAST, ...SNACK],
    diets: ALL_DIETS,
    allergens: ['en:peanuts', 'en:soybeans'],
    base: [14, 45, 14],
    more: ['energy', 'high_protein', 'light'],
    ingredients: ['Bebida de soja', 'Plátano', 'Crema de cacahuete'],
    grams: 350,
    prep: 5,
  }),
  // Lunches and dinners
  dish({
    name: 'Pollo al curry con arroz',
    meals: MAIN,
    diets: OMNIVORE,
    allergens: ['en:milk'],
    base: [40, 65, 18],
    more: ALL4,
    ingredients: ['Pechuga de pollo', 'Arroz blanco', 'Yogur natural'],
    prep: 30,
  }),
  dish({
    name: 'Cuscús con pollo y verduras',
    meals: MAIN,
    diets: OMNIVORE,
    allergens: ['en:gluten'],
    base: [38, 70, 16],
    more: ALL4,
    ingredients: ['Pechuga de pollo', 'Cuscús', 'Calabacín'],
    prep: 25,
  }),
  dish({
    name: 'Lentejas estofadas',
    meals: MAIN,
    diets: ALL_DIETS,
    base: [28, 75, 12],
    more: ALL4,
    ingredients: ['Lentejas', 'Zanahoria', 'Patata'],
    prep: 40,
  }),
  dish({
    name: 'Salmón al horno con patata',
    meals: MAIN,
    diets: PESCATARIAN,
    allergens: ['en:fish'],
    base: [38, 50, 26],
    more: ALL4,
    ingredients: ['Salmón', 'Patata', 'Aceite de oliva'],
    prep: 30,
  }),
  dish({
    name: 'Pasta con atún y tomate',
    meals: MAIN,
    diets: PESCATARIAN,
    allergens: ['en:gluten', 'en:fish'],
    base: [35, 85, 16],
    more: ALL4,
    ingredients: ['Atún al natural', 'Pasta', 'Tomate triturado'],
    prep: 20,
  }),
  dish({
    name: 'Ternera salteada con arroz',
    meals: MAIN,
    diets: OMNIVORE,
    allergens: ['en:soybeans'],
    base: [42, 60, 20],
    more: ALL4,
    ingredients: ['Ternera magra', 'Arroz blanco', 'Salsa de soja'],
    prep: 20,
  }),
  dish({
    name: 'Garbanzos con espinacas',
    meals: MAIN,
    diets: ALL_DIETS,
    base: [24, 72, 14],
    more: ALL4,
    ingredients: ['Garbanzos', 'Espinacas', 'Aceite de oliva'],
    prep: 20,
  }),
  dish({
    name: 'Tofu salteado con fideos de arroz',
    meals: MAIN,
    diets: ALL_DIETS,
    allergens: ['en:soybeans'],
    base: [30, 70, 18],
    more: ALL4,
    ingredients: ['Tofu firme', 'Fideos de arroz', 'Brócoli'],
    prep: 20,
  }),
  dish({
    name: 'Merluza con verduras y patata',
    meals: MAIN,
    diets: PESCATARIAN,
    allergens: ['en:fish'],
    base: [36, 50, 14],
    more: ALL4,
    ingredients: ['Merluza', 'Patata', 'Pimiento rojo'],
    prep: 25,
  }),
  dish({
    name: 'Ensalada de quinoa con feta',
    meals: MAIN,
    diets: VEGETARIAN,
    allergens: ['en:milk'],
    base: [24, 65, 20],
    more: ALL4,
    ingredients: ['Queso feta', 'Quinoa', 'Pepino'],
    prep: 15,
  }),
  dish({
    name: 'Pavo a la plancha con boniato',
    meals: MAIN,
    diets: OMNIVORE,
    base: [45, 60, 12],
    more: ALL4,
    ingredients: ['Pechuga de pavo', 'Boniato', 'Aceite de oliva'],
    prep: 25,
  }),
  dish({
    name: 'Arroz con verduras y tofu',
    meals: MAIN,
    diets: ALL_DIETS,
    allergens: ['en:soybeans'],
    base: [26, 80, 16],
    more: ALL4,
    ingredients: ['Tofu firme', 'Arroz integral', 'Calabacín'],
    prep: 30,
  }),
  dish({
    name: 'Tortilla de patata con ensalada',
    meals: MAIN,
    diets: VEGETARIAN,
    allergens: ['en:eggs'],
    base: [26, 50, 26],
    more: ALL4,
    ingredients: ['Huevo', 'Patata', 'Lechuga'],
    prep: 30,
  }),
  // Snacks
  dish({
    name: 'Fruta con yogur',
    meals: SNACK,
    diets: VEGETARIAN,
    allergens: ['en:milk'],
    base: [10, 30, 4],
    more: ['high_protein', 'light', 'energy'],
    ingredients: ['Yogur natural', 'Manzana'],
    grams: 200,
    prep: 2,
  }),
  dish({
    name: 'Fruta y frutos secos',
    meals: SNACK,
    diets: ALL_DIETS,
    allergens: ['en:nuts'],
    base: [6, 24, 14],
    more: ['energy', 'light'],
    ingredients: ['Almendras', 'Mandarina'],
    grams: 120,
    prep: 2,
  }),
  dish({
    name: 'Hummus con zanahoria',
    meals: SNACK,
    diets: ALL_DIETS,
    allergens: ['en:sesame-seeds'],
    base: [8, 22, 11],
    more: ['high_protein', 'light', 'energy'],
    ingredients: ['Garbanzos', 'Tahini', 'Zanahoria'],
    grams: 150,
    prep: 5,
  }),
  dish({
    name: 'Bocadillo de pavo',
    meals: SNACK,
    diets: OMNIVORE,
    allergens: ['en:gluten'],
    base: [22, 45, 8],
    more: ['high_protein', 'light', 'energy'],
    ingredients: ['Pechuga de pavo', 'Pan integral', 'Tomate'],
    grams: 150,
    prep: 5,
  }),
  dish({
    name: 'Kiwi con requesón',
    meals: SNACK,
    diets: VEGETARIAN,
    allergens: ['en:milk'],
    base: [14, 20, 6],
    more: ['high_protein', 'light'],
    ingredients: ['Requesón', 'Kiwi'],
    grams: 200,
    prep: 2,
  }),
];

export const MONDAY = '2026-12-14';
export const days = (count: number, from = MONDAY): string[] =>
  Array.from({ length: count }, (_, i) => {
    const d = new Date(`${from}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });

export const targets = (proteinG: number, carbsG: number, fatG: number): MacroTotals => ({
  kcal: proteinG * 4 + carbsG * 4 + fatG * 9,
  proteinG,
  carbsG,
  fatG,
});

export const mealProfile = (over: Partial<MealPlanProfile> = {}): MealPlanProfile => ({
  appliedGoal: 'maintain',
  trainingFocus: 'general_fitness',
  flags: [],
  floorKcal: 1500,
  fatMinG: 45,
  ...over,
});

export function planInput(
  over: Partial<Omit<MealPlanInput, 'request' | 'prefs'>> & {
    request?: Partial<MealPlanInput['request']>;
    prefs?: Partial<MealPlanInput['prefs']> & { dietType?: DietType };
  } = {},
): MealPlanInput {
  const { request, prefs, ...rest } = over;
  return {
    dishes: DISHES,
    ownRecipes: [],
    targets: targets(140, 300, 80),
    profile: mealProfile(),
    existing: [],
    ...rest,
    request: {
      days: days(3),
      mealsPerDay: 4,
      maxPrepMinutes: null,
      useOwnRecipes: false,
      seed: 1,
      ...request,
    },
    prefs: { dietType: 'omnivore', allergies: [], dislikes: [], restrictions: [], ...prefs },
  };
}

export function ownRecipe(name: string, macros: Macro3, ingredientNames: string[]): OwnRecipe {
  return { food: food(name, macros, 300, 'recipe'), ingredientNames };
}
