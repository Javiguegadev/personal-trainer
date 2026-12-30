import { FOOD_LOG_DAYS } from '@pt/api-client';
import {
  MEAL_TYPES,
  type MealItem,
  type MealType,
  type Profile,
  type TargetOverride,
  type Targets,
} from '@pt/contracts';
import {
  dailyTotals,
  lastDays,
  mealPlanAvailability,
  pendingPlannedItems,
  repeatableMeal,
  showsFoodNumbers,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { DaySelector } from '@/components/DaySelector';
import { FeedbackCard } from '@/components/FeedbackCard';
import { FoodWeekChart } from '@/components/FoodWeekChart';
import { FoodRejectedNotice } from '@/components/FoodRejectedNotice';
import { MealPhotos } from '@/components/MealPhotos';
import { MealSection } from '@/components/MealSection';
import { Notice } from '@/components/Notice';
import { NutritionSummaryCard } from '@/components/NutritionSummaryCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PlanRejectedNotice } from '@/components/PlanRejectedNotice';
import { Screen } from '@/components/Screen';
import { TabHeader } from '@/components/TabHeader';
import { TargetOverrideNotice } from '@/components/TargetOverrideNotice';
import { UndoToast } from '@/components/UndoToast';
import { useTabToasts } from '@/components/VoiceUndoToast';
import { useFoodLogActions } from '@/hooks/useFoodLogActions';
import { useI18n } from '@/hooks/useI18n';
import { useMealPhotosAllowed } from '@/hooks/useMealPhotosAllowed';
import { usePlanActions } from '@/hooks/usePlanActions';
import { usePlannedOrigin } from '@/hooks/usePlannedOrigin';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useFoodLog, useMe, usePendingMealItemIds, usePendingPlanIds, usePlan } from '@/lib/api';
import { useFoodUndo } from '@/lib/foodUndo';
import { usePlanUndo } from '@/lib/planUndo';

/**
 * The Food tab (spec 005 AC15, AC16): a day, its summary and its six meals. The pending planned items
 * of each meal follow its logged ones, with "Registrar lo planificado" (spec 013 AC8); they never count
 * in the summary (AC7).
 */
export default function FoodScreen() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return (
    <FoodLog
      profile={me.data.profile}
      targets={me.data.targets}
      override={me.data.targetOverride}
    />
  );
}

function FoodLog({
  profile,
  targets,
  override,
}: {
  profile: Profile;
  targets: Targets | null;
  override: TargetOverride | null;
}) {
  const { t, format } = useI18n();
  const plannedOrigin = usePlannedOrigin();
  const { colors } = useTheme();
  const router = useRouter();
  const today = useToday();
  const log = useFoodLog(today);
  const plan = usePlan(today);
  const pendingIds = [...usePendingMealItemIds(), ...usePendingPlanIds()];
  const actions = useFoodLogActions();
  const planActions = usePlanActions();
  const undo = useFoodUndo();
  const planUndo = usePlanUndo();
  const [day, setDay] = useState(today);
  const f = t.food;
  const toasts = useTabToasts(
    undo ? (
      <UndoToast
        message={
          undo.kind === 'deleted'
            ? format(f.item.deleted, { food: undo.item.label })
            : format(undo.kind === 'added' ? f.item.added : f.item.repeated, {
                count:
                  undo.items.length === 1
                    ? f.foodsOne
                    : format(f.foodsOther, { count: String(undo.items.length) }),
              })
        }
        onUndo={() => actions.undo(undo)}
      />
    ) : planUndo ? (
      <UndoToast message={planUndo.message} onUndo={() => planActions.undo(planUndo)} />
    ) : null,
  );

  const photosAllowed = useMealPhotosAllowed();
  const days = lastDays(today, FOOD_LOG_DAYS - 1);
  const photoRange = { from: days.at(-1) ?? today, to: today };

  const showNumbers = showsFoodNumbers(profile.safetyFlags);
  const items = log.data ?? [];
  const dayItems = items.filter((item) => item.localDate === day);
  const itemsOf = (meal: MealType) => dayItems.filter((item) => item.mealType === meal);
  const dayPlan = (plan.data?.mealItems ?? []).filter((p) => p.localDate === day);
  const plannedOf = (meal: MealType) =>
    pendingPlannedItems(
      dayPlan.filter((p) => p.mealType === meal),
      dayItems,
    );

  const add = (meal: MealType) =>
    router.push({ pathname: '/food/add', params: { date: day, meal } });
  const open = (item: MealItem) =>
    router.push({ pathname: '/food/item/[id]', params: { id: item.id } });

  let body;
  if (log.isPending) {
    body = (
      <ActivityIndicator
        color={colors.primary}
        accessibilityLabel={t.common.loading}
        style={styles.loading}
      />
    );
  } else if (log.isError && !log.data) {
    body = (
      <View style={styles.gap}>
        <Notice tone="danger" message={f.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void log.refetch()} />
      </View>
    );
  } else {
    body = (
      <>
        {showNumbers ? (
          <NutritionSummaryCard
            title={f.summary.title}
            totals={dailyTotals(dayItems)}
            targets={targets}
          >
            {targets ? (
              <View style={styles.links}>
                <Button
                  variant="ghost"
                  label={t.today.howCalculated}
                  onPress={() => router.push('/settings/profile')}
                  testID="how-calculated-link"
                />
                {/* Spec 015 AC1: opens the assistant with this question first; nothing is sent. */}
                <Button
                  variant="ghost"
                  label={t.assistant.entry.targets}
                  onPress={() => router.push({ pathname: '/ask', params: { topic: 'targets' } })}
                  testID="ask-targets-link"
                />
              </View>
            ) : null}
          </NutritionSummaryCard>
        ) : null}
        <TargetOverrideNotice override={override} compact />
        {showNumbers ? (
          <FoodWeekChart
            items={items}
            dates={[...days].reverse()}
            today={today}
            selected={day}
            onSelect={setDay}
            targetKcal={targets?.kcal ?? null}
          />
        ) : null}
        <FeedbackCard
          key={day}
          localDate={day}
          today={today}
          items={dayItems}
          safetyFlags={profile.safetyFlags}
          hasTargets={targets !== null}
        />
        {items.length === 0 ? (
          <AppText tone="muted" testID="food-first-hint">
            {f.firstHint}
          </AppText>
        ) : null}
        {MEAL_TYPES.map((meal) => (
          <MealSection
            key={meal}
            meal={meal}
            items={itemsOf(meal)}
            showNumbers={showNumbers}
            pendingIds={pendingIds}
            // "Repetir lo de ayer" is not offered for a meal that has a plan that day (spec 013 AC8).
            repeatable={repeatableMeal(items, meal, day, dayPlan)}
            onAdd={() => add(meal)}
            onRepeat={() => actions.repeatYesterday(items, meal, day)}
            onOpenItem={open}
            planned={plannedOf(meal)}
            originLine={plannedOrigin}
            photos={
              photosAllowed ? (
                <MealPhotos key={day} range={photoRange} localDate={day} mealType={meal} canAdd />
              ) : null
            }
            onLogPlanned={() => planActions.logPlanned(plannedOf(meal))}
            onOpenPlanned={(item) =>
              router.push({ pathname: '/plan/item/[id]', params: { id: item.id } })
            }
          />
        ))}
        {/* The planner says why there are no menus with a safety flag (spec 025 AC14, AC15). */}
        {mealPlanAvailability(profile.safetyFlags, targets !== null) === 'ok' ? (
          <Button
            variant="secondary"
            label={t.mealPlan.open}
            accessibilityLabel={t.mealPlan.openLabel}
            onPress={() => router.push('/plan/menu')}
            testID="food-meal-plan"
          />
        ) : null}
      </>
    );
  }

  return (
    <Screen testID="food-screen" tab footer={toasts}>
      <TabHeader title={f.title}>
        {/* Community recipes, the app's dishes and the saved ones (spec 026 AC5). */}
        <Button
          variant="secondary"
          label={t.community.browse.open}
          accessibilityLabel={t.community.browse.openLabel}
          onPress={() => router.push('/food/recipes')}
          testID="food-recipes"
        />
      </TabHeader>
      <OfflineBanner />
      <FoodRejectedNotice />
      <PlanRejectedNotice />
      <DaySelector
        label={f.day}
        // Today and the 6 days before; the cached log holds one more day for "repeat yesterday".
        days={days}
        today={today}
        value={day}
        onChange={setDay}
        layout="scroll"
        testID="food-day"
      />
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { marginVertical: tokens.space.xl },
  gap: { gap: tokens.space.sm },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: tokens.space.xs },
});
