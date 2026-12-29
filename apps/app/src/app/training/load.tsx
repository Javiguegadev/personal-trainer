import type { Profile } from '@pt/contracts';
import {
  daysBetween,
  formatNumber,
  LOAD_RULES,
  workoutRecordCount,
  workoutsWithoutEffort,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useDayLabel } from '@/components/DaySelector';
import { EffortQuestion } from '@/components/EffortQuestion';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { TrainingRejectedNotice } from '@/components/TrainingRejectedNotice';
import { WorkoutRow } from '@/components/WorkoutRow';
import { useEffortAnswer } from '@/hooks/useEffortAnswer';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useExerciseLookups } from '@/hooks/useTraining';
import { useTrainingLoad } from '@/hooks/useTrainingLoad';
import { useWorkoutText } from '@/hooks/useWorkoutText';
import { useMe, usePendingTrainingIds } from '@/lib/api';

/** "Carga de entreno" (spec 039 AC16, AC17): the figures, the workouts behind them and how it is computed. */
export default function LoadRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <LoadScreen profile={me.data.profile} />;
}

function LoadScreen({ profile }: { profile: Profile }) {
  const { t, format, locale } = useI18n();
  const { colors, scheme } = useTheme();
  const text = useWorkoutText();
  const { query, load, view, today } = useTrainingLoad(profile);
  const { statsList } = useExerciseLookups();
  const pendingIds = usePendingTrainingIds();
  const dayLabel = useDayLabel(today);
  const effort = useEffortAnswer();
  const l = t.load;

  let body;
  if (view === 'hidden') {
    body = (
      <AppText tone="muted" testID="load-unavailable">
        {l.unavailable}
      </AppText>
    );
  } else if (!load) {
    body = query.isError ? (
      <View style={styles.gap}>
        <Notice tone="danger" message={t.training.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void query.refetch()} />
      </View>
    ) : (
      <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
    );
  } else {
    const full = view === 'full';
    const workouts = query.data ?? [];
    const recent = workouts.filter((w) => {
      const age = daysBetween(w.localDate, today);
      return age >= 0 && age < LOAD_RULES.days;
    });
    const missing = full ? workoutsWithoutEffort(workouts, today) : [];
    const byEffort = full && load.basis === 'effort';
    const value = (n: number) => (byEffort ? formatNumber(n, locale) : text.minutes(n));
    const amount = (day: (typeof load.days)[number]) => (byEffort ? day.value : day.minutes);
    const top = Math.max(1, ...load.days.map(amount));
    body = (
      <>
        <Card title={l.figures.title} testID="load-figures">
          {full ? (
            <View style={styles.tight}>
              <AppText variant="figure" weight="bold" testID="load-detail-state">
                {load.state ? l.states[load.state] : l.noUsual}
              </AppText>
              {byEffort ? (
                <AppText testID="load-week">
                  {format(l.figures.week, { value: value(load.week) })}
                </AppText>
              ) : null}
              {load.usual === null ? null : (
                <AppText testID="load-usual">
                  {format(l.figures.usual, { value: value(load.usual) })}
                </AppText>
              )}
            </View>
          ) : null}
          <AppText testID="load-time">
            {format(l.figures.time, { value: text.minutes(load.weekMinutes) })}
          </AppText>
          <View style={styles.gap}>
            {load.days.map((day) => {
              const shown = day.minutes > 0 ? value(amount(day)) : l.figures.rest;
              return (
                <View
                  key={day.date}
                  accessible
                  accessibilityLabel={format(l.figures.value, {
                    day: dayLabel(day.date),
                    value: shown,
                  })}
                  style={styles.tight}
                >
                  <View style={styles.line}>
                    <AppText variant="label">{dayLabel(day.date)}</AppText>
                    <AppText variant="label" weight="regular" tone="muted">
                      {shown}
                    </AppText>
                  </View>
                  <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
                    <View
                      style={[
                        styles.bar,
                        {
                          backgroundColor: tokens.area[scheme].training,
                          width: `${(100 * amount(day)) / top}%`,
                        },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
        {missing.length > 0 ? (
          <Card title={l.missing} testID="load-missing">
            {missing.map((workout) => (
              <EffortQuestion
                key={workout.id}
                workout={workout}
                today={today}
                onAnswer={(rpe) => effort.answer(workout, rpe)}
              />
            ))}
          </Card>
        ) : null}
        {recent.length > 0 ? (
          <View style={styles.gap} testID="load-workouts">
            <AppText variant="subtitle" weight="bold" accessibilityRole="header">
              {l.workouts}
            </AppText>
            {recent.map((workout) => (
              <WorkoutRow
                key={workout.id}
                workout={workout}
                today={today}
                records={workoutRecordCount(workout, workouts, statsList, profile.safetyFlags)}
                pending={pendingIds.includes(workout.id)}
              />
            ))}
          </View>
        ) : null}
        <Card title={l.how.title} testID="load-how">
          {(full
            ? [l.how.effort, l.how.usual, byEffort ? null : l.how.minutes, l.how.limits]
            : [l.how.minutesOnly, l.how.limits]
          ).map((line) => (line ? <AppText key={line}>{line}</AppText> : null))}
        </Card>
      </>
    );
  }

  return (
    <Screen testID="load-screen" footer={effort.toast ?? undefined}>
      <BackLink fallback="/" />
      <AppText variant="title">{l.screenTitle}</AppText>
      <OfflineBanner />
      <TrainingRejectedNotice />
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  tight: { gap: tokens.space.xs },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: tokens.space.sm },
  track: { height: 8, borderRadius: tokens.radius.full, overflow: 'hidden' },
  bar: { height: 8, borderRadius: tokens.radius.full },
});
