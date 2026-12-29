import { formatShortDate, sleepHistory, type SleepNight } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCheckinList } from '@/hooks/useCheckin';
import { useHealthAvailability } from '@/hooks/useHealthAvailability';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useHealthState } from '@/lib/health/state';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { NightDetails } from './NightDetails';

/** Nights shown before "Ver las últimas 4 semanas". */
const FIRST_NIGHTS = 7;
/** The full width of a night's bar. */
const BAR_MINUTES = 10 * 60;

/**
 * "Tus noches" on the sleep screen (spec 027 D34, spec 041 AC7): the nights of the last 4 weeks, imported or from the check-ins,
 * with the mean of the last 7 days. A tap on a night opens in place what the watch kept of it (spec 040
 * AC15). Without nights it offers to connect Salud where that is possible.
 */
export function SleepCard() {
  const { t, format } = useI18n();
  const s = t.progress.sleep;
  const copy = useHealthCopy();
  const router = useRouter();
  const { checkins, today, settled } = useCheckinList();
  const { store, availability } = useHealthAvailability();
  const connected = useHealthState().platform !== null;
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Loaded with the card, so a night opens at once and offline.
  useHealthMetricsView();
  if (!settled) return null;

  const { nights, averageMinutes } = sleepHistory(checkins, today);
  if (nights.length === 0) {
    return (
      <Card title={t.healthTab.sleep.list} testID="sleep-card">
        <AppText tone="muted">{s.empty}</AppText>
        {store && availability === 'available' ? (
          <Button
            variant="secondary"
            label={
              connected
                ? t.health.title
                : format(t.health.todayCard.title, { platform: copy.platformName(store.platform) })
            }
            onPress={() => router.push('/settings/health')}
            testID="sleep-connect"
          />
        ) : null}
      </Card>
    );
  }
  return (
    <Card title={t.healthTab.sleep.list} testID="sleep-card">
      {averageMinutes !== null ? (
        <AppText testID="sleep-average">
          {format(s.average, { value: copy.duration(averageMinutes) })}
        </AppText>
      ) : null}
      <View style={styles.list}>
        {(all ? nights : nights.slice(0, FIRST_NIGHTS)).map((night) => (
          <View key={night.localDate}>
            <NightRow
              night={night}
              open={open === night.localDate}
              onPress={() => setOpen(open === night.localDate ? null : night.localDate)}
            />
            {open === night.localDate ? <NightDetails night={night} /> : null}
          </View>
        ))}
      </View>
      {nights.length > FIRST_NIGHTS ? (
        <Button
          variant="ghost"
          label={all ? s.less : s.more}
          onPress={() => setAll(!all)}
          testID="sleep-more"
        />
      ) : null}
    </Card>
  );
}

function NightRow({
  night,
  open,
  onPress,
}: {
  night: SleepNight;
  open: boolean;
  onPress: () => void;
}) {
  const { t, locale } = useI18n();
  const { colors, scheme } = useTheme();
  const copy = useHealthCopy();
  const imported = night.imported ? copy.importedSleep(night.minutes) : null;
  const value = imported?.text ?? copy.duration(night.minutes);
  const date = formatShortDate(night.localDate, locale);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={t.progress.sleep.night.hint}
      aria-expanded={open}
      accessibilityLabel={`${date}: ${imported?.a11y ?? value}`}
      style={styles.night}
      testID={`sleep-night-${night.localDate}`}
    >
      <View style={styles.text}>
        <AppText>{date}</AppText>
        <AppText tone="muted">{value}</AppText>
      </View>
      <View style={[styles.track, { backgroundColor: colors.border }]}>
        <View
          style={[
            styles.bar,
            {
              backgroundColor: tokens.area[scheme].sleep,
              width: `${Math.min(100, (100 * night.minutes) / BAR_MINUTES)}%`,
            },
          ]}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { gap: tokens.space.md },
  // At least 44 px of touch height with its text.
  night: { gap: tokens.space.xs, minHeight: 44, justifyContent: 'center' },
  text: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: tokens.space.sm,
  },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
});
