import type { Percentile, StrengthGroup, StrengthLiftStanding } from '@pt/contracts';
import { formatList, formatShortDate, leagueRanges, localToday, nameInSentence } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { LeagueBadge } from '@/components/LeagueBadge';
import { Notice } from '@/components/Notice';
import { Screen } from '@/components/Screen';
import { useDeviceStanding } from '@/hooks/useDeviceStanding';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useStrengthText } from '@/hooks/useStrengthText';
import { useTheme } from '@/hooks/useTheme';

/**
 * "Ligas" (spec 024 AC12, AC15): "Tu liga" and the lifts it comes from, each lift with its league and
 * percentile (best first), the lifts without one with the reason, and the six leagues with their
 * thresholds. Strength only: the screen says volume and frequency never raise a league. From the
 * cached standing offline, with the day it was computed.
 */
export default function LeaguesRoute() {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const online = useOnline();
  const { query, standing, status } = useDeviceStanding();
  const l = t.leagues.screen;

  let body;
  if (!standing) {
    body = query.isPending ? (
      <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
    ) : (
      <View style={styles.gap}>
        <Notice tone="danger" message={t.standing.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void query.refetch()} />
      </View>
    );
  } else if (status === 'off' || status === 'choose_group') {
    body = (
      <View style={styles.gap}>
        <AppText tone="muted" testID="leagues-off">
          {status === 'off' ? l.off : t.standing.chooseGroup}
        </AppText>
        <Button
          variant="secondary"
          label={status === 'off' ? l.offAction : t.standing.chooseGroupAction}
          onPress={() => router.push('/settings/privacy')}
        />
      </View>
    );
  } else if (status !== 'on' || standing.group === null) {
    // A safety rule (AC5): no reason is spelled out here.
    body = (
      <AppText tone="muted" testID="leagues-unavailable">
        {l.unavailable}
      </AppText>
    );
  } else {
    const group = standing.group;
    const ranked = standing.lifts.filter((lift) => lift.percentile && lift.league);
    const without = standing.lifts.filter((lift) => !lift.percentile);
    const names = (standing.overall?.exerciseIds ?? []).flatMap((id) => {
      const lift = standing.lifts.find((x) => x.exerciseId === id);
      return lift ? [nameInSentence(lift.name, locale)] : [];
    });
    body = (
      <>
        <Card title={l.overall} testID="leagues-overall">
          {standing.overall ? (
            <>
              <LeagueBadge
                league={standing.overall.league}
                size="lg"
                testID="leagues-overall-badge"
              />
              <AppText tone="muted" style={styles.center}>
                {format(l.basis, { names: formatList(names, locale) })}
              </AppText>
            </>
          ) : (
            <AppText tone="muted" testID="leagues-empty">
              {l.empty}
            </AppText>
          )}
        </Card>
        {ranked.length ? (
          <View style={styles.gap} testID="leagues-lifts">
            <AppText variant="subtitle" weight="bold" accessibilityRole="header">
              {l.lifts}
            </AppText>
            <AppText variant="caption" tone="muted">
              {format(l.liftsNote, { group: t.standing.group[group] })}
            </AppText>
            {ranked.map((lift) => (
              <LiftRow key={lift.exerciseId} lift={lift} group={group} />
            ))}
          </View>
        ) : null}
        {without.length ? (
          <View style={styles.gap} testID="leagues-without">
            <AppText variant="subtitle" weight="bold" accessibilityRole="header">
              {l.without}
            </AppText>
            {without.map((lift) => (
              <LiftRow key={lift.exerciseId} lift={lift} group={group} />
            ))}
          </View>
        ) : null}
        <Thresholds />
        {online ? null : (
          <AppText variant="caption" tone="muted" testID="leagues-updated">
            {format(t.standing.updated, {
              date: formatShortDate(localToday(new Date(standing.computedAt), 0), locale),
            })}
          </AppText>
        )}
      </>
    );
  }

  return (
    <Screen testID="leagues-screen">
      <BackLink fallback="/training" />
      <AppText variant="title">{l.title}</AppText>
      {body}
    </Screen>
  );
}

/** One lift: its league and percentile, or why it has none; it opens the exercise ("Tu posición"). */
function LiftRow({ lift, group }: { lift: StrengthLiftStanding; group: StrengthGroup }) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const text = useStrengthText();
  const l = t.leagues.screen;
  const short = (percentile: Percentile) =>
    format(l.percentile[percentile.bound], { value: percentile.value });
  const detail = lift.percentile
    ? [short(lift.percentile), ...(lift.approximate ? [l.approximate] : [])].join(' · ')
    : text.reason(lift);
  const a11y =
    lift.percentile && lift.league
      ? format(l.liftA11y, {
          name: lift.name,
          league: text.leagueName(lift.league),
          percentile: short(lift.percentile),
          group: t.standing.group[group],
        })
      : `${lift.name}: ${detail ?? ''}`;
  return (
    <Pressable
      role="button"
      accessibilityLabel={a11y}
      onPress={() =>
        router.push({ pathname: '/training/exercises/[id]', params: { id: lift.exerciseId } })
      }
      testID={`league-lift-${lift.exerciseId}`}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.rowText}>
        <AppText weight="bold">{lift.name}</AppText>
        <AppText variant="caption" tone="muted">
          {detail}
        </AppText>
      </View>
      {lift.league && lift.percentile ? <LeagueBadge league={lift.league} /> : null}
      <AppText tone="muted">›</AppText>
    </Pressable>
  );
}

/** The six leagues and their thresholds (AC12), and that only strength raises them. */
function Thresholds() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const l = t.leagues.screen;
  return (
    <Card title={l.thresholds} testID="leagues-thresholds">
      {leagueRanges()
        .slice()
        .reverse()
        .map(({ league, from, to }) => (
          <View key={league} style={[styles.threshold, { borderColor: colors.border }]}>
            <LeagueBadge league={league} />
            <AppText tone="muted">
              {to === null
                ? format(l.range.above, { from })
                : from === 0
                  ? format(l.range.below, { to: to + 1 })
                  : format(l.range.between, { from, to })}
            </AppText>
          </View>
        ))}
      <AppText variant="caption" tone="muted">
        {l.strengthOnly}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  center: { textAlign: 'center' },
  row: {
    minHeight: tokens.layout.minTouchTarget,
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    padding: tokens.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
  },
  rowText: { flex: 1, gap: 2 },
  threshold: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: tokens.space.md,
    paddingVertical: tokens.space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
