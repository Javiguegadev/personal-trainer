import { WORKOUT_LIMITS, type Profile } from '@pt/contracts';
import { formatShortDate, weekStartOf, workoutHistoryWeeks } from '@pt/core';
import { tokens } from '@pt/ui';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { TrainingRejectedNotice } from '@/components/TrainingRejectedNotice';
import { WorkoutList } from '@/components/WorkoutList';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useWorkoutUndoToast } from '@/hooks/useWorkoutUndoToast';
import { useMe, useWorkouts } from '@/lib/api';

/** Every workout of the 60 days on the device, by week (spec 042 AC11). */
export default function HistoryRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <History profile={me.data.profile} />;
}

function History({ profile }: { profile: Profile }) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const today = useToday();
  const log = useWorkouts(today);
  const undoToast = useWorkoutUndoToast();
  const tr = t.training;
  const { weeks } = workoutHistoryWeeks(log.data ?? [], today, WORKOUT_LIMITS.cacheDays);

  let body;
  if (!log.data) {
    body = log.isError ? (
      <View style={styles.gap}>
        <Notice tone="danger" message={tr.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void log.refetch()} />
      </View>
    ) : (
      <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
    );
  } else if (weeks.length === 0) {
    body = (
      <AppText tone="muted" testID="history-empty">
        {tr.firstHint}
      </AppText>
    );
  } else {
    body = (
      <>
        <AppText tone="muted">
          {format(t.trainingTab.historyNote, { days: WORKOUT_LIMITS.cacheDays })}
        </AppText>
        {weeks.map((week) => (
          <View key={week.weekStart} style={styles.gap} testID={`history-week-${week.weekStart}`}>
            <AppText variant="label" tone="muted" accessibilityRole="header">
              {week.weekStart === weekStartOf(today)
                ? tr.thisWeek
                : format(tr.weekOf, { date: formatShortDate(week.weekStart, locale) })}
            </AppText>
            <WorkoutList workouts={week.workouts} profile={profile} />
          </View>
        ))}
      </>
    );
  }
  return (
    <Screen testID="history-screen" footer={undoToast ?? undefined}>
      <BackLink fallback="/training" />
      <AppText variant="title">{t.trainingTab.historyTitle}</AppText>
      <OfflineBanner />
      <TrainingRejectedNotice />
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { gap: tokens.space.sm } });
