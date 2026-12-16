import {
  COMMUNITY_LIMITS,
  RECIPE_LIMITS,
  type Food,
  type Portion,
  type QuantityUnit,
  type Recipe,
  type RecipeIngredient,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import {
  checkRecipe,
  communityTextProblems,
  formatDecimal,
  formatNumber,
  ingredientFromFood,
  initialPortion,
  parseRecipeTotalField,
  recipeAsFood,
  recipeDraftInputs,
  recipeFromDraft,
  recipeIngredientPortion,
  type RecipeDraftIngredient,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import {
  useFavouriteFoods,
  useFoods,
  useRecipePublication,
  useRecipeSaving,
  useSaveRecipe,
  useSetFavouriteFood,
} from '@/lib/api';
import { newId } from '@/lib/id';
import { setRecipeIngredients, useRecipeIngredients } from '@/lib/recipeDraft';
import type { VoiceRecipeConfirmation } from '@/lib/voiceDraft';
import { AppText } from './AppText';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { IngredientRow } from './IngredientRow';
import { Notice } from './Notice';
import { PortionSheet } from './PortionSheet';
import { PublishRecipeSheet } from './PublishRecipeSheet';
import { RecipeCommunitySection } from './RecipeCommunitySection';
import { Screen } from './Screen';
import { Stepper } from './Stepper';
import { TextField } from './TextField';

/** A recipe's values as the form edits them. */
export interface RecipeFormValues {
  name: string;
  unit: QuantityUnit;
  servings: number;
  totalQuantity: number | null;
  ingredients: readonly RecipeDraftIngredient[];
}

/**
 * The form opened from a voice command's summary (spec 021 D9): the command's recipe fills it, and
 * "Listo" gives it back with the questions answered here instead of saving it.
 */
export interface RecipeFormVoice extends RecipeFormValues {
  /** False when the values cannot become the command's recipe. */
  onDone: (values: RecipeFormValues, answered: VoiceRecipeConfirmation[]) => boolean;
}

interface RecipeFormProps {
  /** The client id of a new recipe, or the id of the one being edited. */
  recipeId: string;
  /** The recipe being edited (spec 020 AC16); a new recipe when null. */
  recipe: Recipe | null;
  /** False with an eating-disorder signal (AC20): portions without kcal, no preview of values. */
  showNumbers: boolean;
  onSaved: (food: Food, created: boolean) => void;
  onCancel: () => void;
  voice?: RecipeFormVoice;
}

type Errors = Partial<Record<'name' | 'ingredients' | 'servings' | 'total', string>>;

/**
 * "Crear receta" (spec 020 AC8–AC12, AC16–AC18, AC20): a name, whether it is a drink, the ingredients
 * (picked in the add screen, AC9), the servings and an optional final weight, with a preview of one
 * serving computed as the API will compute it. Saving is optimistic and queued like an own food.
 */
export function RecipeForm({
  recipeId,
  recipe,
  showNumbers,
  onSaved,
  onCancel,
  voice,
}: RecipeFormProps) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const save = useSaveRecipe();
  const favourites = useFavouriteFoods(locale);
  const setFavourite = useSetFavouriteFood();
  const r = t.food.recipe;
  const formErrors: Record<string, string> = t.onboarding.form.errors;
  const textProblems: Record<string, string> = t.community.textProblems;
  // A stored recipe of the user, not a voice command's: its place in the community (spec 026).
  const stored = recipe !== null && !voice;
  const community = useRecipePublication(stored ? recipeId : null, locale);
  const saving = useRecipeSaving(stored ? recipeId : null);
  const publication = community.data?.publication ?? null;
  const [publishing, setPublishing] = useState(false);
  const [communityDone, setCommunityDone] = useState<string | null>(null);

  const [name, setName] = useState(recipe?.food.name ?? voice?.name ?? '');
  const [drink, setDrink] = useState((recipe?.food.unit ?? voice?.unit) === 'ml');
  const [servings, setServings] = useState(
    recipe?.servings ?? voice?.servings ?? RECIPE_LIMITS.servingsMin,
  );
  const startTotal = recipe ? recipe.totalQuantity : (voice?.totalQuantity ?? null);
  const [totalText, setTotalText] = useState(
    startTotal != null ? formatDecimal(startTotal, locale, 1) : '',
  );
  // The servings keep their ids, so logged items keep pointing to "1 ración" (spec 006 AC12).
  const [servingIds] = useState(() => ({
    one: recipe?.food.servings[0]?.id ?? newId(),
    whole: recipe?.food.servings[1]?.id ?? newId(),
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [confirm, setConfirm] = useState<'total' | 'oil' | null>(null);
  /** The ingredient whose portion is open. */
  const [editing, setEditing] = useState<string | null>(null);

  // The ingredients live in a store the picker writes to; this screen owns them while it is open.
  /** The ingredients the screen opened with: any change makes a new list. */
  const [startIngredients] = useState<readonly RecipeDraftIngredient[]>(() =>
    voice
      ? voice.ingredients
      : (recipe?.ingredients ?? []).map((stored) => ({ kind: 'stored', id: stored.id, stored })),
  );
  useEffect(() => {
    setRecipeIngredients(startIngredients);
    return () => setRecipeIngredients([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with the recipe the screen opened
  }, []);
  const ingredients = useRecipeIngredients();
  // The foods of the stored ingredients, from the cache or the API: their current values (AC17).
  const foods = useFoods(
    ingredients.flatMap((i) => (i.kind === 'stored' && i.stored.foodId ? [i.stored.foodId] : [])),
    locale,
  );

  const unit: QuantityUnit = drink ? 'ml' : 'g';
  const total = parseRecipeTotalField(totalText);
  const request: RecipeUpsertRequest = {
    name: name.trim(),
    unit,
    servings,
    totalQuantity: total.ok ? total.total : null,
    ingredients: recipeDraftInputs(ingredients),
    servingIds,
    locale,
  };
  const built =
    ingredients.length > 0 ? recipeFromDraft(recipeId, request, ingredients, foods) : null;
  const computation = built?.ok ? built.computation : null;

  const foodOf = (ingredient: RecipeDraftIngredient): Food | null =>
    ingredient.kind === 'food'
      ? ingredient.food
      : ingredient.stored.foodId
        ? (foods.get(ingredient.stored.foodId) ?? null)
        : null;
  const shownIngredient = (ingredient: RecipeDraftIngredient, index: number): RecipeIngredient =>
    built?.ok
      ? built.ingredients[index]!
      : ingredient.kind === 'stored'
        ? ingredient.stored
        : (ingredientFromFood(ingredient.id, ingredient.food, ingredient.portion) ?? {
            id: ingredient.id,
            foodId: ingredient.food.id,
            servingId: null,
            servings: null,
            servingLabel: null,
            quantity: 0,
            unit: ingredient.food.unit,
            label: ingredient.food.name,
            nutrients: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null },
          });

  const changed = () => {
    setErrors({});
    setConfirm(null);
  };
  const replaceIngredient = (id: string, food: Food, portion: Portion) => {
    setRecipeIngredients(
      ingredients.map((i) => (i.id === id ? { kind: 'food', id, food, portion } : i)),
    );
    changed();
  };
  const removeIngredient = (id: string) => {
    setRecipeIngredients(ingredients.filter((i) => i.id !== id));
    changed();
  };

  const submit = (confirmed: { total?: boolean; oil?: boolean }) => {
    const found: Errors = {};
    if (request.name.length < 1 || request.name.length > RECIPE_LIMITS.nameMax) {
      found.name = r.nameError;
    } else if (publication) {
      // A published recipe's name is screened again (spec 026 AC4).
      const problem = communityTextProblems(request.name)[0];
      if (problem) found.name = textProblems[problem];
    }
    if (!total.ok) found.total = formErrors[total.error] ?? t.errors.validation_error;
    if (ingredients.length === 0) found.ingredients = r.noIngredients;
    else if (!built?.ok) found.ingredients = t.errors.validation_error;
    if (Object.keys(found).length > 0 || !built?.ok) return setErrors(found);
    const check = checkRecipe(built.computation);
    if (check.problems.includes('too_concentrated')) found.total = r.tooConcentrated;
    if (check.problems.includes('serving_too_large')) found.servings = r.servingTooLarge;
    if (check.problems.includes('serving_too_small')) found.servings = r.servingTooSmall;
    if (Object.keys(found).length > 0) return setErrors(found);
    // Asked, not blocked (AC12); the oil question pushes calorie accuracy, so not under AC20.
    if (check.confirmTotal && !confirmed.total) return setConfirm('total');
    if (showNumbers && check.confirmOil && !confirmed.oil) return setConfirm('oil');
    if (voice) {
      const answered: VoiceRecipeConfirmation[] = [
        ...(check.confirmTotal && confirmed.total ? (['total_quantity'] as const) : []),
        ...(check.confirmOil && confirmed.oil ? (['oil'] as const) : []),
      ];
      const values = { name: request.name, unit, servings, totalQuantity: request.totalQuantity };
      if (!voice.onDone({ ...values, ingredients }, answered)) {
        setErrors({ ingredients: t.errors.validation_error });
      }
      return;
    }
    const preview: Recipe = {
      food: recipeAsFood(recipeId, request, built.computation, locale),
      servings,
      totalQuantity: request.totalQuantity,
      ingredients: built.ingredients,
      stale: false,
    };
    save.mutate({ id: recipeId, request, preview });
    onSaved(preview.food, recipe === null);
  };

  if (publishing && recipe) {
    return (
      <PublishRecipeSheet
        recipeId={recipeId}
        ingredientLabels={recipe.ingredients.map((i) => i.label)}
        publication={publication}
        onDone={(published, changedTexts) => {
          setPublishing(false);
          // A recipe published again after a removal goes to review: its state says so.
          setCommunityDone(
            published?.status === 'in_review'
              ? null
              : changedTexts
                ? t.community.changedDone
                : t.community.publishedDone,
          );
        }}
        onCancel={() => setPublishing(false)}
      />
    );
  }

  const editingIngredient = ingredients.find((i) => i.id === editing);
  const editingFood = editingIngredient ? foodOf(editingIngredient) : null;
  if (editingIngredient && editingFood) {
    const favouriteIds = new Set((favourites.data ?? []).map((f) => f.id));
    const current =
      editingIngredient.kind === 'food'
        ? editingIngredient.portion
        : recipeIngredientPortion(editingIngredient.stored);
    return (
      <PortionSheet
        food={editingFood}
        initial={initialPortion(editingFood, current)}
        favourite={favouriteIds.has(editingFood.id)}
        onToggleFavourite={() =>
          setFavourite.mutate({
            food: editingFood,
            favourite: !favouriteIds.has(editingFood.id),
            locale,
          })
        }
        showNumbers={showNumbers}
        submitLabel={t.food.portion.save}
        onSubmit={(portion) => {
          replaceIngredient(editingIngredient.id, editingFood, portion);
          setEditing(null);
        }}
        onCancel={() => setEditing(null)}
      />
    );
  }

  const n = (value: number, decimals = 0) => formatNumber(value, locale, decimals);
  const startTotalText = startTotal != null ? formatDecimal(startTotal, locale, 1) : '';
  const dirty =
    recipe !== null &&
    (name !== recipe.food.name ||
      drink !== (recipe.food.unit === 'ml') ||
      servings !== recipe.servings ||
      totalText !== startTotalText ||
      ingredients !== startIngredients);
  // What the API checks again, said before the sheet opens (AC1).
  const publishBlocker = dirty
    ? t.community.saveFirst
    : saving
      ? t.community.syncing
      : ingredients.length < COMMUNITY_LIMITS.ingredientsMin
        ? t.community.needsTwoIngredients
        : ingredients.some((i) => i.kind === 'stored' && i.stored.foodId === null)
          ? t.community.goneIngredient
          : null;
  const full = ingredients.length >= RECIPE_LIMITS.ingredientsMax;
  const per = computation?.perServing;
  const macros = per
    ? [
        { key: 'protein', label: t.targets.protein, value: per.proteinG },
        { key: 'carbs', label: t.targets.carbs, value: per.carbsG },
        { key: 'fat', label: t.targets.fat, value: per.fatG },
      ]
    : [];

  return (
    <Screen
      testID="recipe-form"
      footer={
        <>
          {confirm ? (
            <Notice
              tone="warning"
              title={confirm === 'total' ? r.confirmTitle : r.confirmOilTitle}
              message={
                confirm === 'total' && computation
                  ? format(r.confirmTotal, {
                      total: n(computation.total, 1),
                      sum: n(computation.ingredientSum, 1),
                      unit,
                    })
                  : r.confirmOil
              }
              testID={`recipe-confirm-${confirm}`}
            >
              <Button
                label={r.confirmYes}
                onPress={() => submit({ total: true, oil: confirm === 'oil' })}
                testID="recipe-confirm-yes"
              />
              <Button variant="ghost" label={r.confirmNo} onPress={() => setConfirm(null)} />
            </Notice>
          ) : (
            <Button
              label={voice ? t.voice.command.editor.done : r.save}
              onPress={() => submit({})}
              testID="recipe-submit"
            />
          )}
          <Button
            variant="ghost"
            label={t.food.portion.cancel}
            onPress={onCancel}
            testID="recipe-cancel"
          />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {recipe ? r.editTitle : r.title}
      </AppText>
      <AppText tone="muted">{r.text}</AppText>
      {community.data?.basedOn ? (
        <AppText tone="muted" testID="recipe-based-on">
          {format(t.community.basedOn, { alias: community.data.basedOn.alias })}
        </AppText>
      ) : null}
      {communityDone ? (
        <Notice tone="success" message={communityDone} testID="recipe-community-done" />
      ) : null}
      {recipe?.stale ? <Notice tone="info" message={r.stale} testID="recipe-stale" /> : null}

      <TextField
        label={r.name}
        value={name}
        onChangeText={(text) => {
          setName(text);
          changed();
        }}
        error={errors.name}
        maxLength={RECIPE_LIMITS.nameMax}
        testID="recipe-name"
      />
      <Checkbox
        label={r.drink}
        checked={drink}
        onChange={(checked) => {
          setDrink(checked);
          changed();
        }}
        testID="recipe-drink"
      />

      <View style={styles.section}>
        <AppText variant="label" accessibilityRole="header">
          {r.ingredients}
        </AppText>
        {ingredients.length === 0 ? (
          <AppText tone="muted" testID="recipe-ingredients-hint">
            {showNumbers ? r.ingredientsHint : r.ingredientsHintPlain}
          </AppText>
        ) : (
          <View testID="recipe-ingredients">
            {ingredients.map((ingredient, index) => {
              const food = foodOf(ingredient);
              const gone = ingredient.kind === 'stored' && ingredient.stored.foodId === null;
              return (
                <IngredientRow
                  key={ingredient.id}
                  ingredient={shownIngredient(ingredient, index)}
                  showNumbers={showNumbers}
                  gone={gone}
                  onPress={food && !gone ? () => setEditing(ingredient.id) : null}
                  onRemove={() => removeIngredient(ingredient.id)}
                  testID={`recipe-ingredient-${index}`}
                />
              );
            })}
          </View>
        )}
        {errors.ingredients ? (
          <Notice tone="danger" message={errors.ingredients} testID="recipe-ingredients-error" />
        ) : null}
        {full ? (
          <AppText variant="caption" tone="muted">
            {r.ingredientsMax}
          </AppText>
        ) : null}
        <Button
          variant="secondary"
          label={r.addIngredient}
          onPress={() => router.push({ pathname: '/food/add', params: { pick: 'recipe' } })}
          disabled={full}
          testID="recipe-add-ingredient"
        />
      </View>

      <Stepper
        label={r.servings}
        value={servings}
        min={RECIPE_LIMITS.servingsMin}
        max={RECIPE_LIMITS.servingsMax}
        onChange={(value) => {
          setServings(value);
          changed();
        }}
        decreaseLabel={r.servingsDecrease}
        increaseLabel={r.servingsIncrease}
        testID="recipe-servings"
      />
      {errors.servings ? (
        <Notice tone="danger" message={errors.servings} testID="recipe-servings-error" />
      ) : null}
      <TextField
        label={drink ? r.totalMl : r.totalG}
        value={totalText}
        onChangeText={(text) => {
          setTotalText(text);
          changed();
        }}
        error={errors.total}
        // Weighing a cooked dish is a calorie-accuracy habit: not prompted under AC20.
        hint={showNumbers ? r.totalHint : undefined}
        keyboardType="decimal-pad"
        inputMode="decimal"
        testID="recipe-total"
      />

      {computation ? (
        <View
          style={[styles.preview, { backgroundColor: colors.surface, borderColor: colors.border }]}
          accessibilityLiveRegion="polite"
          aria-live="polite"
          testID="recipe-preview"
        >
          <AppText variant="label" accessibilityRole="header">
            {r.previewTitle}
          </AppText>
          {showNumbers && per ? (
            <AppText variant="title" testID="recipe-preview-kcal">
              {format(t.food.kcal, { value: n(Math.round(per.kcal)) })}
            </AppText>
          ) : null}
          <AppText tone="muted" testID="recipe-preview-size">
            {format(r.servingSize, { quantity: n(computation.servingQuantity, 1), unit })}
          </AppText>
          {showNumbers
            ? macros.map((macro) => (
                <View
                  key={macro.key}
                  style={[styles.macro, { borderTopColor: colors.border }]}
                  testID={`recipe-preview-${macro.key}`}
                >
                  <AppText variant="label" weight="regular" tone="muted">
                    {macro.label}
                  </AppText>
                  <AppText weight="bold">
                    {format(t.targets.gramsValue, { value: n(macro.value, 1) })}
                  </AppText>
                </View>
              ))
            : null}
        </View>
      ) : null}

      {stored ? (
        <RecipeCommunitySection
          recipeId={recipeId}
          state={community.data}
          loadFailed={community.isError}
          onRetry={() => void community.refetch()}
          blocker={publishBlocker}
          onPublish={() => {
            setCommunityDone(null);
            setPublishing(true);
          }}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: tokens.space.sm },
  preview: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.xs,
  },
  macro: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: tokens.space.sm,
    paddingVertical: tokens.space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
