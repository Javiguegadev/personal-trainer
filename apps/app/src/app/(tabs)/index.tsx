import { formatLongDate, profileNotices } from '@pt/core';
import { tokens } from '@pt/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { CalibrationNotice } from '@/components/CalibrationNotice';
import { ChallengeLine } from '@/components/ChallengeLine';
import { CheckinRejectedNotice } from '@/components/CheckinRejectedNotice';
import { FoodRejectedNotice } from '@/components/FoodRejectedNotice';
import { HealthTodayCard } from '@/components/HealthTodayCard';
import { NotificationsTodayCard } from '@/components/NotificationsTodayCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PlanRejectedNotice } from '@/components/PlanRejectedNotice';
import { SafetyNotices } from '@/components/SafetyNotices';
import { Screen } from '@/components/Screen';
import { SegmentedControl } from '@/components/SegmentedControl';
import { TodayCheckin } from '@/components/TodayCheckin';
import { TodayFoodCard } from '@/components/TodayFoodCard';
import { TodayMealPlanJob } from '@/components/TodayMealPlanJob';
import { TodayProLinks } from '@/components/TodayProLinks';
import { TodayProgramJob } from '@/components/TodayProgramJob';
import { TodayProposals } from '@/components/TodayProposals';
import { TodayWeek } from '@/components/TodayWeek';
import { TodayWorkoutCard } from '@/components/TodayWorkoutCard';
import { TrainingAdaptationCard } from '@/components/TrainingAdaptationCard';
import { TrainingLine } from '@/components/TrainingLine';
import { TrainingRejectedNotice } from '@/components/TrainingRejectedNotice';
import { UndoToast } from '@/components/UndoToast';
import { WeightCard } from '@/components/WeightCard';
import { TodayReview } from '@/components/WeeklyReviewCard';
import { TargetsChangeNotice, WeightRejectedNotice } from '@/components/WeightNotices';
import { VoiceButton } from '@/components/VoiceButton';
import { WaterCard } from '@/components/WaterCard';
import { WaterRejectedNotice } from '@/components/WaterRejectedNotice';
import { useTabToasts } from '@/components/VoiceUndoToast';
import { requestHealthSync } from '@/hooks/useHealthSync';
import { useI18n } from '@/hooks/useI18n';
import { usePlanActions } from '@/hooks/usePlanActions';
import { useToday } from '@/hooks/useToday';
import { useMe } from '@/lib/api';
import { usePlanUndo } from '@/lib/planUndo';
import { setTodayView, useTodayView, type TodayView } from '@/lib/todayView';

/**
 * "Today" (spec 003 AC3–AC5): the date, what was eaten against the daily targets (spec 005 AC17), the
 * weight, the workouts of the day (spec 009 AC21) and the planned training. Offline it shows the last
 * data received. The daily check-in sits above the workouts (spec 011 AC1, AC4). "Día" / "Semana"
 * switches to the week view (spec 010 AC7), remembered on the device. The day view opens with the
 * weekly review while it waits for a decision (spec 014 AC1). The water card follows the targets (spec
 * 023 AC5). Pulling down reads Apple Health or Health Connect and refetches what the screen shows
 * (spec 027 AC4); the week's challenge shows once chosen (spec 036); a card offers to connect them until the user does (spec 027 D35).
 */
export default function TodayScreen() {
  const { t, locale } = useI18n();
  const today = useToday();
  const me = useMe();
  const view = useTodayView();
  const planActions = usePlanActions();
  const planUndo = usePlanUndo();
  // A voice command's undo and new records (spec 021 AC18, spec 024 AC4); "Planificar con mi rutina" and
  // "Copiar semana" close onto the week view (spec 013 AC11, AC21).
  const toasts = useTabToasts(
    planUndo ? (
      <UndoToast message={planUndo.message} onUndo={() => planActions.undo(planUndo)} />
    ) : null,
  );
  const router = useRouter();
  const queryClient = useQueryClient();
  if (!me.data?.profile) return <BlockingState />;

  const { profile, targets } = me.data;
  // No breakdown here: `profileNotices` derives the sport notices from the profile (spec 004 AC5, AC8).
  const notices = profileNotices({ flags: profile.safetyFlags }, targets, profile);
  return (
    <Screen
      testID="today-screen"
      floating={<VoiceButton />}
      onRefresh={() =>
        Promise.allSettled([
          requestHealthSync('refresh'),
          queryClient.refetchQueries({ type: 'active' }),
        ])
      }
      footer={toasts}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <AppText variant="title">{t.today.title}</AppText>
          <AppText tone="muted" testID="today-date">
            {formatLongDate(today, locale)}
          </AppText>
        </View>
        {/* The questions assistant (spec 015 AC1): opens the screen, sends nothing. */}
        <Button
          variant="secondary"
          label={t.assistant.open}
          accessibilityLabel={t.assistant.openA11y}
          onPress={() => router.push('/ask')}
          testID="today-ask"
        />
      </View>
      <SegmentedControl<TodayView>
        label={t.today.dayWeek.label}
        options={[
          { value: 'day', label: t.today.dayWeek.day },
          { value: 'week', label: t.today.dayWeek.week },
        ]}
        value={view}
        onChange={setTodayView}
        testID="today-view"
      />
      <OfflineBanner />
      <WeightRejectedNotice />
      <TargetsChangeNotice />
      <CalibrationNotice />
      <FoodRejectedNotice />
      <TrainingRejectedNotice />
      <CheckinRejectedNotice />
      <PlanRejectedNotice />
      <WaterRejectedNotice units={profile.units} />
      <HealthTodayCard profile={profile} />
      {view === 'week' ? (
        <TodayWeek profile={profile} targets={targets} />
      ) : (
        <>
          <TodayProLinks />
          <TodayProposals />
          <TodayMealPlanJob profile={profile} hasTargets={targets !== null} />
          <TodayProgramJob profile={profile} />
          <NotificationsTodayCard profile={profile} />
          <TodayReview profile={profile} today={today} />
          <TrainingAdaptationCard profile={profile} />
          <ChallengeLine />
          <TodayFoodCard profile={profile} targets={targets} override={me.data.targetOverride} />
          <SafetyNotices
            notices={notices}
            // A clamped target is exactly the safety minimum (rounded up to 10 kcal).
            floorKcal={targets?.clampedReason === 'calorie_floor' ? targets.kcal : undefined}
          />
          <WaterCard profile={profile} />
          <WeightCard profile={profile} />
          <TodayCheckin profile={profile} />
          <TodayWorkoutCard profile={profile} />
          <TrainingLine activities={profile.plannedActivities} focus={profile.trainingFocus} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  headerText: { flex: 1 },
});
