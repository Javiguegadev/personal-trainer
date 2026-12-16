import type { Profile } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useWaterActions, useWaterDayView } from '@/hooks/useWater';
import { useWaterUndo } from '@/hooks/useWaterUndo';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';
import { SyncBadge } from './SyncBadge';
import { ToggleChips } from './ToggleChips';
import { WaterOwnTarget } from './WaterOwnTarget';
import { WaterQuickAdd } from './WaterQuickAdd';
import { WaterSummary } from './WaterSummary';

/**
 * The water block of "Today" (spec 023 AC5, AC9–AC11): what was drunk over the target, a bar that
 * opens the day's detail (AC7), the quick buttons and "Otra cantidad", the hot-day chip (AC4), and,
 * without a computed target, the user's own (AC3). Works offline from the cache and the write queue
 * (AC8).
 */
export function WaterCard({ profile }: { profile: Profile }) {
  const today = useToday();
  // A new day starts with the panels closed and no undo.
  return <TodayWater key={today} profile={profile} today={today} />;
}

function TodayWater({ profile, today }: { profile: Profile; today: string }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { query, day, view, pending } = useWaterDayView(today, profile);
  const actions = useWaterActions(today);
  const undo = useWaterUndo(actions, profile.units);
  const c = t.water.card;

  let body;
  if (!day || !view) {
    body = query.isError ? (
      <View style={styles.gap}>
        <Notice tone="danger" message={c.loadError} />
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={() => void query.refetch()}
          testID="water-retry"
        />
      </View>
    ) : (
      <View style={styles.gap} testID="water-loading">
        {[0, 1].map((i) => (
          <View key={i} style={[styles.skeleton, { backgroundColor: colors.surfaceMuted }]} />
        ))}
      </View>
    );
  } else {
    body = (
      <>
        <WaterSummary
          view={view}
          source={day.target.source}
          units={profile.units}
          onPress={() => router.push({ pathname: '/water/[date]', params: { date: today } })}
        />
        {day.target.source === 'none' ? (
          <WaterOwnTarget
            target={day.target}
            input={day.targetInput}
            units={profile.units}
            actions={actions}
          />
        ) : null}
        {view.caution ? (
          <Notice tone="warning" message={t.water.caution} testID="water-caution" />
        ) : null}
        <WaterQuickAdd
          actions={actions}
          countedMl={view.totalMl}
          units={profile.units}
          onAdded={(entry) => undo.offer({ kind: 'added', entry })}
        />
        {day.target.source === 'computed' ? (
          <ToggleChips
            label={t.water.hotDay}
            showLabel={false}
            options={[{ value: 'hot', label: t.water.hotDay }]}
            selected={day.hotDay ? ['hot'] : []}
            onToggle={() => actions.setHotDay(!day.hotDay)}
            testID="water-hot-day"
          />
        ) : null}
        {undo.toast}
      </>
    );
  }

  return (
    <Card
      title={c.title}
      testID="water-card"
      aside={
        query.isFetching && !day ? (
          <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
        ) : pending ? (
          <SyncBadge />
        ) : null
      }
    >
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.xs },
  skeleton: { height: 48, borderRadius: tokens.radius.md },
});
