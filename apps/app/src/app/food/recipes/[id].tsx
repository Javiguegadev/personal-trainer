import { foodKeys, isCommunityRecipeGone } from '@pt/api-client';
import type { CommunityRecipe, Nutrients, Profile, QuantityUnit } from '@pt/contracts';
import {
  allergenNames,
  formatList,
  formatNumber,
  formatPortion,
  initialPortion,
  planTargetWeeks,
  showsFoodNumbers,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BenefitChips } from '@/components/BenefitChips';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { ChoiceGroup } from '@/components/ChoiceGroup';
import { useDayLabel } from '@/components/DaySelector';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ReportRecipeSheet } from '@/components/ReportRecipeSheet';
import { Screen } from '@/components/Screen';
import { StarRating } from '@/components/StarRating';
import { useCommunityText } from '@/hooks/useCommunityText';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  useCommunityRecipe,
  useCopyRecipe,
  useFavouriteFoods,
  useMe,
  useRate,
  useSetFavouriteFood,
} from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { newId } from '@/lib/id';
import { queryClient } from '@/lib/query';

const FALLBACK = '/food/recipes';

/**
 * A community recipe (spec 026 AC8, AC9, AC11): its author's alias, the ingredients with quantities, the
 * steps, the values per serving and per 100 g, the benefits, the allergens, the stars, "Guardar" (the
 * favourite of spec 005, offline too), "Añadir al registro", "Planificar", "Hacer una copia" and
 * "Denunciar". A recipe withdrawn, in review or removed is "No disponible"; one the user reported is
 * hidden for them.
 */
export default function CommunityRecipeRoute() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const me = useMe();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useCommunityRecipe(id ?? null, locale);
  const r = t.community.recipe;

  if (!me.data?.profile) return <BlockingState />;
  if (recipe.isError && isCommunityRecipeGone(recipe.error)) {
    return <Unavailable foodId={id ?? ''} title={t.community.card.unavailable} />;
  }
  if (recipe.isError) {
    return (
      <Screen testID="community-recipe-error">
        <BackLink fallback={FALLBACK} />
        <Notice tone="danger" message={r.loadError} />
        <Button
          label={t.common.retry}
          onPress={() => void recipe.refetch()}
          testID="community-recipe-retry"
        />
      </Screen>
    );
  }
  if (!recipe.data) {
    return (
      <Screen testID="community-recipe-loading">
        <BackLink fallback={FALLBACK} />
        {recipe.fetchStatus === 'paused' ? (
          <Notice tone="info" message={r.offline} testID="community-recipe-offline" />
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
        )}
      </Screen>
    );
  }
  return <RecipeView recipe={recipe.data} profile={me.data.profile} />;
}

/**
 * No longer in the community for the user (AC3, AC11, AC12): withdrawn, in review, removed, or reported
 * by them. A saved one can be removed from "Guardadas" here (D16).
 */
function Unavailable({
  foodId,
  title,
  message,
}: {
  foodId: string;
  title: string;
  message?: string;
}) {
  const { t, locale } = useI18n();
  const favourites = useFavouriteFoods(locale);
  const setFavourite = useSetFavouriteFood();
  const k = t.community.card;
  const saved = favourites.data?.some((food) => food.id === foodId) ?? false;
  return (
    <Screen testID="community-recipe-unavailable">
      <BackLink fallback={FALLBACK} />
      <Notice
        tone="info"
        title={title}
        message={message ?? (saved ? k.unavailableText : t.community.recipe.notFound)}
        testID="community-recipe-gone"
      >
        {saved ? (
          <Button
            variant="secondary"
            label={k.unsave}
            onPress={() => setFavourite.mutate({ food: { id: foodId }, favourite: false, locale })}
            testID="community-recipe-unsave"
          />
        ) : null}
      </Notice>
    </Screen>
  );
}

function RecipeView({ recipe, profile }: { recipe: CommunityRecipe; profile: Profile }) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const online = useOnline();
  const today = useToday();
  const dayLabel = useDayLabel(today);
  const text = useCommunityText();
  const setFavourite = useSetFavouriteFood();
  const rate = useRate();
  const copy = useCopyRecipe();
  // The same id again answers the same copy: a second tap never makes two.
  const [copyId] = useState(() => newId());
  const [reporting, setReporting] = useState(false);
  /** "Planificar" asks for the day first. */
  const [planning, setPlanning] = useState(false);
  const c = t.community;
  const r = c.recipe;
  const food = recipe.food;
  const flags = profile.safetyFlags;
  const showNumbers = showsFoodNumbers(flags);

  if (reporting) {
    return (
      <ReportRecipeSheet
        recipeId={recipe.id}
        recipeName={food.name}
        onDone={() => setReporting(false)}
        onCancel={() => setReporting(false)}
      />
    );
  }
  if (recipe.reported) {
    return <Unavailable foodId={food.id} title={r.reportedTitle} message={r.reportedText} />;
  }

  /** The add screen opens on one serving, for the log or the plan of `date`; offline too. */
  const openAdd = (date: string | null) => {
    queryClient.setQueryData(foodKeys.food(food.id, locale), food);
    router.push({
      pathname: '/food/add',
      params: {
        foodId: food.id,
        portion: JSON.stringify(initialPortion(food, null)),
        via: 'community',
        ...(date ? { plan: '1', date } : {}),
      },
    });
  };
  const openCopy = () => router.push({ pathname: '/food/recipe', params: { id: copyId } });
  const runCopy = () =>
    copy.mutate({ id: recipe.id, newId: copyId, locale }, { onSuccess: openCopy });

  const names: Record<string, string> = t.food.product.allergenNames;
  const byline = [
    format(c.card.alias, { alias: recipe.alias }),
    recipe.own ? c.card.own : null,
    recipe.prepMinutes !== null
      ? format(t.dishes.time, { minutes: formatNumber(recipe.prepMinutes, locale) })
      : null,
    recipe.mealTypes.length > 0
      ? format(t.dishes.meals, {
          list: formatList(
            recipe.mealTypes.map((meal) => t.food.meals[meal].toLowerCase()),
            locale,
          ),
        })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const servings =
    recipe.servings === 1
      ? r.servingsOne
      : format(r.servingsOther, { count: formatNumber(recipe.servings, locale) });
  const planDays = planTargetWeeks(today).flatMap((week) => week.days);
  const diets = formatList(
    recipe.diets.map((diet) => t.dishes.dietNames[diet]),
    locale,
  );

  return (
    <Screen
      testID="community-recipe-screen"
      footer={
        planning ? (
          <>
            <ChoiceGroup
              label={t.dishes.planDay}
              options={planDays.map((day) => ({ value: day, label: dayLabel(day) }))}
              value={null}
              onChange={openAdd}
              layout="scroll"
              testID="community-recipe-plan-day"
            />
            <Button
              variant="ghost"
              label={r.planCancel}
              onPress={() => setPlanning(false)}
              testID="community-recipe-plan-cancel"
            />
          </>
        ) : (
          <>
            <Button
              label={t.dishes.addToLog}
              onPress={() => openAdd(null)}
              testID="community-recipe-add"
            />
            <Button
              variant="secondary"
              label={t.dishes.plan}
              onPress={() => setPlanning(true)}
              testID="community-recipe-plan"
            />
          </>
        )
      }
    >
      <BackLink fallback={FALLBACK} />
      <View style={styles.header}>
        <AppText variant="title" accessibilityRole="header" testID="community-recipe-name">
          {food.name}
        </AppText>
        <AppText tone="muted" testID="community-recipe-byline">
          {byline}
        </AppText>
      </View>
      <OfflineBanner />

      <View style={styles.saveRow}>
        <Button
          variant="secondary"
          label={recipe.saved ? `✓ ${r.saved}` : r.save}
          accessibilityLabel={format(recipe.saved ? r.unsaveLabel : r.saveLabel, {
            name: food.name,
          })}
          onPress={() => setFavourite.mutate({ food, favourite: !recipe.saved, locale })}
          testID="community-recipe-save"
        />
        <AppText tone="muted" style={styles.grow} testID="community-recipe-saves">
          {text.saves(recipe.saveCount)}
        </AppText>
      </View>

      {recipe.description ? (
        <AppText testID="community-recipe-description">{recipe.description}</AppText>
      ) : null}
      <BenefitChips
        benefits={recipe.benefits}
        safetyFlags={flags}
        testID="community-recipe-benefits"
      />

      <Allergens recipe={recipe} names={names} />

      <StarRating
        rating={recipe.rating}
        own={recipe.own}
        onRate={(stars) => rate.mutate({ target: { kind: 'recipe', id: recipe.id }, stars })}
        pending={rate.isPending}
        error={rate.error}
        testID="community-recipe-stars"
      />

      {showNumbers ? (
        <Values
          perServing={recipe.perServing}
          per100={food.per100g}
          unit={food.unit}
          raw={food.recipe?.totalQuantity === null}
        />
      ) : null}

      <View style={styles.section} testID="community-recipe-ingredients">
        <AppText variant="label" accessibilityRole="header">
          {format(r.ingredients, { servings })}
        </AppText>
        {recipe.ingredients.map((ingredient) => (
          <View key={ingredient.id} style={styles.line}>
            <AppText style={styles.grow}>{ingredient.label}</AppText>
            <AppText tone="muted">
              {formatPortion({ ...ingredient, grams: ingredient.quantity }, locale)}
            </AppText>
          </View>
        ))}
      </View>

      <View style={styles.section} testID="community-recipe-steps">
        <AppText variant="label" accessibilityRole="header">
          {t.dishes.steps}
        </AppText>
        {recipe.steps.length === 0 ? <AppText tone="muted">{r.noSteps}</AppText> : null}
        {recipe.steps.map((step, index) => (
          <View
            key={index}
            style={styles.step}
            accessibilityLabel={`${format(t.dishes.stepLabel, { number: String(index + 1) })}. ${step}`}
          >
            <AppText weight="bold">{`${formatNumber(index + 1, locale)}.`}</AppText>
            <AppText style={styles.grow}>{step}</AppText>
          </View>
        ))}
      </View>

      {recipe.diets.length > 0 ? (
        <AppText tone="muted" testID="community-recipe-diets">
          {format(recipe.dietByAuthor ? r.dietsByAuthor : t.dishes.diets, { list: diets })}
        </AppText>
      ) : null}

      {recipe.own ? (
        <View style={styles.section} testID="community-recipe-own">
          <AppText tone="muted">{r.ownText}</AppText>
          <Button
            variant="secondary"
            label={r.edit}
            onPress={() => router.push({ pathname: '/food/recipe', params: { id: recipe.id } })}
            testID="community-recipe-edit"
          />
        </View>
      ) : (
        <View style={styles.section} testID="community-recipe-copy-section">
          {copy.isSuccess ? (
            <>
              <AppText tone="muted" testID="community-recipe-copied">
                {r.copied}
              </AppText>
              <Button
                variant="secondary"
                label={r.openCopy}
                onPress={openCopy}
                testID="community-recipe-open-copy"
              />
            </>
          ) : (
            <>
              <AppText tone="muted">{online ? r.copyText : r.copyOffline}</AppText>
              <Button
                variant="secondary"
                label={r.copy}
                onPress={runCopy}
                loading={copy.isPending}
                disabled={!online || copy.isPending}
                testID="community-recipe-copy"
              />
              {copy.error ? (
                <AppText tone="danger" role="alert" testID="community-recipe-copy-error">
                  {errorMessage(copy.error, t)}
                </AppText>
              ) : null}
            </>
          )}
          <View style={styles.report}>
            <Button
              variant="ghost"
              label={r.report}
              accessibilityLabel={format(r.reportLabel, { name: food.name })}
              onPress={() => setReporting(true)}
              testID="community-recipe-report"
            />
          </View>
        </View>
      )}
    </Screen>
  );
}

/**
 * The allergens (AC7): the user's own ("Contiene: …"), unchecked ones, and the known list with the
 * advice to read the labels.
 */
function Allergens({ recipe, names }: { recipe: CommunityRecipe; names: Record<string, string> }) {
  const { t, format, locale } = useI18n();
  const r = t.community.recipe;
  const known = formatList(allergenNames(recipe.allergens, names), locale);
  return (
    <>
      {recipe.userAllergens.length > 0 ? (
        <Notice
          tone="warning"
          message={format(t.community.card.contains, {
            list: formatList(allergenNames(recipe.userAllergens, names), locale),
          })}
          testID="community-recipe-contains"
        />
      ) : null}
      {recipe.allergensUnchecked ? (
        <Notice
          tone="warning"
          title={r.unchecked}
          message={r.uncheckedText}
          testID="community-recipe-unchecked"
        />
      ) : null}
      <Notice tone="info" testID="community-recipe-allergens">
        {recipe.allergens.length > 0 || !recipe.allergensUnchecked ? (
          <AppText variant="label" weight="regular">
            {recipe.allergens.length > 0
              ? format(t.dishes.allergens, { list: known })
              : t.dishes.noAllergens}
          </AppText>
        ) : null}
        <AppText variant="label" weight="bold">
          {t.dishes.checkLabels}
        </AppText>
      </Notice>
    </>
  );
}

/** Values per serving and per 100 g or ml (AC8), hidden with an eating-disorder signal (AC14). */
function Values({
  perServing,
  per100,
  unit,
  raw,
}: {
  perServing: Nutrients;
  per100: Nutrients;
  unit: QuantityUnit;
  /** Without a final weight, the values per 100 are of the raw ingredients (spec 020 AC15). */
  raw: boolean;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const r = t.community.recipe;
  const kcal = (value: number) =>
    format(t.food.kcal, { value: formatNumber(Math.round(value), locale) });
  const grams = (value: number) =>
    format(t.targets.gramsValue, { value: formatNumber(value, locale, 1) });
  const rows = [
    {
      key: 'kcal',
      label: t.targets.kcal,
      serving: kcal(perServing.kcal),
      hundred: kcal(per100.kcal),
    },
    {
      key: 'protein',
      label: t.targets.protein,
      serving: grams(perServing.proteinG),
      hundred: grams(per100.proteinG),
    },
    {
      key: 'carbs',
      label: t.targets.carbs,
      serving: grams(perServing.carbsG),
      hundred: grams(per100.carbsG),
    },
    {
      key: 'fat',
      label: t.targets.fat,
      serving: grams(perServing.fatG),
      hundred: grams(per100.fatG),
    },
    ...(perServing.fiberG !== null && per100.fiberG !== null
      ? [
          {
            key: 'fiber',
            label: t.targets.fiber,
            serving: grams(perServing.fiberG),
            hundred: grams(per100.fiberG),
          },
        ]
      : []),
  ];
  const per100Label = format(r.per100, { unit });
  return (
    <View style={styles.section} testID="community-recipe-values">
      <AppText variant="label" accessibilityRole="header">
        {r.values}
      </AppText>
      <View style={[styles.table, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View
          style={styles.row}
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <AppText style={styles.cellName} />
          <AppText variant="caption" weight="bold" tone="muted" style={styles.cell}>
            {r.perServing}
          </AppText>
          <AppText variant="caption" weight="bold" tone="muted" style={styles.cell}>
            {per100Label}
          </AppText>
        </View>
        {rows.map((row) => (
          <View
            key={row.key}
            accessible
            accessibilityLabel={format(r.valueRow, {
              nutrient: row.label,
              serving: row.serving,
              hundred: row.hundred,
              unit,
            })}
            style={[styles.row, { borderTopColor: colors.border }, styles.rowLine]}
            testID={`community-recipe-value-${row.key}`}
          >
            <AppText style={styles.cellName}>{row.label}</AppText>
            <AppText weight="bold" style={styles.cell}>
              {row.serving}
            </AppText>
            <AppText style={styles.cell}>{row.hundred}</AppText>
          </View>
        ))}
      </View>
      {raw ? (
        <AppText variant="caption" tone="muted">
          {format(r.rawNote, { unit })}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: tokens.space.xs },
  section: { gap: tokens.space.sm },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: tokens.space.sm },
  step: { flexDirection: 'row', gap: tokens.space.sm },
  grow: { flex: 1 },
  report: { alignSelf: 'flex-start' },
  table: { borderWidth: 1, borderRadius: tokens.radius.lg, paddingHorizontal: tokens.space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm, paddingVertical: 6 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth },
  cellName: { flex: 1.2 },
  cell: { flex: 1, textAlign: 'right' },
});
