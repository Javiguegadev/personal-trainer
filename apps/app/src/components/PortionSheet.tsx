import { FOOD_LOG_LIMITS, type Food, type Portion } from '@pt/contracts';
import {
  formatDecimal,
  formatNumber,
  gramsFieldFromPortion,
  parseGramsField,
  portionPreview,
  servingsMaxFor,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { ProductNotes } from './ProductNotes';
import { ChoiceGroup } from './ChoiceGroup';
import { FavouriteStar } from './FoodRow';
import { Screen } from './Screen';
import { Stepper } from './Stepper';
import { TextField } from './TextField';

const GRAMS = 'grams';

interface PortionSheetProps {
  food: Food;
  /** The portion preselected (`initialPortion`): the first serving, or the one used the last time. */
  initial: Portion;
  favourite?: boolean;
  /** Absent where favourites are not the user's own (a professional's proposal, spec 022): no star. */
  onToggleFavourite?: () => void;
  /** False with an eating-disorder signal: grams only, no kcal or macros (AC18). */
  showNumbers: boolean;
  submitLabel: string;
  onSubmit: (portion: Portion) => void;
  onCancel: () => void;
  /** More fields under the portion (the meal and "Delete" when editing an item). */
  children?: ReactNode;
  testID?: string;
}

/**
 * The portion of a food (spec 005 AC8): its household servings as chips with a stepper of half servings,
 * or grams; it previews what the portion adds, and the buttons stay above the keyboard (Screen footer).
 * A food labelled per 100 ml is measured in millilitres, and a scanned product shows its brand and the
 * notes of its source (spec 006 AC5). A recipe says so, with its number of ingredients (spec 020 AC15),
 * and the stepper never passes 2000 g or ml.
 */
export function PortionSheet({
  food,
  initial,
  favourite,
  onToggleFavourite,
  showNumbers,
  submitLabel,
  onSubmit,
  onCancel,
  children,
  testID = 'portion-sheet',
}: PortionSheetProps) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const p = t.food.portion;
  const [choice, setChoice] = useState<string>(
    initial.kind === 'serving' ? initial.servingId : GRAMS,
  );
  const [servings, setServings] = useState(initial.kind === 'serving' ? initial.servings : 1);
  const [gramsText, setGramsText] = useState(
    initial.kind === 'grams' ? formatDecimal(initial.grams, locale, 1) : '',
  );
  const [gramsError, setGramsError] = useState<string | null>(null);

  const parsedGrams = parseGramsField(gramsText);
  const serving = food.servings.find((s) => s.id === choice);
  const servingsMax = serving ? servingsMaxFor(serving.grams) : FOOD_LOG_LIMITS.servingsMax;
  // A larger serving chosen after a count: the count drops to what fits.
  const count = Math.min(servings, servingsMax);
  const portion: Portion | null =
    choice !== GRAMS
      ? { kind: 'serving', servingId: choice, servings: count }
      : parsedGrams.ok
        ? { kind: 'grams', grams: parsedGrams.grams }
        : null;
  const preview = portion ? portionPreview(food, portion) : null;

  const choose = (next: string) => {
    // "Gramos" starts from the grams of the portion chosen so far.
    if (next === GRAMS && portion?.kind === 'serving') {
      setGramsText(gramsFieldFromPortion(food, portion, locale));
    }
    setChoice(next);
    setGramsError(null);
  };

  const submit = () => {
    if (portion) return onSubmit(portion);
    const formErrors: Record<string, string> = t.onboarding.form.errors;
    setGramsError(
      (parsedGrams.ok ? undefined : formErrors[parsedGrams.error]) ?? t.errors.validation_error,
    );
  };

  const n = (value: number, decimals = 0) => formatNumber(value, locale, decimals);
  const quantityLabel = food.unit === 'ml' ? p.millilitres : p.grams;
  const r = t.food.recipe;
  // A dish variant is a catalog recipe: "Plato · 6 ingredientes" (spec 025 AC2).
  const dish = food.origin === 'dish';
  const recipeCount = food.recipe
    ? food.recipe.ingredients === 1
      ? r.ingredientsOne
      : format(r.ingredientsOther, { count: String(food.recipe.ingredients) })
    : null;
  // Without a final weight its values are per 100 g of raw ingredients: grams of the cooked dish do
  // not match (spec 020 AC15). Not prompted with an eating-disorder signal (AC20).
  const gramsHint =
    food.recipe && food.recipe.totalQuantity === null && showNumbers
      ? dish
        ? t.dishes.gramsHint
        : r.gramsHint
      : undefined;
  const macros = preview
    ? [
        { key: 'protein', label: t.targets.protein, value: preview.nutrients.proteinG },
        { key: 'carbs', label: t.targets.carbs, value: preview.nutrients.carbsG },
        { key: 'fat', label: t.targets.fat, value: preview.nutrients.fatG },
      ]
    : [];

  return (
    <Screen
      testID={testID}
      footer={
        <>
          <Button label={submitLabel} onPress={submit} testID="portion-submit" />
          <Button variant="ghost" label={p.cancel} onPress={onCancel} testID="portion-cancel" />
        </>
      }
    >
      <View style={styles.header}>
        <View style={styles.name}>
          <AppText variant="title">{food.name}</AppText>
          {food.brand ? (
            <AppText tone="muted" testID="portion-brand">
              {food.brand}
            </AppText>
          ) : null}
          {recipeCount ? (
            <AppText tone="muted" testID="portion-recipe">
              {format(dish ? t.dishes.summary : r.summary, { count: recipeCount })}
            </AppText>
          ) : null}
        </View>
        {onToggleFavourite ? (
          <FavouriteStar
            name={food.name}
            favourite={favourite ?? false}
            onToggle={onToggleFavourite}
            testID="portion-star"
          />
        ) : null}
      </View>

      <ChoiceGroup
        label={p.serving}
        options={[
          ...food.servings.map((serving) => ({
            value: serving.id,
            label: format(p.servingOption, {
              label: serving.label,
              grams: n(serving.grams, 1),
              unit: food.unit,
            }),
          })),
          { value: GRAMS, label: quantityLabel },
        ]}
        value={choice}
        onChange={choose}
        testID="portion-serving"
      />

      {choice === GRAMS ? (
        <TextField
          label={quantityLabel}
          value={gramsText}
          onChangeText={(text) => {
            setGramsText(text);
            setGramsError(null);
          }}
          error={gramsError}
          hint={gramsHint}
          keyboardType="decimal-pad"
          inputMode="decimal"
          selectTextOnFocus
          autoFocus
          testID="portion-grams"
        />
      ) : (
        <Stepper
          label={p.quantity}
          value={count}
          min={FOOD_LOG_LIMITS.servingsMin}
          max={servingsMax}
          step={FOOD_LOG_LIMITS.servingsInputStep}
          formatValue={(value) => formatDecimal(value, locale, 1)}
          onChange={setServings}
          decreaseLabel={p.decrease}
          increaseLabel={p.increase}
          testID="portion-quantity"
        />
      )}

      <View
        style={[styles.preview, { backgroundColor: colors.surface, borderColor: colors.border }]}
        accessibilityLiveRegion="polite"
        aria-live="polite"
        testID="portion-preview"
      >
        {showNumbers ? (
          <AppText variant="title" testID="portion-kcal">
            {preview ? format(t.food.kcal, { value: n(Math.round(preview.nutrients.kcal)) }) : '—'}
          </AppText>
        ) : null}
        <AppText tone="muted" testID="portion-total">
          {preview ? format(p.total, { grams: n(preview.grams, 1), unit: food.unit }) : '—'}
        </AppText>
        {showNumbers && preview ? (
          <View style={styles.macros}>
            {macros.map((macro) => (
              <View
                key={macro.key}
                style={[styles.macro, { borderTopColor: colors.border }]}
                testID={`portion-${macro.key}`}
              >
                <AppText variant="label" weight="regular" tone="muted">
                  {macro.label}
                </AppText>
                <AppText weight="bold">
                  {format(t.targets.gramsValue, { value: n(macro.value, 1) })}
                </AppText>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <ProductNotes food={food} />
      {children}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space.sm },
  name: { flex: 1 },
  preview: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.xs,
  },
  macros: { marginTop: tokens.space.xs },
  macro: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: tokens.space.sm,
    paddingVertical: tokens.space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
