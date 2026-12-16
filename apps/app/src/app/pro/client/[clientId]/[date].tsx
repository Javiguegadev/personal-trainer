import type { ProClientDay, Units, Workout } from '@pt/contracts';
import { isApiError, isProAccessRefused } from '@pt/api-client';
import {
  dailyTotals,
  dayMeals,
  formatWeekdayDay,
  pendingPlannedWorkouts,
  sortPlannedSessions,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { MealSection } from '@/components/MealSection';
import { Notice } from '@/components/Notice';
import { NutritionSummaryCard } from '@/components/NutritionSummaryCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PlannedSessionRow } from '@/components/PlannedSessionRow';
import { Screen } from '@/components/Screen';
import { useCheckinText } from '@/hooks/useCheckinText';
import { useI18n } from '@/hooks/useI18n';
import { useSetFormat } from '@/hooks/useSetFormat';
import { useTheme } from '@/hooks/useTheme';
import { useWorkoutText } from '@/hooks/useWorkoutText';
import { useMe, useProClientDay, useProClients } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/**
 * A day of a client for their professional (spec 022 AC8): the meals with the planned items still to
 * log, the totals against the targets, the workouts with their sets, the sessions planned and not done,
 * and the check-in. Read only and within the scopes; the professional sees the numbers (D7).
 */
export default function ProClientDayScreen() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { clientId, date } = useLocalSearchParams<{ clientId: string; date: string }>();
  const day = useProClientDay(clientId, date);
  const link = useProClients().data?.clients.find((c) => c.clientId === clientId);
  const k = t.pro.client;
  const gone = isApiError(day.error) && day.error.status === 404;
  const label = link?.clientLabel ?? day.data?.client.clientLabel;

  return (
    <Screen testID="pro-client-day-screen">
      <BackLink fallback={{ pathname: '/pro/client/[clientId]', params: { clientId } }} />
      <AppText variant="title" accessibilityRole="header">
        {formatWeekdayDay(date, locale)}
      </AppText>
      {label ? <AppText tone="muted">{label}</AppText> : null}
      <OfflineBanner />
      {day.data ? (
        <DayDetail data={day.data} />
      ) : gone || isProAccessRefused(day.error) ? (
        <View style={styles.gap} testID="pro-client-gone">
          <Notice tone="info" message={gone ? k.gone : errorMessage(day.error, t)} />
          <Button
            variant="secondary"
            label={k.backToPanel}
            onPress={() => router.replace('/pro')}
          />
        </View>
      ) : day.isError ? (
        <View style={styles.gap} testID="pro-client-day-error">
          <Notice tone="danger" message={k.loadError} />
          <Button variant="secondary" label={t.common.retry} onPress={() => void day.refetch()} />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

function DayDetail({ data }: { data: ProClientDay }) {
  const { t } = useI18n();
  const checkinText = useCheckinText({ onThisDevice: false });
  const units: Units = useMe({ enabled: false }).data?.profile?.units ?? 'metric';
  const { client, date, nutrition, training } = data;
  const k = t.pro.client.day;
  const future = date > client.today;

  const items = (nutrition?.mealItems ?? []).filter((i) => i.localDate === date);
  const meals = nutrition ? dayMeals(items, date, [], nutrition.plannedMeals) : [];
  const workouts = (training?.workouts ?? [])
    .filter((w) => w.localDate === date)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const planned = training
    ? sortPlannedSessions(
        pendingPlannedWorkouts(
          training.plannedWorkouts.filter((p) => p.localDate === date),
          workouts,
        ),
      )
    : [];
  const checkin =
    (training?.checkins ?? nutrition?.checkins ?? []).find((c) => c.localDate === date) ?? null;
  const checkinLines = checkin ? checkinText.lines(checkin) : [];

  return (
    <>
      {client.numbersHidden ? (
        <Notice
          tone="warning"
          title={t.pro.client.numbersHidden}
          message={t.pro.client.numbersHiddenText}
          testID="pro-client-numbers-hidden"
        />
      ) : null}
      {nutrition ? (
        <>
          {future ? null : (
            <NutritionSummaryCard
              title={k.food}
              totals={dailyTotals(items)}
              targets={nutrition.targets}
              leftLabel={k.left}
              testID="pro-day-summary"
            />
          )}
          <View style={styles.gap} testID="pro-day-meals">
            {meals.length === 0 ? <AppText tone="muted">{k.noFood}</AppText> : null}
            {meals.map((meal) => (
              <MealSection
                key={meal.mealType}
                meal={meal.mealType}
                items={meal.items}
                showNumbers
                pendingIds={[]}
                repeatable={null}
                planned={meal.pending}
              />
            ))}
          </View>
        </>
      ) : null}
      {training ? (
        <>
          <View style={styles.gap} testID="pro-day-workouts">
            <AppText variant="subtitle" weight="bold" accessibilityRole="header">
              {k.workouts}
            </AppText>
            {workouts.length === 0 ? <AppText tone="muted">{k.noWorkouts}</AppText> : null}
            {workouts.map((workout) => (
              <WorkoutDetail key={workout.id} workout={workout} units={units} />
            ))}
          </View>
          {planned.length > 0 ? (
            <Card title={k.planned} testID="pro-day-planned">
              {planned.map((p) => (
                <PlannedSessionRow key={p.id} planned={p} action={null} />
              ))}
            </Card>
          ) : null}
        </>
      ) : null}
      {future ? null : (
        <Card title={k.checkin} testID="pro-day-checkin">
          {checkinLines.length === 0 ? (
            <AppText tone="muted">{k.noCheckin}</AppText>
          ) : (
            checkinLines.map((line) => <AppText key={line}>{line}</AppText>)
          )}
        </Card>
      )}
    </>
  );
}

/** A workout with each exercise's sets, as the client's workout screen lists them. */
function WorkoutDetail({ workout, units }: { workout: Workout; units: Units }) {
  const { colors } = useTheme();
  const text = useWorkoutText();
  const fmt = useSetFormat(units);
  const detail = text.detail(workout);
  return (
    <View
      style={[styles.workout, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`pro-day-workout-${workout.id}`}
    >
      <AppText weight="bold">{text.label(workout)}</AppText>
      <AppText variant="caption" tone="muted">
        {[text.minutes(workout.minutes), detail].filter(Boolean).join(' · ')}
      </AppText>
      {workout.exercises.map((exercise, index) => (
        <View key={`${workout.id}-${index}`} style={styles.exercise}>
          <AppText weight="semibold">{exercise.label}</AppText>
          <AppText variant="caption" tone="muted">
            {fmt.sets(exercise.sets, exercise.tracking)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  workout: {
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    padding: tokens.space.md,
    gap: tokens.space.xs,
  },
  exercise: { gap: 2 },
});
