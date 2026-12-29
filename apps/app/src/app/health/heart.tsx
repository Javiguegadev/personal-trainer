import type { Profile } from '@pt/contracts';
import { comparesHeart, formatShortDate, type HeartHistory, type HeartMetric } from '@pt/core';
import { tokens } from '@pt/ui';
import { Redirect, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { HealthHelp } from '@/components/HealthValues';
import { CardSkeleton } from '@/components/LinkCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { RangeDotsChart } from '@/components/RangeDotsChart';
import { Screen } from '@/components/Screen';
import { useHeartHistory, useHeartText } from '@/hooks/useHeartHistory';
import { useI18n } from '@/hooks/useI18n';
import { useMe } from '@/lib/api';

/**
 * The resting heart rate and the variability of 28 days (spec 041 AC15), each against the user's own usual
 * range. No value is judged and none has advice (Safety).
 */
export default function HeartRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <HeartScreen profile={me.data.profile} />;
}

function HeartScreen({ profile }: { profile: Profile }) {
  const { t } = useI18n();
  const router = useRouter();
  const { allowed, metrics, loading, failed, retry, today } = useHeartHistory(profile);
  const h = t.healthTab.heart;
  // Under 18 or with an eating-disorder signal there is nothing about the heart (AC17).
  if (!allowed) return <Redirect href="/progress" />;

  let body;
  if (loading) {
    body = <CardSkeleton height={280} />;
  } else if (failed) {
    body = (
      <View style={styles.gap}>
        <AppText tone="muted">{h.failed}</AppText>
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={retry}
          testID="heart-screen-retry"
        />
      </View>
    );
  } else if (!metrics.restingHr && !metrics.hrv) {
    body = (
      <View style={styles.gap} testID="heart-empty">
        <AppText tone="muted">{h.empty}</AppText>
        <Button
          variant="secondary"
          label={t.health.title}
          onPress={() => router.push('/settings/health')}
          testID="heart-connect"
        />
      </View>
    );
  } else {
    body = (
      <>
        {(['restingHr', 'hrv'] as const).map((metric) => {
          const history = metrics[metric];
          return history ? (
            <MetricCard key={metric} metric={metric} history={history} today={today} />
          ) : null;
        })}
        {comparesHeart(profile.safetyFlags) ? (
          <AppText variant="label" weight="regular" tone="muted" testID="heart-how">
            {h.how}
          </AppText>
        ) : null}
      </>
    );
  }
  return (
    <Screen testID="heart-screen">
      <BackLink fallback="/progress" />
      <AppText variant="title">{h.title}</AppText>
      <OfflineBanner />
      {body}
    </Screen>
  );
}

function MetricCard({
  metric,
  history,
  today,
}: {
  metric: HeartMetric;
  history: HeartHistory;
  today: string;
}) {
  const { t, locale } = useI18n();
  const text = useHeartText();
  const h = t.healthTab.heart;
  const { latest, method } = history;
  const state = text.state(history);
  const range = text.range(metric, history);
  return (
    <Card title={h.names[metric]} testID={`heart-card-${metric}`}>
      <View>
        <AppText variant="figure" weight="bold">
          {text.value(metric, latest.value)}
        </AppText>
        <AppText variant="caption" tone="muted">
          {latest.localDate === today ? h.today : formatShortDate(latest.localDate, locale)}
          {method ? ` · ${t.progress.sleep.night.hrvMethod[method]}` : ''}
        </AppText>
      </View>
      {state ? <AppText testID={`heart-card-${metric}-state`}>{state}</AppText> : null}
      <RangeDotsChart metric={metric} history={history} />
      {range ? <AppText testID={`heart-card-${metric}-range`}>{range}</AppText> : null}
      <AppText variant="label" tone="muted">
        {metric === 'hrv' ? h.howHrv : h.howRestingHr}
      </AppText>
      <HealthHelp topics={[metric]} />
    </Card>
  );
}

const styles = StyleSheet.create({ gap: { gap: tokens.space.sm, alignItems: 'flex-start' } });
