import { WATER_LIMITS, type Profile } from '@pt/contracts';
import { formatShortDate, invitesWeighIn } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useWaterActions, useWaterDayView } from '@/hooks/useWater';
import { useWaterFormat } from '@/hooks/useWaterFormat';
import { useWaterUndo } from '@/hooks/useWaterUndo';
import { useWeightFormat } from '@/hooks/useWeightFormat';
import { usePendingWeightDates, useWeights } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { MetricTile, TileRow, useStacked, useTileSentence } from './MetricTile';
import { Notice } from './Notice';
import { SyncBadge } from './SyncBadge';
import { WaterSummary } from './WaterSummary';

/** The water and the weight of the day, side by side (spec 039 AC20, AC21). */
export function TodayWaterWeight({ profile }: { profile: Profile }) {
  const today = useToday();
  // A new day starts without the undo of the last one.
  return <WaterWeight key={today} profile={profile} today={today} />;
}

function WaterWeight({ profile, today }: { profile: Profile; today: string }) {
  const { t, format } = useI18n();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const { query, day, view, pending } = useWaterDayView(today, profile);
  const actions = useWaterActions(today);
  const undo = useWaterUndo(actions, profile.units);
  const fmt = useWaterFormat(profile.units);
  const [refused, setRefused] = useState(false);
  const stacked = useStacked();
  const c = t.water.card;
  const openWater = () => router.push({ pathname: '/water/[date]', params: { date: today } });
  const max = fmt.parts(WATER_LIMITS.dayMaxMl);

  const addGlass = () => {
    const result = actions.add(WATER_LIMITS.glassMl, view?.totalMl ?? 0);
    setRefused('error' in result);
    if ('entry' in result) undo.offer({ kind: 'added', entry: result.entry });
  };

  return (
    <View style={styles.group}>
      <TileRow>
        <View
          style={[styles.tile, !stacked && styles.half, { backgroundColor: colors.surface }]}
          testID="water-card"
        >
          <View style={styles.title}>
            <View style={[styles.dot, { backgroundColor: tokens.area[scheme].water }]} />
            <AppText variant="label" tone="muted">
              {c.title}
            </AppText>
            {pending ? <SyncBadge /> : null}
          </View>
          {day && view ? (
            <>
              <View style={styles.grow}>
                <WaterSummary
                  compact
                  view={view}
                  source={day.target.source}
                  units={profile.units}
                  onPress={openWater}
                />
              </View>
              <Button
                variant="secondary"
                label={c.glass}
                accessibilityLabel={format(c.glassA11y, fmt.entryParts(WATER_LIMITS.glassMl))}
                onPress={addGlass}
                testID="water-glass"
              />
            </>
          ) : query.isError ? (
            <>
              <AppText variant="caption">{c.loadError}</AppText>
              <Button
                variant="secondary"
                label={t.common.retry}
                onPress={() => void query.refetch()}
                testID="water-retry"
              />
            </>
          ) : (
            <View
              style={[styles.skeleton, { backgroundColor: colors.surfaceMuted }]}
              testID="water-loading"
            />
          )}
        </View>
        <WeightTile profile={profile} today={today} />
      </TileRow>
      {undo.toast}
      {refused ? (
        <Notice
          tone="danger"
          message={format(t.water.amount.errors.day_limit, { max: max.value, unit: max.unit })}
          testID="water-refused"
        />
      ) : null}
      {view?.caution ? (
        <Notice tone="warning" message={t.water.caution} testID="water-caution" />
      ) : null}
    </View>
  );
}

/**
 * The last weight and one action (spec 003 AC4). Protected profiles (eating-disorder signal, pregnancy,
 * 16–17) get a plain link to the log instead of an invitation.
 */
function WeightTile({ profile, today }: { profile: Profile; today: string }) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const weights = useWeights(today);
  const pending = usePendingWeightDates();
  const fmt = useWeightFormat(profile.units);
  const sentence = useTileSentence();
  const c = t.weight.card;
  const entries = weights.data ?? [];
  const latest = entries.at(-1) ?? null;
  const failed = weights.isError && !weights.data;

  const value = fmt.weight(latest?.weightKg ?? profile.weightKg);
  const when = failed
    ? c.loadError
    : latest
      ? latest.localDate === today
        ? c.today
        : format(c.last, { date: formatShortDate(latest.localDate, locale) })
      : c.fromProfile;

  let action;
  if (failed) {
    action = (
      <Button
        variant="secondary"
        label={t.common.retry}
        onPress={() => void weights.refetch()}
        testID="weight-retry"
      />
    );
  } else if (!invitesWeighIn(profile.safetyFlags)) {
    action = (
      <Button
        variant="ghost"
        label={c.logShort}
        accessibilityLabel={c.log}
        onPress={() => router.push('/health/weight')}
        testID="weight-log-link"
      />
    );
  } else if (entries.some((entry) => entry.localDate === today)) {
    action = (
      <Button
        variant="secondary"
        label={c.edit}
        accessibilityLabel={c.editA11y}
        onPress={() => router.push({ pathname: '/weight', params: { date: today } })}
        testID="edit-weight"
      />
    );
  } else {
    action = (
      <Button
        variant="secondary"
        label={c.logTodayShort}
        accessibilityLabel={c.logToday}
        onPress={() => router.push('/weight')}
        testID="log-weight"
      />
    );
  }

  return (
    <MetricTile
      title={c.title}
      figure={value}
      figureTestID="weight-card-value"
      detail={
        <>
          <AppText variant="caption" tone="muted" testID="weight-card-date">
            {when}
          </AppText>
          {latest && pending.includes(latest.localDate) ? <SyncBadge /> : null}
        </>
      }
      a11y={sentence(c.title, value, when)}
      hint={t.healthTab.weight.open}
      onPress={() => router.push('/health/weight')}
      testID="weight-card"
      pressTestID="weight-card-open"
    >
      {action}
    </MetricTile>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  half: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  tile: {
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.sm,
  },
  title: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.space.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  grow: { flexGrow: 1 },
  skeleton: { height: 96, borderRadius: tokens.radius.md },
});
