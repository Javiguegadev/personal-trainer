import { formatHoursMinutes, formatShortDate, latestNight, sleepHistory } from '@pt/core';
import { useRouter } from 'expo-router';
import { useCheckinList } from '@/hooks/useCheckin';
import { useHealthAvailability } from '@/hooks/useHealthAvailability';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useHealthState } from '@/lib/health/state';
import { AppText } from './AppText';
import { CardSkeleton, LinkCard, LinkCardPart } from './LinkCard';
import { EmptyTile, useTileSentence } from './MetricTile';
import { NightTimesAndPhases, useNightText } from './NightDetails';

/**
 * The latest night on Salud (spec 041 AC4–AC6): last night, or one of the two before it told with its date;
 * the hours of the check-in and what the watch kept of it. A tap opens the sleep screen. Without nights it is one line
 * that says how to fill it.
 */
export function LastNightCard() {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const copy = useHealthCopy();
  const sentence = useTileSentence();
  const nightText = useNightText();
  const { checkins, today, settled } = useCheckinList();
  const { data } = useHealthMetricsView();
  const { store, availability } = useHealthAvailability();
  const connected = useHealthState().platform !== null;
  const s = t.healthTab.night;
  if (!settled) return <CardSkeleton height={200} testID="last-night-loading" />;

  const { nights } = sleepHistory(checkins, today);
  const night = latestNight(nights, today);
  if (!night) {
    const connects = nights.length === 0 && !connected && store && availability === 'available';
    return (
      <EmptyTile
        title={t.progress.sleep.title}
        area="sleep"
        text={
          nights.length > 0
            ? s.noLastNight
            : connects
              ? format(t.health.todayCard.title, { platform: copy.platformName(store.platform) })
              : s.empty
        }
        onPress={() =>
          nights.length > 0
            ? router.push('/health/sleep')
            : connects
              ? router.push('/settings/health')
              : router.push({ pathname: '/checkin/[date]', params: { date: today } })
        }
        testID="last-night-empty"
      />
    );
  }

  const watch = data?.days.find((day) => day.localDate === night.localDate)?.night ?? null;
  const title =
    night.localDate === today
      ? s.lastNight
      : format(s.nightOf, { date: formatShortDate(night.localDate, locale) });
  const slept = formatHoursMinutes(night.minutes);
  const source = night.imported ? copy.importedWeight().text : t.today.tiles.fromCheckin;
  return (
    <LinkCard testID="last-night">
      <LinkCardPart
        title={title}
        area="sleep"
        a11y={sentence(title, slept, `${source}.`, ...(watch ? nightText.sentences(watch) : []))}
        hint={s.open}
        onPress={() => router.push('/health/sleep')}
        testID="last-night-open"
      >
        <AppText variant="figure" weight="bold" testID="last-night-value">
          {slept}
        </AppText>
        <AppText variant="caption" tone="muted">
          {source}
        </AppText>
        {watch ? <NightTimesAndPhases night={watch} fromWatch={!night.imported} /> : null}
      </LinkCardPart>
    </LinkCard>
  );
}
