import type { Profile } from '@pt/contracts';
import { formatShortDate, invitesWeighIn, isWeightTrendHidden, weightTrend } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useWeightFormat } from '@/hooks/useWeightFormat';
import { usePendingWeightDates, useWeights } from '@/lib/api';
import { weightChartModel } from '@/lib/weightChart';
import { AppText } from './AppText';
import { Button } from './Button';
import { CardSkeleton, LinkCard, LinkCardPart } from './LinkCard';
import { EmptyTile, useTileSentence } from './MetricTile';
import { Notice } from './Notice';
import { SyncBadge } from './SyncBadge';
import { TrendSummary } from './TrendSummary';

const DAYS = 90;
const LINE = { height: 48, left: 2, right: 2, top: 4, bottom: 4 };

/**
 * The weight on Salud (spec 041 AC16): the last one, its trend and a 90-day line; a tap opens the chart and the
 * list. Protected profiles keep the rules of spec 003: no trend, and no line either.
 */
export function WeightSummaryCard({ profile }: { profile: Profile }) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const today = useToday();
  const weights = useWeights(today);
  const pending = usePendingWeightDates();
  const fmt = useWeightFormat(profile.units);
  const sentence = useTileSentence();
  const c = t.weight.card;
  const entries = weights.data ?? [];
  const latest = entries.at(-1);

  if (weights.isPending && weights.fetchStatus === 'fetching') {
    return <CardSkeleton height={160} testID="weight-loading" />;
  }
  if (weights.isError && !weights.data) {
    return (
      <View style={styles.gap}>
        <Notice tone="danger" message={c.loadError} />
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={() => void weights.refetch()}
          testID="weight-retry"
        />
      </View>
    );
  }
  if (!latest) {
    const invites = invitesWeighIn(profile.safetyFlags);
    return (
      <EmptyTile
        title={c.title}
        text={invites ? t.healthTab.weight.empty : t.progress.empty.title}
        onPress={() => router.push(invites ? '/weight' : '/health/weight')}
        testID="weight-empty"
      />
    );
  }

  const value = fmt.weight(latest.weightKg);
  const when =
    latest.localDate === today
      ? c.today
      : format(c.last, { date: formatShortDate(latest.localDate, locale) });
  return (
    <LinkCard testID="weight-summary">
      <LinkCardPart
        title={c.title}
        a11y={sentence(c.title, value, when)}
        hint={t.healthTab.weight.open}
        onPress={() => router.push('/health/weight')}
        testID="weight-open"
      >
        <AppText variant="figure" weight="bold" testID="weight-summary-value">
          {value}
        </AppText>
        <AppText variant="caption" tone="muted">
          {when}
        </AppText>
        {pending.includes(latest.localDate) ? <SyncBadge /> : null}
        {isWeightTrendHidden(profile.safetyFlags) ? null : (
          <WeightLine entries={entries} today={today} />
        )}
      </LinkCardPart>
      <TrendSummary trend={weightTrend(entries, today)} profile={profile} withLast={false} />
      <Button
        variant="secondary"
        label={t.progress.add}
        onPress={() => router.push('/weight')}
        testID="add-weight"
      />
    </LinkCard>
  );
}

/** The entries of 90 days as a line; the figures around it say it in words. */
function WeightLine({
  entries,
  today,
}: {
  entries: readonly { localDate: string; weightKg: number }[];
  today: string;
}) {
  const { scheme } = useTheme();
  const [width, setWidth] = useState(0);
  const model =
    width > 0
      ? weightChartModel({ entries, average: [], today, days: DAYS, box: { ...LINE, width } })
      : null;
  if (width > 0 && (model?.points.length ?? 0) < 2) return null;
  return (
    <View
      aria-hidden
      style={{ height: LINE.height }}
      onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
      testID="weight-line"
    >
      {model ? (
        <Svg width={width} height={LINE.height}>
          <Polyline
            points={model.points.map((p) => `${p.x},${p.y}`).join(' ')}
            stroke={tokens.chart[scheme].entries}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: tokens.space.sm } });
