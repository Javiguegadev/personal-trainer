/**
 * "Editar" on a line of a command's summary (spec 021 AC15, D9): the portion sheet, or the day,
 * minutes and effort of a logged session, give back the operation with every value computed again
 * here, never clamped (AC14). Nothing is written until "Confirmar".
 */
import {
  FOOD_LOG_LIMITS,
  VOICE_COMMAND_LIMITS,
  WORKOUT_LIMITS,
  type MealType,
  type Portion,
  type VoiceDropReason,
  type VoiceFoodItem,
  type VoiceOperation,
} from '@pt/contracts';
import { lastDays } from '../dates';
import { itemPortion } from '../food/item-request';
import { implausiblePortion } from '../food/meal-draft';
import { portionPreview } from '../food/portion';

/** A line of the summary: an operation with a local key (it has no id until it is written). */
export interface VoiceRow {
  key: string;
  op: VoiceOperation;
}

export type VoiceEditResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: Extract<
        VoiceDropReason,
        'out_of_range' | 'day_out_of_range' | 'nothing_to_change' | 'rules'
      >;
    };

const ok = <T>(value: T): VoiceEditResult<T> => ({ ok: true, value });
const fail = <T>(
  reason: Extract<VoiceEditResult<T>, { ok: false }>['reason'],
): VoiceEditResult<T> => ({
  ok: false,
  reason,
});

/** The snapshot of a portion, refused above 2000 g or ml (a serving times its count included). */
function snapshot(food: VoiceFoodItem['food'], portion: Portion) {
  const preview = portionPreview(food, portion);
  return preview && preview.grams <= FOOD_LOG_LIMITS.gramsMax ? preview.nutrients : null;
}

/**
 * A food of a command with the portion chosen on the portion sheet: the snapshot computed again, the
 * quantity no longer assumed (the user chose it), and «Revisa» kept on an implausible portion (D14).
 */
export function editVoiceFoodItem(
  item: VoiceFoodItem,
  portion: Portion,
): VoiceEditResult<VoiceFoodItem> {
  const nutrients = snapshot(item.food, portion);
  if (!nutrients) return fail('out_of_range');
  return ok({
    ...item,
    portion,
    quantityAssumed: false,
    doubtful: implausiblePortion(item.food, portion),
    nutrients,
  });
}

type MealOp = Extract<VoiceOperation, { kind: 'log_meal_items' | 'plan_meal_items' }>;

const isMeal = (op: VoiceOperation): op is MealOp =>
  op.kind === 'log_meal_items' || op.kind === 'plan_meal_items';

/**
 * "Editar" on one food of a meal: its new portion in place, or, with another meal chosen, the food
 * moves to that meal of the same day: into its line when the summary has one, else into a new line
 * (`newKey`) right after its own. A meal left without foods goes.
 */
export function editVoiceMealItem(
  rows: readonly VoiceRow[],
  edit: { key: string; index: number; portion: Portion; mealType: MealType },
  newKey: string,
): VoiceEditResult<VoiceRow[]> {
  const at = rows.findIndex((row) => row.key === edit.key);
  const op = rows[at]?.op;
  const item = op && isMeal(op) ? op.items[edit.index] : undefined;
  if (!op || !isMeal(op) || !item) return fail('nothing_to_change');
  const edited = editVoiceFoodItem(item, edit.portion);
  if (!edited.ok) return edited;

  if (edit.mealType === op.mealType) {
    const items = op.items.map((it, i) => (i === edit.index ? edited.value : it));
    return ok(rows.map((row, i) => (i === at ? { key: row.key, op: { ...op, items } } : row)));
  }

  const rest = op.items.filter((_, i) => i !== edit.index);
  const joins = rows.findIndex(
    ({ op: other }) =>
      other.kind === op.kind &&
      isMeal(other) &&
      other.localDate === op.localDate &&
      other.mealType === edit.mealType,
  );
  const next: VoiceRow[] = rows.flatMap((row, i): VoiceRow[] => {
    if (i === joins && isMeal(row.op)) {
      return [{ key: row.key, op: { ...row.op, items: [...row.op.items, edited.value] } }];
    }
    if (i !== at) return [row];
    const kept: VoiceRow[] = rest.length > 0 ? [{ key: row.key, op: { ...op, items: rest } }] : [];
    if (joins !== -1) return kept;
    const moved: MealOp = {
      ...op,
      mention: item.mention,
      mealType: edit.mealType,
      items: [edited.value],
    };
    return [...kept, { key: newKey, op: moved }];
  });
  return ok(next);
}

type MealChangeOp = Extract<VoiceOperation, { kind: 'edit_meal_item' | 'edit_planned_meal' }>;

/** The portion the portion sheet starts from: the new one, or the item's own. */
export function voiceMealChangePortion(op: MealChangeOp): Portion | null {
  return op.after.portion ?? itemPortion(op.before);
}

const samePortion = (a: Portion, b: Portion, foodUnit: string) =>
  a.kind === 'serving'
    ? b.kind === 'serving' && a.servingId === b.servingId && a.servings === b.servings
    : b.kind === 'grams' && a.grams === b.grams && (a.unit ?? foodUnit) === (b.unit ?? foodUnit);

/**
 * "Editar" on a change of a logged or planned item: the portion and the meal chosen. The item's own
 * portion keeps its snapshot (the write keeps it too); a quick add, or a food that left the catalog,
 * has no portion to change. Put back as it was, the change changes nothing.
 */
export function editVoiceMealChange<T extends MealChangeOp>(
  op: T,
  edit: { portion: Portion | null; mealType: MealType },
): VoiceEditResult<T> {
  const own = itemPortion(op.before);
  let portion: Portion | null = null;
  let nutrients = op.before.nutrients;
  if (edit.portion !== null && !(own && op.food && samePortion(edit.portion, own, op.food.unit))) {
    if (!op.food) return fail('rules');
    const computed = snapshot(op.food, edit.portion);
    if (!computed) return fail('out_of_range');
    portion = edit.portion;
    nutrients = computed;
  }
  const after = { ...op.after, mealType: edit.mealType, portion, nutrients };
  if (
    after.localDate === op.before.localDate &&
    after.mealType === op.before.mealType &&
    portion === null
  ) {
    return fail('nothing_to_change');
  }
  return ok({
    ...op,
    doubtful: portion !== null && op.food !== null && implausiblePortion(op.food, portion),
    after,
  });
}

/** The days a logged session can move to by voice: today and the 7 days before, newest first. */
export function voiceChangeDays(today: string): string[] {
  return lastDays(today, VOICE_COMMAND_LIMITS.changeDaysBack + 1);
}

type WorkoutChangeOp = Extract<VoiceOperation, { kind: 'edit_workout' | 'edit_activity' }>;

const wholeIn = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

/**
 * "Editar" on a change of a logged session (D24): its day, minutes and effort, checked as the command
 * checks them. Put back as it was, the change changes nothing.
 */
export function editVoiceWorkoutChange<T extends WorkoutChangeOp>(
  op: T,
  after: T['after'],
  today: string,
): VoiceEditResult<T> {
  if (
    !wholeIn(after.minutes, WORKOUT_LIMITS.activityMinutesMin, WORKOUT_LIMITS.minutesMax) ||
    (after.sessionRpe !== null &&
      !wholeIn(after.sessionRpe, WORKOUT_LIMITS.rpeMin, WORKOUT_LIMITS.rpeMax))
  ) {
    return fail('out_of_range');
  }
  if (!voiceChangeDays(today).includes(after.localDate)) return fail('day_out_of_range');
  const { before } = op;
  if (
    after.localDate === before.localDate &&
    after.minutes === before.minutes &&
    after.sessionRpe === before.sessionRpe
  ) {
    return fail('nothing_to_change');
  }
  return ok({ ...op, after });
}
