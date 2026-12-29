import type { Profile } from '@pt/contracts';
import { formatShortDate, type HeartHistory, type HeartMetric } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTodayPlan, useTodayReadiness } from '@/hooks/useCheckin';
import { useHeartHistory, useHeartText } from '@/hooks/useHeartHistory';
import { useI18n } from '@/hooks/useI18n';
import { useRecoveryText } from '@/hooks/useRecoveryText';
import { AppText } from './AppText';
import { Button } from './Button';
import { CardSkeleton, LinkCard, LinkCardPart } from './LinkCard';
import { useTileSentence } from './MetricTile';
import { UsualRangeBar } from './UsualRangeBar';

/**
 * "Recuperación" on Salud (spec 041 AC10–AC14): the level of today's check-in, as on Today, and under it the
 * latest resting heart rate and variability against the user's usual ones. They do not change the level.
 */
export function RecoveryCard({ profile }: { profile: Profile }) {
  const { t } = useI18n();
  const router = useRouter();
  const sentence = useTileSentence();
  const { checkin, readiness, today, settled } = useTodayReadiness();
  const { state, reason } = useRecoveryText()(checkin, readiness, useTodayPlan(profile));
  const heart = useHeartHistory(profile);
  const h = t.healthTab.heart;
  if (!settled) return <CardSkeleton height={120} testID="recovery-loading" />;

  const shown = (['restingHr', 'hrv'] as const).flatMap((metric) => {
    const history = heart.metrics[metric];
    return history?.recent ? [{ metric, history }] : [];
  });
  return (
    <LinkCard testID="recovery-card">
      <LinkCardPart
        title={t.today.tiles.recovery}
        area="recovery"
        a11y={sentence(t.today.tiles.recovery, state, reason)}
        hint={checkin ? t.readiness.changeA11y : t.today.tiles.addCheckin}
        onPress={() => router.push({ pathname: '/checkin/[date]', params: { date: today } })}
        testID="recovery-open"
      >
        <AppText variant="figure" weight="bold" testID="recovery-card-state">
          {state}
        </AppText>
        <AppText variant="caption" tone="muted" testID="recovery-card-reason">
          {reason}
        </AppText>
      </LinkCardPart>
      {shown.map(({ metric, history }) => (
        <HeartPart key={metric} metric={metric} history={history} today={today} />
      ))}
      {shown.length > 0 ? (
        <AppText variant="caption" tone="muted" testID="heart-no-effect">
          {h.noEffect}
        </AppText>
      ) : null}
      {heart.allowed && heart.failed ? (
        <View style={styles.failed} testID="heart-failed">
          <AppText tone="muted">{h.failed}</AppText>
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={heart.retry}
            testID="heart-retry"
          />
        </View>
      ) : null}
    </LinkCard>
  );
}

function HeartPart({
  metric,
  history,
  today,
}: {
  metric: HeartMetric;
  history: HeartHistory;
  today: string;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const text = useHeartText();
  const sentence = useTileSentence();
  const { latest, comparison } = history;
  const title = t.healthTab.heart.names[metric];
  const value = text.value(metric, latest.value);
  const state = text.state(history);
  const date = latest.localDate === today ? null : formatShortDate(latest.localDate, locale);
  return (
    <LinkCardPart
      title={title}
      area="heart"
      a11y={sentence(title, value, date ? `${date}.` : null, state)}
      hint={t.healthTab.heart.open}
      onPress={() => router.push('/health/heart')}
      testID={`heart-${metric}`}
    >
      <View style={styles.value}>
        <AppText variant="subtitle" weight="bold" testID={`heart-${metric}-value`}>
          {value}
        </AppText>
        {date ? (
          <AppText variant="caption" tone="muted" testID={`heart-${metric}-date`}>
            {date}
          </AppText>
        ) : null}
      </View>
      {comparison.kind === 'known' ? (
        <UsualRangeBar value={latest.value} range={comparison.range} />
      ) : null}
      {state ? (
        <AppText variant="caption" tone="muted" testID={`heart-${metric}-state`}>
          {state}
        </AppText>
      ) : null}
    </LinkCardPart>
  );
}

const styles = StyleSheet.create({
  value: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: tokens.space.sm },
  failed: { gap: tokens.space.sm, alignItems: 'flex-start' },
});
