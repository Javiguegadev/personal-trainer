import {
  FOOD_LOG_LIMITS,
  MEAL_DRAFT_LIMITS,
  type DraftItem,
  type Food,
  type MealCorrectionChange,
  type MealCorrectionOperation,
  type MealCorrectionReading,
  type MealCorrectionResponse,
  type Portion,
} from '@pt/contracts';
import { checkPortion, implausiblePortion, portionForReplacement } from './meal-draft';
import { scalePortion } from './rations';

/** A row of the draft with its food, as the API or the mock resolved it. */
export interface CorrectionRow {
  key: string;
  food: Food;
  portion: Portion;
  mention: string;
  quantityAssumed: boolean;
  confidence: DraftItem['confidence'];
}

const sameCount = (a: Portion, b: Portion) =>
  a.kind === 'serving'
    ? b.kind === 'serving' && a.servingId === b.servingId && a.servings === b.servings
    : b.kind === 'grams' && a.grams === b.grams;

const hasQuantity = (op: MealCorrectionOperation) =>
  op.servings !== null || op.grams !== null || op.servingId !== null;

interface Amount {
  portion: Portion;
  assumed: boolean;
  low: boolean;
}

/**
 * The quantity an operation says for a food. Null when it is zero or out of the limits of the food log:
 * that operation is dropped (AC14). A fraction the log cannot count ("un cuarto") becomes its grams.
 */
function saidAmount(op: MealCorrectionOperation, food: Food): Amount | null {
  const known = food.servings.find((s) => s.id === op.servingId);
  // A count without a serving of the food: of its first one, to check.
  const serving = known ?? (op.grams === null ? food.servings[0] : undefined);
  const { gramsMin, gramsMax, servingsMin, servingsMax, servingsStep } = FOOD_LOG_LIMITS;
  const servings = op.servings ?? 1;
  const asked = serving ? serving.grams * servings : op.grams;
  if (asked === null || servings <= 0) return null;
  const grams = Math.round(asked * 10) / 10;
  if (grams < gramsMin || grams > gramsMax) return null;
  const counts =
    servings >= servingsMin && servings <= servingsMax && Number.isInteger(servings / servingsStep);
  return {
    portion:
      serving && counts
        ? { kind: 'serving', servingId: serving.id, servings }
        : { kind: 'grams', grams },
    assumed: op.estimated,
    low: serving !== undefined && known === undefined,
  };
}

/** A factor of the amount the row has ("la mitad"): what was not sure stays so. */
function scaledAmount(op: MealCorrectionOperation, row: CorrectionRow, food: Food, from: Portion) {
  const factor = op.factor ?? 1;
  const portion = factor > 0 ? scalePortion(food, from, factor) : null;
  return (
    portion && {
      portion,
      assumed: row.quantityAssumed || (op.factor !== null && op.estimated),
      low: row.confidence === 'low',
    }
  );
}

/**
 * The changes a sentence makes to a draft (spec 038 AC14, AC15). The model chose the rows, the foods and
 * the quantities it read; this keeps only operations on known rows (one per row) with foods the search
 * returned (`candidates`), computes the portions and drops what changes nothing. A new food the search
 * did not find goes to the words not found with the row it replaces, which stays until the user finds it.
 */
export function mealCorrection(
  reading: MealCorrectionReading,
  rows: readonly CorrectionRow[],
  candidates: ReadonlyMap<string, Food>,
): MealCorrectionResponse {
  if (reading.status !== 'ok') return { status: 'no_change' };
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const touched = new Set<string>();
  const changes: MealCorrectionChange[] = [];
  const unresolved: { mention: string; replaces: string | null }[] = [];
  let count = rows.length;

  for (const op of reading.operations) {
    const mention = op.mention.trim().slice(0, MEAL_DRAFT_LIMITS.mentionMax);
    const item = (food: Food, { portion, assumed, low }: Amount) =>
      ({
        food,
        portion,
        mention: mention || food.name,
        confidence: low || implausiblePortion(food, portion) ? 'low' : 'high',
        quantityAssumed: assumed,
        inferred: false,
      }) satisfies DraftItem;
    const food = op.foodId === null ? undefined : candidates.get(op.foodId);

    if (op.action === 'add') {
      if (count + unresolved.length >= MEAL_DRAFT_LIMITS.itemsMax) continue;
      if (!food) {
        if (mention) unresolved.push({ mention, replaces: null });
        continue;
      }
      let amount: Amount | null;
      if (hasQuantity(op)) {
        amount = saidAmount(op, food);
      } else {
        // Its usual serving, times what was said ("media pizza" as a factor).
        const usual = checkPortion({ ...op, quantityAssumed: true }, food);
        const portion =
          op.factor === null ? usual.portion : scalePortion(food, usual.portion, op.factor);
        amount = portion && { portion, assumed: usual.quantityAssumed, low: usual.doubtful };
      }
      if (!amount) continue;
      changes.push({ kind: 'add', item: item(food, amount) });
      count++;
      continue;
    }

    const row = op.row === null ? undefined : byKey.get(op.row);
    if (!row || touched.has(row.key)) continue;

    if (op.action === 'remove') {
      touched.add(row.key);
      changes.push({ kind: 'remove', key: row.key });
      count--;
      continue;
    }

    if (op.action === 'swap') {
      if (!food) {
        if (!mention) continue;
        touched.add(row.key);
        unresolved.push({ mention, replaces: row.key });
        continue;
      }
      if (food.id !== row.food.id) {
        const amount = hasQuantity(op)
          ? saidAmount(op, food)
          : scaledAmount(op, row, food, portionForReplacement(row.portion, row.food, food));
        if (!amount) continue;
        touched.add(row.key);
        changes.push({ kind: 'update', key: row.key, item: item(food, amount) });
        continue;
      }
      // The food it already has: only its quantity can change.
    }

    if (!hasQuantity(op) && op.factor === null) continue;
    const amount = hasQuantity(op)
      ? saidAmount(op, row.food)
      : scaledAmount(op, row, row.food, row.portion);
    if (!amount) continue;
    const unsure = row.quantityAssumed || row.confidence === 'low';
    if (sameCount(amount.portion, row.portion) && !unsure) continue;
    touched.add(row.key);
    changes.push({
      kind: 'update',
      key: row.key,
      item: { ...item(row.food, amount), mention: row.mention },
    });
  }

  if (changes.length === 0 && unresolved.length === 0) return { status: 'no_change' };
  return { status: 'ok', changes, unresolved };
}
