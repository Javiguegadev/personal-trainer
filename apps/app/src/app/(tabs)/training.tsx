import { WORKOUT_LIMITS, type Profile } from '@pt/contracts';
import { formatShortDate, localToday, repeatShortcuts, workoutHistoryWeeks } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { DescribeWorkoutButton } from '@/components/DescribeWorkoutButton';
import { CardSkeleton } from '@/components/LinkCard';
import { MonthCard } from '@/components/MonthCard';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { RoutineCard } from '@/components/RoutineCard';
import { Screen } from '@/components/Screen';
import { SessionInProgress } from '@/components/SessionInProgress';
import { TrainingAdaptationCard } from '@/components/TrainingAdaptationCard';
import { TrainingLine } from '@/components/TrainingLine';
import { TrainingLoadTile } from '@/components/TrainingLoadTile';
import { TrainingNotes } from '@/components/TrainingNotes';
import { TrainingRejectedNotice } from '@/components/TrainingRejectedNotice';
import { StandingRow } from '@/components/StandingRow';
import { TabHeader } from '@/components/TabHeader';
import { WorkoutList } from '@/components/WorkoutList';
import { ZonesCard } from '@/components/ZonesCard';
import { useTabToasts } from '@/components/VoiceUndoToast';
import { useDraftGuard } from '@/hooks/useDraftGuard';
import { useI18n } from '@/hooks/useI18n';
import { useToday } from '@/hooks/useToday';
import { useTrainingActions } from '@/hooks/useTraining';
import { useWorkoutText } from '@/hooks/useWorkoutText';
import { useWorkoutUndoToast } from '@/hooks/useWorkoutUndoToast';
import { useMe, useProgram, useWorkouts } from '@/lib/api';
import { useSession } from '@/lib/liveSession';
import { profileWeek } from '@/lib/week';

/** The workouts the tab lists (spec 042 AC11); "Ver todos" has the rest. */
const RECENT_WORKOUTS = 5;

/**
 * Entreno (spec 042 AC1): starting comes first (spec 009 AC6, AC16–AC18), then the load, the month, the
 * zones, the league and the achievements, and the last workouts.
 */
export default function TrainingScreen() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <TrainingTab profile={me.data.profile} />;
}

function TrainingTab({ profile }: { profile: Profile }) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const today = useToday();
  const log = useWorkouts(today);
  const program = useProgram();
  const live = useSession('live');
  const actions = useTrainingActions();
  const undoToast = useWorkoutUndoToast();
  const tabToasts = useTabToasts();
  const text = useWorkoutText();
  const draftGuard = useDraftGuard();
  const tr = t.training;

  const start = () => {
    actions.startLive();
    router.push({ pathname: '/training/session', params: { slot: 'live' } });
  };
  const startPast = () => {
    // An hour ago by default; the day and the time are the first fields of the screen (AC17).
    const startedAt = new Date(Date.now() - 60 * 60 * 1000);
    actions.startManual(
      localToday(startedAt, profileWeek(profile).dayStartMinute),
      startedAt.toISOString(),
    );
    router.push({ pathname: '/training/session', params: { slot: 'draft' } });
  };

  const workouts = log.data ?? [];
  const recent = workoutHistoryWeeks(workouts, today, WORKOUT_LIMITS.cacheDays)
    .weeks.flatMap((week) => week.workouts)
    .slice(0, RECENT_WORKOUTS);
  const shortcuts = live ? [] : repeatShortcuts(workouts);

  let body;
  if (log.isPending) {
    body = (
      <>
        <CardSkeleton height={96} />
        <CardSkeleton height={360} testID="training-loading" />
      </>
    );
  } else if (!log.data) {
    body = (
      <View style={styles.gap}>
        <Notice tone="danger" message={tr.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void log.refetch()} />
      </View>
    );
  } else if (workouts.length === 0) {
    body = (
      <AppText tone="muted" testID="training-first-hint">
        {tr.firstHint}
      </AppText>
    );
  } else {
    body = (
      <>
        <TrainingLoadTile profile={profile} onTab />
        <MonthCard workouts={workouts} today={today} profile={profile} />
        <ZonesCard workouts={workouts} today={today} profile={profile} />
      </>
    );
  }

  return (
    <Screen
      testID="training-screen"
      tab
      footer={
        // A deleted workout's undo stays under a record toast of the save before it.
        tabToasts || undoToast ? (
          <>
            {tabToasts}
            {undoToast}
          </>
        ) : undefined
      }
    >
      <TabHeader title={tr.title} />
      <OfflineBanner />
      <TrainingRejectedNotice />
      <TrainingNotes flags={profile.safetyFlags} />
      <TrainingAdaptationCard profile={profile} showManaged />
      <RoutineCard profile={profile} />
      {live ? (
        <SessionInProgress session={live} label={tr.inProgress} />
      ) : (
        <Button
          // With a routine, its "Empezar" is the main action (spec 010 AC17).
          variant={program.data ? 'secondary' : 'primary'}
          label={tr.start}
          onPress={start}
          testID="training-start"
        />
      )}
      <View style={styles.pair}>
        <View style={styles.pairItem}>
          <Button
            variant="secondary"
            label={tr.logActivity}
            onPress={() => router.push('/training/activity')}
            testID="training-log-activity"
          />
        </View>
        <DescribeWorkoutButton
          label={tr.describe.button}
          accessibilityLabel={tr.describe.a11y}
          testID="training-describe"
        />
      </View>
      {draftGuard.notice}
      <Button
        variant="ghost"
        label={tr.logPast}
        onPress={() => draftGuard.guard(startPast)}
        testID="training-log-past"
      />
      {body}
      <StandingRow />
      {shortcuts.length ? (
        <Card title={tr.repeatTitle} testID="training-repeat">
          {shortcuts.map((workout, index) => (
            <View key={workout.id} style={styles.repeat}>
              <View style={styles.repeatText}>
                <AppText weight="bold">{text.label(workout)}</AppText>
                <AppText variant="caption" tone="muted">
                  {[formatShortDate(workout.localDate, locale), text.detail(workout)]
                    .filter(Boolean)
                    .join(' · ')}
                </AppText>
              </View>
              <Button
                variant="secondary"
                label={tr.repeat}
                accessibilityLabel={format(tr.repeatA11y, { name: text.label(workout) })}
                onPress={() => {
                  actions.repeat(workout);
                  router.push({ pathname: '/training/session', params: { slot: 'live' } });
                }}
                testID={`training-repeat-${index}`}
              />
            </View>
          ))}
        </Card>
      ) : null}
      {recent.length ? (
        <View style={styles.gap} testID="training-history">
          <AppText variant="subtitle" weight="bold" accessibilityRole="header">
            {t.trainingTab.recent}
          </AppText>
          <WorkoutList workouts={recent} profile={profile} />
          <Button
            variant="ghost"
            label={`${t.trainingTab.seeAll} ›`}
            onPress={() => router.push('/training/history')}
            testID="training-see-all"
          />
        </View>
      ) : null}
      <TrainingLine activities={profile.plannedActivities} focus={profile.trainingFocus} />
      <Button
        variant="ghost"
        label={`${t.week.link} ›`}
        onPress={() => router.push('/settings/week')}
        testID="training-week"
      />
      <Button
        variant="ghost"
        label={`${tr.libraryLink} ›`}
        onPress={() => router.push('/training/exercises')}
        testID="training-library"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  repeat: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  pairItem: { flexGrow: 1 },
  repeatText: { flex: 1, gap: 2 },
});
