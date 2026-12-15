import {
  COMMUNITY_LIMITS,
  CommunitySortSchema,
  MEAL_TYPES,
  RECIPE_BENEFITS,
  type CommunitySort,
  type DishDiet,
  type MealType,
  type RecipeBenefit,
  type SafetyFlag,
} from '@pt/contracts';
import { formatNumber, visibleBenefits } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { ChoiceGroup } from './ChoiceGroup';
import { Screen } from './Screen';
import { ToggleChips } from './ToggleChips';

/** What the sheet sets of a list's filters (AC6). */
export interface CommunityFilterChoice {
  benefits: readonly RecipeBenefit[];
  minStars: number | undefined;
  mealType: MealType | undefined;
  diet: DishDiet | undefined;
  sort: CommunitySort;
}

/** "Otros" is where the log puts what has no meal: no recipe is made for it. */
const MEALS = MEAL_TYPES.filter((meal) => meal !== 'other');
/** Every recipe fits an omnivore: the filter offers the diets that leave some out. */
const DIETS: readonly DishDiet[] = ['pescatarian', 'vegetarian', 'vegan'];
const ANY = 'any';

interface CommunityFilterSheetProps {
  choice: CommunityFilterChoice;
  onChange: (change: Partial<CommunityFilterChoice>) => void;
  onReset: () => void;
  onClose: () => void;
  safetyFlags: readonly SafetyFlag[];
  /** The profile's diet, the filter's first value; undefined for an omnivore or "otra". */
  profileDiet: DishDiet | undefined;
  /** "12 recetas" for the filters as they are now; null while the first count loads. */
  countText: string | null;
  updating: boolean;
  filterCount: number;
}

/**
 * The filters of "Recetas" (spec 026 AC6, AC14): the benefits (all must hold; no "Hasta 400 kcal por
 * ración" under `ed_soft_stop` or for the users whose targets never go down), the minimum stars, the
 * meal, the diet (the profile's first) and the order. Each change applies at once and the count follows
 * it; "Ver los resultados" goes back to the list.
 */
export function CommunityFilterSheet({
  choice,
  onChange,
  onReset,
  onClose,
  safetyFlags,
  profileDiet,
  countText,
  updating,
  filterCount,
}: CommunityFilterSheetProps) {
  const { t, format, locale } = useI18n();
  const s = t.community.filtersSheet;
  const dietNames = t.onboarding.form.dietOptions;

  const toggleBenefit = (benefit: RecipeBenefit) =>
    onChange({
      benefits: choice.benefits.includes(benefit)
        ? choice.benefits.filter((b) => b !== benefit)
        : [...choice.benefits, benefit],
    });

  return (
    <Screen
      testID="community-filters"
      footer={
        <>
          <AppText weight="bold" accessibilityLiveRegion="polite" testID="community-filters-count">
            {countText === null ? t.common.loading : updating ? `${countText} · …` : countText}
          </AppText>
          <Button label={s.show} onPress={onClose} testID="community-filters-show" />
          {filterCount > 0 ? (
            <Button
              variant="ghost"
              label={s.reset}
              onPress={onReset}
              testID="community-filters-reset"
            />
          ) : null}
        </>
      }
    >
      <AppText variant="title">{s.title}</AppText>

      <View style={styles.group}>
        <ToggleChips
          label={s.benefits}
          options={visibleBenefits(RECIPE_BENEFITS, safetyFlags).map((value) => ({
            value,
            label: t.community.benefits[value],
          }))}
          selected={choice.benefits}
          onToggle={toggleBenefit}
          testID="community-filter-benefits"
        />
        <AppText variant="caption" tone="muted">
          {s.benefitsHint}
        </AppText>
      </View>

      <ChoiceGroup
        label={s.stars}
        hint={s.starsHint}
        options={[
          { value: ANY, label: s.any },
          ...COMMUNITY_LIMITS.minStarsOptions.map((stars) => ({
            value: String(stars),
            label: format(s.starsOption, { stars: formatNumber(stars, locale, 1) }),
          })),
        ]}
        value={choice.minStars === undefined ? ANY : String(choice.minStars)}
        onChange={(value) => onChange({ minStars: value === ANY ? undefined : Number(value) })}
        testID="community-filter-stars"
      />

      <ChoiceGroup<MealType | typeof ANY>
        label={s.meal}
        options={[
          { value: ANY, label: s.any },
          ...MEALS.map((meal) => ({ value: meal, label: t.food.meals[meal] })),
        ]}
        value={choice.mealType ?? ANY}
        onChange={(value) => onChange({ mealType: value === ANY ? undefined : value })}
        testID="community-filter-meal"
      />

      <ChoiceGroup<DishDiet | typeof ANY>
        label={s.diet}
        hint={profileDiet ? s.dietHint : undefined}
        options={[
          { value: ANY, label: s.any },
          ...DIETS.map((diet) => ({
            value: diet,
            label:
              diet === profileDiet
                ? format(s.dietYours, { diet: dietNames[diet] })
                : dietNames[diet],
          })),
        ]}
        value={choice.diet ?? ANY}
        onChange={(value) => onChange({ diet: value === ANY ? undefined : value })}
        testID="community-filter-diet"
      />

      <ChoiceGroup
        label={s.sort}
        layout="list"
        options={CommunitySortSchema.options.map((sort) => ({
          value: sort,
          label: s.sorts[sort],
          description: sort === 'top_rated' ? s.topRatedHint : undefined,
        }))}
        value={choice.sort}
        onChange={(sort) => onChange({ sort })}
        testID="community-filter-sort"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.xs },
});
