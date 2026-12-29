import type { DailyCheckin, Readiness } from '@pt/contracts';
import {
  lastDays,
  readinessHeadline,
  readinessLine,
  sleepHistory,
  sleepStressNotice,
  type ReadinessPlan,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useI18n } from '@/hooks/useI18n';
import { useReadinessText } from '@/hooks/useReadinessText';
import { useTheme } from '@/hooks/useTheme';
import { usePendingCheckinDates } from '@/lib/api';
import { updateCheckinPrefs, useCheckinPrefs } from '@/lib/checkinPrefs';
import { AppText } from './AppText';
import { AskWhySession } from './AskWhySession';
import { Button } from './Button';
import { EmptyTile, MetricTile, TileRow, useTileSentence } from './MetricTile';
import { MiniBars } from './MiniBars';
import { Notice } from './Notice';
import { SyncBadge } from './SyncBadge';

/**
 * Last night and the day's readiness as two tiles (spec 039 AC9, AC10): the sleep with its source and the
 * last 7 nights, and the readiness of spec 011 in words with its reason. The readiness opens the check-in.
 * Under them, the quiet notice of a pattern over several days, at most once a day (spec 011 AC13).
 */
export function TodaySleepRecovery({
  checkin,
  readiness,
  plan,
  checkins,
  today,
}: {
  checkin: DailyCheckin | null;
  readiness: Readiness;
  plan: ReadinessPlan;
  checkins: readonly DailyCheckin[];
  today: string;
}) {
  const { t } = useI18n();
  const { scheme } = useTheme();
  const router = useRouter();
  const copy = useHealthCopy();
  const readinessText = useReadinessText();
  const sentence = useTileSentence();
  const prefs = useCheckinPrefs();
  const pending = usePendingCheckinDates().includes(today);
  const tile = t.today.tiles;
  const { nights } = sleepHistory(checkins, today);
  const week = lastDays(today, 7)
    .reverse()
    .map((date) => nights.find((night) => night.localDate === date)?.minutes ?? null);
  const openCheckin = () => router.push({ pathname: '/checkin/[date]', params: { date: today } });

  if (!checkin && week.every((minutes) => minutes === null)) {
    return (
      <EmptyTile
        title={tile.sleepRecovery}
        area="sleep"
        text={tile.sleepRecoveryEmpty}
        onPress={openCheckin}
        testID="sleep-recovery-empty"
      />
    );
  }

  const night = nights.find((n) => n.localDate === today);
  const slept = night ? copy.duration(night.minutes) : tile.noDataToday;
  const source = night ? (night.imported ? copy.importedWeight().text : tile.fromCheckin) : null;
  const state =
    readiness.level === 'unknown' ? tile.noDataToday : tile.recoveryState[readiness.level];
  const reason = checkin
    ? readinessText.line(readinessLine(readiness, plan, checkin.sleepMinutes !== null))
    : tile.addCheckin;
  const pattern = checkin ? sleepStressNotice(checkins, today) : null;

  return (
    <View style={styles.group} testID="readiness">
      <TileRow>
        <MetricTile
          title={tile.sleep}
          area="sleep"
          figure={slept}
          figureTestID="sleep-tile-value"
          detail={
            source ? (
              <AppText variant="caption" tone="muted">
                {source}
              </AppText>
            ) : null
          }
          graphic={<MiniBars values={week} color={tokens.area[scheme].sleep} />}
          a11y={sentence(tile.sleep, slept, source)}
          hint={tile.openHealth}
          onPress={() => router.navigate('/progress')}
          testID="sleep-tile"
          pressTestID="sleep-tile-open"
        />
        <MetricTile
          title={tile.recovery}
          area="recovery"
          figure={state}
          figureTestID="recovery-state"
          detail={
            <AppText variant="caption" tone="muted" testID="readiness-text">
              {reason}
            </AppText>
          }
          a11y={sentence(tile.recovery, state, reason)}
          hint={checkin ? t.readiness.changeA11y : tile.addCheckin}
          onPress={openCheckin}
          testID="recovery-tile"
          pressTestID="readiness-line"
        />
      </TileRow>
      {pending ? <SyncBadge /> : null}
      {/* Spec 015 AC1: a day with a readiness reason can ask why; nothing is sent until a tap. */}
      {readinessHeadline(readiness) ? (
        <View style={styles.start}>
          <AskWhySession />
        </View>
      ) : null}
      {pattern && prefs.noticeDismissedOn !== today ? (
        <Notice
          tone="info"
          message={t.readiness.pattern[pattern]}
          testID={`readiness-pattern-${pattern}`}
        >
          <View style={styles.start}>
            <Button
              variant="ghost"
              label={t.readiness.patternDismiss}
              onPress={() => updateCheckinPrefs({ noticeDismissedOn: today })}
              testID="readiness-pattern-dismiss"
            />
          </View>
        </Notice>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  start: { alignSelf: 'flex-start' },
});
