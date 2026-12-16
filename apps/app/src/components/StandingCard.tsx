import type { StrengthGroup, StrengthLiftStanding } from '@pt/contracts';
import { formatDecimal, formatShortDate, localToday } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useDeviceStanding } from '@/hooks/useDeviceStanding';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import type { SetFormat } from '@/hooks/useSetFormat';
import { useStrengthText } from '@/hooks/useStrengthText';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { LeagueBadge } from './LeagueBadge';
import { Notice } from './Notice';

/**
 * "Tu posición" on the exercise screen of a weight exercise (spec 024 AC9, AC10, AC15): the percentile
 * in words, the league, the ratio and the best set, with "¿Cómo se calcula?". Nothing while comparisons
 * are off or a safety rule hides them (AC5, AC13); a reason instead of a percentile where there is
 * none (AC9). From the cached standing offline, with the day it was computed.
 */
export function StandingCard({
  exerciseId,
  hasSessions,
  today,
  fmt,
}: {
  exerciseId: string;
  today: string;
  /** The exercise was done: without a ranking set it says which sets count. */
  hasSessions: boolean;
  fmt: SetFormat;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const online = useOnline();
  const { query, standing, status } = useDeviceStanding();
  const s = t.standing;

  if (!standing) {
    if (query.isPending) {
      return (
        <ActivityIndicator
          color={colors.primary}
          accessibilityLabel={t.common.loading}
          testID="standing-loading"
        />
      );
    }
    return (
      <Card title={s.title} testID="standing-card">
        <Notice tone="danger" message={s.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void query.refetch()} />
      </Card>
    );
  }
  if (status === 'choose_group') {
    return (
      <Card title={s.title} testID="standing-card">
        <AppText tone="muted">{s.chooseGroup}</AppText>
        <Button
          variant="secondary"
          label={s.chooseGroupAction}
          onPress={() => router.push('/settings/privacy')}
          testID="standing-choose-group"
        />
      </Card>
    );
  }
  if (status !== 'on' || standing.group === null) return null;

  const lift = standing.lifts.find((l) => l.exerciseId === exerciseId);
  if (!lift && !hasSessions) return null;
  const updated = online ? null : (
    <AppText variant="caption" tone="muted" testID="standing-updated">
      {format(s.updated, {
        date: formatShortDate(localToday(new Date(standing.computedAt), 0), locale),
      })}
    </AppText>
  );
  return (
    <Card
      title={s.title}
      aside={lift?.league && lift.percentile ? <LeagueBadge league={lift.league} /> : undefined}
      testID="standing-card"
    >
      {lift ? (
        <LiftStanding lift={lift} group={standing.group} today={today} fmt={fmt} />
      ) : (
        <AppText tone="muted" testID="standing-no-ranking-set">
          {s.noRankingSet}
        </AppText>
      )}
      {updated}
    </Card>
  );
}

function LiftStanding({
  lift,
  group,
  today,
  fmt,
}: {
  lift: StrengthLiftStanding;
  group: StrengthGroup;
  today: string;
  fmt: SetFormat;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const text = useStrengthText();
  const [open, setOpen] = useState(false);
  const s = t.standing;
  const reason = lift.percentile ? null : text.reason(lift);
  const thisYear = lift.bestDate.slice(0, 4) === today.slice(0, 4);

  return (
    <>
      {lift.percentile ? (
        <View style={styles.percentile}>
          <AppText weight="bold" style={styles.flex} testID="standing-percentile">
            {text.percentile(lift.percentile, group)}
          </AppText>
          {lift.approximate ? (
            <View style={[styles.chip, { borderColor: colors.border }]}>
              <AppText variant="caption" tone="muted" testID="standing-approximate">
                {s.approximate}
              </AppText>
            </View>
          ) : null}
        </View>
      ) : (
        <AppText tone="muted" testID="standing-reason">
          {reason}
        </AppText>
      )}
      {lift.reason === 'implausible' ? null : (
        <View style={styles.lines}>
          <AppText testID="standing-ratio">{text.ratio(lift.ratio)}</AppText>
          <AppText variant="caption" tone="muted" testID="standing-best-set">
            {format(s.bestSet, {
              set: fmt.set({ ...lift.bestSet, durationS: null, distanceM: null }, 'weight_reps'),
              date: formatShortDate(lift.bestDate, locale, !thisYear),
            })}
          </AppText>
          <AppText variant="caption" tone="muted">
            {format(s.bodyWeight, {
              e1rm: fmt.weight(lift.bestE1rmKg),
              weight: fmt.weight(lift.bodyWeightKg),
            })}
          </AppText>
        </View>
      )}
      {lift.implausibleSet && lift.reason !== 'implausible' ? (
        <Notice tone="warning" message={s.implausibleSet} testID="standing-implausible-set" />
      ) : null}
      {lift.percentile ? (
        <>
          <Button
            variant="ghost"
            label={open ? s.hideCalculation : s.howCalculated}
            onPress={() => setOpen(!open)}
            testID="standing-how"
          />
          {open ? <HowCalculated lift={lift} group={group} /> : null}
        </>
      ) : null}
    </>
  );
}

/** "Cómo se calcula" (AC10): the estimated 1RM, the ratio, the blend, an approximate reference, privacy. */
function HowCalculated({ lift, group }: { lift: StrengthLiftStanding; group: StrengthGroup }) {
  const { t, format, locale } = useI18n();
  const h = t.standing.how;
  const people = t.standing.people[group];
  const { n, appWeight } = lift.cohort;
  const compared =
    appWeight === 0
      ? format(h.reference, { people })
      : format(appWeight === 1 ? h.app : h.blend, { n, people });
  const lines = [
    h.e1rm,
    format(h.ratio, { ratio: formatDecimal(lift.ratio, locale, 2) }),
    compared,
    ...(lift.anchor
      ? [format(h.derived, { anchor: lift.anchor.name })]
      : lift.approximate
        ? [h.modelled]
        : []),
    h.privacy,
  ];
  return (
    <View style={styles.lines} testID="standing-how-lines">
      {lines.map((line) => (
        <AppText key={line} variant="caption" tone="muted">
          {line}
        </AppText>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  percentile: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  flex: { flex: 1 },
  chip: {
    borderWidth: 1,
    borderRadius: tokens.radius.full,
    paddingHorizontal: tokens.space.sm,
    paddingVertical: 2,
  },
  lines: { gap: tokens.space.xs },
});
