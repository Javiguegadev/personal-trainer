import { formatLongDate, profileNotices } from '@pt/core';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { CalibrationNotice } from '@/components/CalibrationNotice';
import { ChallengeLine } from '@/components/ChallengeLine';
import { CheckinRejectedNotice } from '@/components/CheckinRejectedNotice';
import { FoodRejectedNotice } from '@/components/FoodRejectedNotice';
import { HealthTodayCard } from '@/components/HealthTodayCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PlanRejectedNotice } from '@/components/PlanRejectedNotice';
import { RoundButton } from '@/components/RoundButton';
import { SafetyNotices } from '@/components/SafetyNotices';
import { Screen } from '@/components/Screen';
import { SegmentedControl } from '@/components/SegmentedControl';
import { TabHeader } from '@/components/TabHeader';
import { TodayCheckin } from '@/components/TodayCheckin';
import { TodayFoodCard } from '@/components/TodayFoodCard';
import { TodayNotices } from '@/components/TodayNotices';
import { TodaySuggestion } from '@/components/TodaySuggestion';
import { TodayWaterWeight } from '@/components/TodayWaterWeight';
import { TodayWeek } from '@/components/TodayWeek';
import { TodayWorkoutCard } from '@/components/TodayWorkoutCard';
import { TrainingLoadTile } from '@/components/TrainingLoadTile';
import { TrainingRejectedNotice } from '@/components/TrainingRejectedNotice';
import { UndoToast } from '@/components/UndoToast';
import { TargetsChangeNotice, WeightRejectedNotice } from '@/components/WeightNotices';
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
 * "Today" as a panel (spec 039 AC1): what needs attention, one suggestion, one open notice, then sleep and
 * recovery (or the check-in while it is due), food, load and today's training, water and weight. Offline it
 * shows the last data received. "Día" / "Semana" switches to the week view (spec 010 AC7), remembered on
 * the device. Pulling down reads Apple Health or Health Connect and refetches what the screen shows (spec
 * 027 AC4); the week's challenge shows once chosen (spec 036).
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
      tab
      onRefresh={() =>
        Promise.allSettled([
          requestHealthSync('refresh'),
          queryClient.refetchQueries({ type: 'active' }),
        ])
      }
      footer={toasts}
    >
      <TabHeader
        title={t.today.title}
        overline={
          <AppText variant="label" weight="regular" tone="muted" testID="today-date">
            {formatLongDate(today, locale)}
          </AppText>
        }
      >
        {/* The questions assistant (spec 015 AC1): opens the screen, sends nothing. */}
        <RoundButton
          icon="chat"
          label={t.assistant.openA11y}
          onPress={() => router.push('/ask')}
          testID="today-ask"
        />
      </TabHeader>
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
      {view === 'week' ? (
        <>
          <HealthTodayCard profile={profile} />
          <TodayWeek profile={profile} targets={targets} />
        </>
      ) : (
        <>
          <TodaySuggestion profile={profile} />
          <TodayNotices profile={profile} hasTargets={targets !== null} />
          <ChallengeLine />
          <TodayCheckin profile={profile} />
          <TodayFoodCard profile={profile} targets={targets} override={me.data.targetOverride} />
          <SafetyNotices
            notices={notices}
            // A clamped target is exactly the safety minimum (rounded up to 10 kcal).
            floorKcal={targets?.clampedReason === 'calorie_floor' ? targets.kcal : undefined}
          />
          <TrainingLoadTile profile={profile} />
          <TodayWorkoutCard profile={profile} />
          <TodayWaterWeight profile={profile} />
        </>
      )}
    </Screen>
  );
}
