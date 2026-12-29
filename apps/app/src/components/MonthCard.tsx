import type { Profile, Workout } from '@pt/contracts';
import { formatHoursMinutes, trainingCalendar, trainingMonth, type TrainingPeriod } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Card } from './Card';
import { DotCalendar } from './DotCalendar';

/**
 * The last 30 days beside the 30 before them, and 5 weeks of circles (spec 042 AC5–AC7). It describes: no
 * percentage, no arrow and no goal. Nothing with an eating-disorder signal.
 */
export function MonthCard({
  workouts,
  today,
  profile,
}: {
  workouts: Workout[];
  today: string;
  profile: Profile;
}) {
  const { t, format } = useI18n();
  const { scheme } = useTheme();
  const router = useRouter();
  const flags = profile.safetyFlags;
  const month = useMemo(() => trainingMonth(workouts, today, flags), [workouts, today, flags]);
  const weeks = useMemo(() => trainingCalendar(workouts, today, flags), [workouts, today, flags]);
  const m = t.trainingTab.month;
  if (!month || !weeks) return null;

  const count = (n: number) =>
    n === 0 ? m.none : n === 1 ? m.workoutsOne : format(m.workoutsOther, { count: n });
  const { current, previous } = month;
  const days =
    current.daysTrained === 1 ? m.daysOne : format(m.daysOther, { days: current.daysTrained });
  const before = (period: TrainingPeriod) =>
    [count(period.workouts), formatHoursMinutes(period.minutes)].join(' · ');
  return (
    <Card title={m.title} testID="month-card">
      <View style={styles.figures}>
        <AppText variant="figure" weight="bold" testID="month-workouts">
          {count(current.workouts)}
        </AppText>
        {current.workouts > 0 ? (
          <AppText testID="month-detail">
            {[formatHoursMinutes(current.minutes), days].join(' · ')}
          </AppText>
        ) : null}
        {previous ? (
          <AppText variant="label" weight="regular" tone="muted" testID="month-previous">
            {format(m.previous, { value: before(previous) })}
          </AppText>
        ) : null}
      </View>
      <DotCalendar
        weeks={weeks}
        color={tokens.area[scheme].training}
        onDay={(date) => router.push({ pathname: '/day/[date]', params: { date } })}
      />
    </Card>
  );
}

const styles = StyleSheet.create({ figures: { gap: 2 } });
