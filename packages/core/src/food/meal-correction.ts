import {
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
}

const sameCount = (a: Portion, b: Portion) =>
  a.kind === 'serving'
    ? b.kind === 'serving' && a.servingId === b.servingId && a.servings === b.servings
    : b.kind === 'grams' && a.grams === b.grams;

const hasQuantity = (op: MealCorrectionOperation) =>
  op.servings !== null || op.grams !== null || op.servingId !== null;

/**
 * The changes a sentence makes to a draft (spec 038 AC14, AC15). The model chose the rows, the foods and
 * the quantities it read; this keeps only operations on known rows (one per row) with foods the search
 * returned (`candidates`), computes the portions and drops what changes nothing. A new food the search
 * did not find goes to the words not found, and its row stays as it was.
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
  const unresolved: { mention: string }[] = [];
  let count = rows.length;

  for (const op of reading.operations) {
    const mention = op.mention.trim().slice(0, MEAL_DRAFT_LIMITS.mentionMax);
    const item = (food: Food, portion: Portion, checked?: { assumed: boolean; low: boolean }) =>
      ({
        food,
        portion,
        mention: mention || food.name,
        confidence: checked?.low || implausiblePortion(food, portion) ? 'low' : 'high',
        quantityAssumed: checked?.assumed ?? false,
        inferred: false,
      }) satisfies DraftItem;
    const food = op.foodId === null ? undefined : candidates.get(op.foodId);

    if (op.action === 'add') {
      if (count + unresolved.length >= MEAL_DRAFT_LIMITS.itemsMax) continue;
      if (!food) {
        if (mention) unresolved.push({ mention });
        continue;
      }
      const checked = checkPortion({ ...op, quantityAssumed: !hasQuantity(op) }, food);
      const portion = checked.portion;
      changes.push({
        kind: 'add',
        item: item(food, portion, { assumed: checked.quantityAssumed, low: checked.doubtful }),
      });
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
        if (mention) unresolved.push({ mention });
        continue;
      }
      if (food.id === row.food.id && !hasQuantity(op)) continue;
      touched.add(row.key);
      if (hasQuantity(op)) {
        const checked = checkPortion({ ...op, quantityAssumed: false }, food);
        changes.push({
          kind: 'update',
          key: row.key,
          item: item(food, checked.portion, {
            assumed: checked.quantityAssumed,
            low: checked.doubtful,
          }),
        });
      } else {
        const portion = portionForReplacement(row.portion, row.food, food);
        changes.push({ kind: 'update', key: row.key, item: item(food, portion) });
      }
      continue;
    }

    // set_portion: a factor of what the row has, or the quantity said.
    let portion: Portion | null = null;
    let low = false;
    if (op.factor !== null) {
      portion = op.factor > 0 ? scalePortion(row.food, row.portion, op.factor) : null;
    } else if (hasQuantity(op)) {
      const checked = checkPortion({ ...op, quantityAssumed: false }, row.food);
      portion = checked.portion;
      low = checked.doubtful;
    }
    if (!portion || sameCount(portion, row.portion)) continue;
    touched.add(row.key);
    changes.push({
      kind: 'update',
      key: row.key,
      item: { ...item(row.food, portion, { assumed: false, low }), mention: row.mention },
    });
  }

  if (changes.length === 0 && unresolved.length === 0) return { status: 'no_change' };
  return { status: 'ok', changes, unresolved };
}
