import type { Profile, Workout } from '@pt/contracts';
import { zoneTotals } from '@pt/core';
import { tokens } from '@pt/ui';
import { useMemo } from 'react';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useZoneText } from '@/hooks/useZoneText';
import { AppText } from './AppText';
import { Card } from './Card';
import { HealthHelp } from './HealthValues';
import { PartsBar } from './PartsBar';

type Zone = 1 | 2 | 3 | 4 | 5;

/**
 * The time in each heart rate zone over the last 30 days (spec 042 AC8, AC9), without a target. Nothing
 * without a watch, nor while its values cannot be loaded.
 */
export function ZonesCard({
  workouts,
  today,
  profile,
}: {
  workouts: Workout[];
  today: string;
  profile: Profile;
}) {
  const { t, format } = useI18n();
  const area = tokens.area[useTheme().scheme];
  const text = useZoneText();
  const { data } = useHealthMetricsView();
  const flags = profile.safetyFlags;
  const totals = useMemo(
    () => (data ? zoneTotals(workouts, data.workouts, today, flags) : null),
    [data, workouts, today, flags],
  );
  if (!totals) return null;
  const z = t.trainingTab.zones;
  return (
    <Card title={z.title} testID="zones-card">
      <AppText variant="label" weight="regular" tone="muted" testID="zones-count">
        {totals.workouts === 1 ? z.countOne : format(z.countOther, { count: totals.workouts })}
      </AppText>
      <PartsBar
        color={area.heart}
        parts={totals.seconds.map((seconds, i) => ({
          key: String(i + 1),
          label: z.names[(i + 1) as Zone],
          value: text.time(seconds),
          amount: seconds,
          strength: text.strength(i + 1),
        }))}
        testID="zones"
      />
      <AppText variant="caption" tone="muted">
        {z.note}
      </AppText>
      <HealthHelp topics={['zones']} />
    </Card>
  );
}
