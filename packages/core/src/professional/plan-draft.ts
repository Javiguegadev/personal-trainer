import type {
  Food,
  Locale,
  MealItem,
  PlannedFoodContent,
  PlannedMealItem,
  PlannedWorkout,
  PlannedWorkoutContent,
  Portion,
  ProposalPayload,
} from '@pt/contracts';
import { isOwnFood, searchableBrandedFood } from '../food/custom-food';
import { itemPortion } from '../food/item-request';
import { buildFoodSearchIndex, searchFoods } from '../food/search';
import { plannedWorkoutToUpsert } from '../plan/items';

/**
 * A professional's plan composer (spec 022 AC11, D31): the client's recent foods, the search of a
 * proposal and the proposal built from the composer's rows. Pure.
 */

/**
 * The foods the client logged lately (D31), newest first, each once with the portion of its last log.
 * Quick adds have no food and are skipped.
 */
export function clientRecentFoods(
  items: readonly MealItem[],
  limit: number,
): { foodId: string; portion: Portion }[] {
  const newest = [...items].sort(
    (a, b) => b.localDate.localeCompare(a.localDate) || b.recordedAt.localeCompare(a.recordedAt),
  );
  const seen = new Set<string>();
  const recents: { foodId: string; portion: Portion }[] = [];
  for (const item of newest) {
    if (recents.length >= limit) break;
    const portion = itemPortion(item);
    if (item.foodId === null || portion === null || seen.has(item.foodId)) continue;
    seen.add(item.foodId);
    recents.push({ foodId: item.foodId, portion });
  }
  return recents;
}

/**
 * What the composer's search shows (D31): the client's own foods that match first, then the search's
 * results without the professional's own foods and recipes, which the client could not use (the API
 * resolves a proposal's foods as the client). Catalog foods and scanned products stay.
 */
export function proposalFoodResults(input: {
  query: string;
  locale: Locale;
  clientFoods: readonly Food[];
  /** `GET /foods/search` as the professional. */
  results: readonly Food[];
  limit: number;
}): Food[] {
  const { query, locale, clientFoods, results, limit } = input;
  const byId = new Map(clientFoods.map((food) => [food.id, food]));
  const index = buildFoodSearchIndex(clientFoods.map(searchableBrandedFood));
  const mine = searchFoods(index, query, locale, limit)
    .map((id) => byId.get(id))
    .filter((food): food is Food => food !== undefined);
  const shown = new Set(mine.map((food) => food.id));
  const rest = results.filter((food) => !isOwnFood(food) && !shown.has(food.id));
  return [...mine, ...rest].slice(0, limit);
}

/**
 * The proposal of a plan from the composer's rows (AC11): each meal row as its food and portion, each
 * session without its id and time of write. A row without a food or a portion cannot be proposed and
 * is left out (the composer only builds rows from a food and a portion).
 */
export function planProposalPayload(draft: {
  mealItems: readonly PlannedMealItem[];
  workouts: readonly PlannedWorkout[];
}): Extract<ProposalPayload, { kind: 'plan' }> {
  const mealItems: PlannedFoodContent[] = [];
  for (const item of draft.mealItems) {
    const portion = itemPortion(item);
    if (item.foodId === null || portion === null) continue;
    mealItems.push({
      localDate: item.localDate,
      mealType: item.mealType,
      foodId: item.foodId,
      portion,
    });
  }
  const workouts = draft.workouts.map((workout): PlannedWorkoutContent => {
    const upsert = plannedWorkoutToUpsert(workout);
    const placement = { localDate: upsert.localDate, startMinute: upsert.startMinute };
    if (upsert.kind === 'gym') {
      return {
        kind: 'gym',
        name: upsert.name,
        minutes: upsert.minutes,
        programSessionId: upsert.programSessionId,
        repeatWorkoutId: upsert.repeatWorkoutId,
        ...placement,
      };
    }
    return {
      kind: upsert.kind,
      activity: upsert.activity,
      name: upsert.name,
      minutes: upsert.minutes,
      isMatch: upsert.isMatch,
      ...placement,
    };
  });
  return { kind: 'plan', mealItems, workouts };
}
