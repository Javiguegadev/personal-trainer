import type { Profile } from '@pt/contracts';
import {
  formatHoursMinutes,
  formatMinuteOfDay,
  formatShortDate,
  lastDays,
  sleepHistory,
  sleepRegularity,
  SLEEP_HISTORY,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Card } from '@/components/Card';
import { ValueRow } from '@/components/HealthValues';
import { MiniBars } from '@/components/MiniBars';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { SleepCard } from '@/components/SleepCard';
import { useCheckinList } from '@/hooks/useCheckin';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useMe } from '@/lib/api';
import { profileWeek } from '@/lib/week';

/** "Sueño" (spec 041 AC7–AC9): 28 nights as bars, how regular they are, and the list with their details. */
export default function SleepRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <SleepScreen profile={me.data.profile} />;
}

function SleepScreen({ profile }: { profile: Profile }) {
  const { t } = useI18n();
  return (
    <Screen testID="sleep-screen">
      <BackLink fallback="/progress" />
      <AppText variant="title">{t.progress.sleep.title}</AppText>
      <OfflineBanner />
      <NightBars />
      <Regularity profile={profile} />
      <SleepCard />
    </Screen>
  );
}

function NightBars() {
  const { t, format, locale } = useI18n();
  const { scheme } = useTheme();
  const { checkins, today } = useCheckinList();
  const { nights } = sleepHistory(checkins, today);
  if (nights.length === 0) return null;
  const days = lastDays(today, SLEEP_HISTORY.days).reverse();
  const minutes = nights.map((night) => night.minutes);
  const label = format(t.healthTab.sleep.barsLabel, {
    count: String(nights.length),
    min: formatHoursMinutes(Math.min(...minutes)),
    max: formatHoursMinutes(Math.max(...minutes)),
  });
  return (
    <Card title={t.healthTab.sleep.barsTitle} testID="sleep-bars">
      <View role="img" accessible aria-label={label} accessibilityLabel={label}>
        <MiniBars
          values={days.map((day) => nights.find((n) => n.localDate === day)?.minutes ?? null)}
          color={tokens.area[scheme].sleep}
          height={96}
        />
        <View style={styles.dates}>
          <AppText variant="caption" tone="muted">
            {formatShortDate(days[0]!, locale)}
          </AppText>
          <AppText variant="caption" tone="muted">
            {formatShortDate(today, locale)}
          </AppText>
        </View>
      </View>
    </Card>
  );
}

/** Usual times, without a score. Nothing for shift workers, nor before any night with times (AC9). */
function Regularity({ profile }: { profile: Profile }) {
  const { t, format, locale } = useI18n();
  const { today } = useCheckinList();
  const { data } = useHealthMetricsView();
  const r = t.healthTab.regularity;
  const days = data?.days ?? [];
  const regularity = sleepRegularity(days, today, profileWeek(profile).workPattern);
  if (!regularity || !days.some((day) => day.night !== null)) return null;
  const row = (label: string, usual: { minute: number; marginMinutes: number }, testID: string) => (
    <ValueRow
      label={label}
      value={format(r.time, {
        time: formatMinuteOfDay(usual.minute, locale),
        minutes: String(usual.marginMinutes),
      })}
      testID={testID}
    />
  );
  return (
    <Card title={r.title} testID="sleep-regularity">
      {regularity.kind === 'known' ? (
        <>
          {row(r.asleep, regularity.asleep, 'regularity-asleep')}
          {row(r.awake, regularity.awake, 'regularity-awake')}
          <AppText variant="label" tone="muted">
            {r.how}
          </AppText>
        </>
      ) : (
        <AppText tone="muted">
          {regularity.kind === 'varied'
            ? r.varied
            : regularity.nights === 1
              ? r.missingOne
              : format(r.missingOther, { nights: String(regularity.nights) })}
        </AppText>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  dates: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: tokens.space.xs },
});
