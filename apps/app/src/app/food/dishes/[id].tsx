import { foodKeys, isApiError } from '@pt/api-client';
import {
  DishVariantSchema,
  type Dish,
  type DishVariant,
  type DishVariantInfo,
  type Food,
} from '@pt/contracts';
import {
  allergenNames,
  formatList,
  formatNumber,
  formatPortion,
  initialPortion,
  planTargetWeeks,
  portionPreview,
  showsFoodNumbers,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { ChoiceGroup } from '@/components/ChoiceGroup';
import { useDayLabel } from '@/components/DaySelector';
import { Notice } from '@/components/Notice';
import { Screen } from '@/components/Screen';
import { StarRating } from '@/components/StarRating';
import { useCommunityText } from '@/hooks/useCommunityText';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  useDish,
  useDishRating,
  useFavouriteFoods,
  useMe,
  useRate,
  useSetFavouriteFood,
} from '@/lib/api';
import { announceDishChoice } from '@/lib/dishChoice';
import { queryClient } from '@/lib/query';

/**
 * What the add screen underneath does with the version chosen here (`log`, `plan`); `view`: opened
 * from a proposed menu, to read only. Absent when opened alone.
 */
type Mode = 'log' | 'plan' | 'view';

/**
 * A dish (spec 025 AC3): its versions side by side with their kcal and macros per serving, the
 * ingredients and steps of the chosen one, the time, the allergens and the diets, "Guardar" and the
 * stars (spec 026 AC8, AC9), and "Añadir al registro" / "Planificar". `?variant=` opens on a version; `?mode=` says it was opened from the add
 * screen, which takes the chosen version back (`dishChoice`) in its own mode, or from a menu.
 */
export default function DishRoute() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const me = useMe();
  const params = useLocalSearchParams<{ id: string; variant?: string; mode?: string }>();
  const dish = useDish(params.id ?? null, locale);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/food'));
  const closeButton = closeButtonOf(t.dishes.close, close);

  if (!me.data?.profile) return <BlockingState />;
  if (dish.isError) {
    const gone = isApiError(dish.error, 'not_found');
    return (
      <Screen testID="dish-load-error" footer={closeButton}>
        <Notice
          tone={gone ? 'info' : 'danger'}
          message={gone ? t.dishes.notFound : t.dishes.loadError}
          testID={gone ? 'dish-not-found' : 'dish-error'}
        />
        {gone ? null : (
          <Button label={t.common.retry} onPress={() => void dish.refetch()} testID="dish-retry" />
        )}
      </Screen>
    );
  }
  if (!dish.data) {
    return (
      <Screen testID="dish-loading" footer={closeButton}>
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      </Screen>
    );
  }
  const variant = DishVariantSchema.safeParse(params.variant);
  const mode =
    params.mode === 'log' || params.mode === 'plan' || params.mode === 'view' ? params.mode : null;
  return (
    <DishView
      dish={dish.data}
      initialVariant={variant.success ? variant.data : null}
      mode={mode}
      showNumbers={showsFoodNumbers(me.data.profile.safetyFlags)}
      close={close}
    />
  );
}

/** One serving of a version ("1 ración") and what it brings. */
function servingOf(food: Food) {
  const portion = initialPortion(food, null);
  return { portion, preview: portionPreview(food, portion) };
}

function DishView({
  dish,
  initialVariant,
  mode,
  showNumbers,
  close,
}: {
  dish: Dish;
  initialVariant: DishVariant | null;
  mode: Mode | null;
  /** False with an eating-disorder signal: the versions without kcal or macros. */
  showNumbers: boolean;
  close: () => void;
}) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const today = useToday();
  const dayLabel = useDayLabel(today);
  const d = t.dishes;
  const [chosen, setChosen] = useState<DishVariant>(
    () =>
      dish.variants.find((v) => v.variant === initialVariant)?.variant ??
      dish.variants[0]?.variant ??
      'balanced',
  );
  /** "Planificar" opened alone asks for the day first. */
  const [planning, setPlanning] = useState(false);
  const current = dish.variants.find((v) => v.variant === chosen) ?? dish.variants[0];
  if (!current) return null;
  const food = current.food;

  /**
   * The add screen opens on one serving of the chosen version, for the log or the plan of `date`;
   * the food goes to the cache first, so it opens at once and offline.
   */
  const openAdd = (date: string | null) => {
    queryClient.setQueryData(foodKeys.food(food.id, locale), food);
    router.push({
      pathname: '/food/add',
      params: {
        foodId: food.id,
        portion: JSON.stringify(initialPortion(food, null)),
        via: 'dish',
        ...(date ? { plan: '1', date } : {}),
      },
    });
  };
  /** Opened from the add screen: it takes the version back in its own mode (the log or its day). */
  const choose = () => {
    if (announceDishChoice(food)) return close();
    // Nobody listens any more (the page reloaded): as if opened alone.
    if (mode === 'plan') return setPlanning(true);
    openAdd(null);
  };

  const names: Record<string, string> = t.food.product.allergenNames;
  const allergenList = formatList(allergenNames(dish.allergens, names), locale);
  const planDays = planTargetWeeks(today).flatMap((week) => week.days);

  return (
    <Screen
      testID="dish-screen"
      footer={
        <>
          {planning ? (
            <ChoiceGroup
              label={d.planDay}
              options={planDays.map((day) => ({ value: day, label: dayLabel(day) }))}
              value={null}
              onChange={openAdd}
              layout="scroll"
              testID="dish-plan-day"
            />
          ) : mode === 'view' ? null : mode ? (
            <Button
              label={mode === 'plan' ? t.plan.addToPlan : d.addToLog}
              onPress={choose}
              testID="dish-choose"
            />
          ) : (
            <>
              <Button label={d.addToLog} onPress={() => openAdd(null)} testID="dish-add" />
              <Button
                variant="secondary"
                label={d.plan}
                onPress={() => setPlanning(true)}
                testID="dish-plan"
              />
            </>
          )}
          {closeButtonOf(d.close, close)}
        </>
      }
    >
      <View style={styles.header}>
        <AppText variant="title" accessibilityRole="header" testID="dish-name">
          {dish.name}
        </AppText>
        <AppText tone="muted" testID="dish-meta">
          <AppText
            tone="muted"
            accessibilityLabel={format(d.timeLabel, { minutes: String(dish.prepMinutes) })}
          >
            {format(d.time, { minutes: String(dish.prepMinutes) })}
          </AppText>
          {' · '}
          {format(d.meals, {
            list: formatList(
              dish.mealTypes.map((meal) => t.food.meals[meal].toLowerCase()),
              locale,
            ),
          })}
        </AppText>
      </View>

      <DishSave dish={dish} />

      {dish.pregnancyAvoid ? (
        <Notice
          tone="warning"
          title={d.pregnancy}
          message={d.pregnancyText}
          testID="dish-pregnancy"
        />
      ) : null}

      <View style={styles.section} testID="dish-variants">
        <AppText variant="label" accessibilityRole="header">
          {d.variants}
        </AppText>
        {showNumbers ? (
          <AppText variant="caption" tone="muted">
            {d.perServing}
          </AppText>
        ) : null}
        <View role="radiogroup" aria-label={d.variants} style={styles.variants}>
          {dish.variants.map((info) => (
            <VariantCard
              key={info.variant}
              info={info}
              selected={info.variant === chosen}
              showNumbers={showNumbers}
              onPress={() => setChosen(info.variant)}
            />
          ))}
        </View>
      </View>

      <View style={styles.section} testID="dish-ingredients">
        <AppText variant="label" accessibilityRole="header">
          {d.ingredients}
        </AppText>
        {current.ingredients.map((ingredient) => (
          <View key={ingredient.id} style={styles.line}>
            <AppText style={styles.grow}>{ingredient.label}</AppText>
            <AppText tone="muted">
              {formatPortion({ ...ingredient, grams: ingredient.quantity }, locale)}
            </AppText>
          </View>
        ))}
      </View>

      <View style={styles.section} testID="dish-steps">
        <AppText variant="label" accessibilityRole="header">
          {d.steps}
        </AppText>
        {dish.steps.map((step, index) => (
          <View
            key={index}
            style={styles.step}
            accessibilityLabel={`${format(d.stepLabel, { number: String(index + 1) })}. ${step}`}
          >
            <AppText weight="bold">{`${formatNumber(index + 1, locale)}.`}</AppText>
            <AppText style={styles.grow}>{step}</AppText>
          </View>
        ))}
      </View>

      <Notice tone="info" testID="dish-allergens">
        <AppText variant="label" weight="regular">
          {dish.allergens.length > 0 ? format(d.allergens, { list: allergenList }) : d.noAllergens}
        </AppText>
        <AppText variant="label" weight="bold">
          {d.checkLabels}
        </AppText>
      </Notice>

      {dish.diets.length > 0 ? (
        <AppText tone="muted" testID="dish-diets">
          {format(d.diets, {
            list: formatList(
              dish.diets.map((diet) => d.dietNames[diet]),
              locale,
            ),
          })}
        </AppText>
      ) : null}

      <DishStars dishId={dish.id} />
    </Screen>
  );
}

/**
 * "Guardar" (spec 026 AC8, D8): the favourite of spec 005 on the dish's `balanced` version, queued
 * offline too, with the count of saves.
 */
function DishSave({ dish }: { dish: Dish }) {
  const { t, format, locale } = useI18n();
  const favourites = useFavouriteFoods(locale);
  const setFavourite = useSetFavouriteFood();
  const rating = useDishRating(dish.id, locale);
  const text = useCommunityText();
  const r = t.community.recipe;
  const food = (dish.variants.find((v) => v.variant === 'balanced') ?? dish.variants[0])?.food;
  if (!food) return null;
  const saved = favourites.data?.some((f) => f.id === food.id) ?? false;
  return (
    <View style={styles.section}>
      <View style={styles.saveRow}>
        <Button
          variant="secondary"
          label={saved ? `✓ ${r.saved}` : r.save}
          accessibilityLabel={format(saved ? r.unsaveLabel : r.saveLabel, { name: dish.name })}
          onPress={() => setFavourite.mutate({ food, favourite: !saved, locale })}
          testID="dish-save"
        />
        {rating.data ? (
          <AppText tone="muted" style={styles.grow} testID="dish-saves">
            {text.saves(rating.data.saveCount)}
          </AppText>
        ) : null}
      </View>
      <AppText variant="caption" tone="muted">
        {t.community.dishSaveHint}
      </AppText>
    </View>
  );
}

/** The dish's stars (spec 026 AC9); the dishes are the app's, never the user's own. */
function DishStars({ dishId }: { dishId: string }) {
  const { t, locale } = useI18n();
  const rating = useDishRating(dishId, locale);
  const rate = useRate();
  if (rating.data) {
    return (
      <StarRating
        rating={rating.data.rating}
        own={false}
        onRate={(stars) => rate.mutate({ target: { kind: 'dish', id: dishId }, stars })}
        pending={rate.isPending}
        error={rate.error}
        testID="dish-stars"
      />
    );
  }
  if (!rating.isError) return null;
  return (
    <View style={styles.section} testID="dish-stars-error">
      <AppText tone="muted">{t.community.stars.loadError}</AppText>
      <View style={styles.start}>
        <Button variant="ghost" label={t.common.retry} onPress={() => void rating.refetch()} />
      </View>
    </View>
  );
}

function closeButtonOf(label: string, close: () => void) {
  return <Button variant="ghost" label={label} onPress={close} testID="dish-close" />;
}

/** A version: its name and, with numbers shown, kcal and macros per serving; selection by ✓ and fill. */
function VariantCard({
  info,
  selected,
  showNumbers,
  onPress,
}: {
  info: DishVariantInfo;
  selected: boolean;
  showNumbers: boolean;
  onPress: () => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const d = t.dishes;
  const name = d.variantNames[info.variant];
  const nutrients = servingOf(info.food).preview?.nutrients ?? null;
  const n = (value: number) => formatNumber(Math.round(value), locale);
  const values =
    nutrients && showNumbers
      ? {
          kcal: n(nutrients.kcal),
          protein: n(nutrients.proteinG),
          carbs: n(nutrients.carbsG),
          fat: n(nutrients.fatG),
        }
      : null;
  return (
    <Pressable
      role="radio"
      aria-checked={selected}
      accessibilityLabel={values ? format(d.variantLabel, { variant: name, ...values }) : name}
      onPress={onPress}
      testID={`dish-variant-${info.variant}`}
      style={({ pressed }) => [
        styles.variant,
        {
          backgroundColor: selected ? colors.surfaceMuted : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <AppText weight="bold">{selected ? `✓ ${name}` : name}</AppText>
      {values ? (
        <>
          <AppText variant="subtitle">{format(d.variantKcal, { kcal: values.kcal })}</AppText>
          <AppText variant="caption" tone="muted">
            {format(d.variantMacros, values)}
          </AppText>
        </>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { gap: tokens.space.xs },
  section: { gap: tokens.space.sm },
  // Two versions a row at 360–430 px, side by side (AC3); more wrap.
  variants: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  variant: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: tokens.layout.minTouchTarget,
    borderWidth: 2,
    borderRadius: tokens.radius.md,
    padding: tokens.space.sm,
    gap: 2,
  },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: tokens.space.sm },
  step: { flexDirection: 'row', gap: tokens.space.sm },
  grow: { flex: 1 },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  start: { alignSelf: 'flex-start' },
});
