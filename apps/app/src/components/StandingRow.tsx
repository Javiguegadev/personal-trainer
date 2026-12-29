import { formatShortDate } from '@pt/core';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useChallengeState } from '@/hooks/useChallengeState';
import { useChallengeText } from '@/hooks/useChallengeText';
import { useDeviceStanding } from '@/hooks/useDeviceStanding';
import { useI18n } from '@/hooks/useI18n';
import { useStrengthText } from '@/hooks/useStrengthText';
import { AppText } from './AppText';
import { LeagueBadge } from './LeagueBadge';
import { LinkCard, LinkCardPart } from './LinkCard';
import { TileRow, useStacked, useTileSentence } from './MetricTile';

/**
 * "Tu liga" (spec 024 AC12) and "Logros" (spec 036 AC11) on the Entreno tab, in one row (spec 042 AC10).
 * Each is left out while it is off, a safety rule hides it or nothing is cached: the tab never waits.
 */
export function StandingRow() {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const strength = useStrengthText();
  const challenge = useChallengeText();
  const sentence = useTileSentence();
  const half = useStacked() ? null : styles.half;
  const { standing, status } = useDeviceStanding();
  const { data } = useChallengeState();
  const r = t.leagues.row;
  const a = t.achievements;

  const showsLeague = standing && (status === 'on' || status === 'choose_group');
  const league = (status === 'on' && standing?.overall?.league) || null;
  const hint = status === 'choose_group' ? r.chooseGroup : league ? null : r.empty;
  const achievements = data?.status === 'on' ? data : null;
  if (!showsLeague && !achievements) return null;

  // The oldest is first in the list; of those of one day, the last one told.
  const latest = achievements?.achievements.reduce<
    (typeof achievements.achievements)[number] | null
  >((last, x) => (last && last.earnedOn > x.earnedOn ? last : x), null);
  const points = achievements ? format(a.points, { points: achievements.points }) : '';
  const last = latest
    ? `${challenge.achievement(latest.code)} · ${formatShortDate(latest.earnedOn, locale)}`
    : t.trainingTab.noAchievements;
  return (
    <TileRow>
      {showsLeague ? (
        <View style={half}>
          <LinkCard fill={half !== null} testID="league-card">
            <LinkCardPart
              title={r.title}
              a11y={
                league
                  ? format(r.a11y, { league: strength.leagueName(league) })
                  : `${r.title}. ${hint ?? ''}`
              }
              onPress={() =>
                router.push(status === 'choose_group' ? '/settings/privacy' : '/training/leagues')
              }
              testID="league-row"
            >
              {league ? (
                <View style={styles.badge}>
                  <LeagueBadge league={league} testID="league-row-badge" />
                </View>
              ) : (
                <AppText variant="caption" tone="muted" testID="league-row-hint">
                  {hint}
                </AppText>
              )}
            </LinkCardPart>
          </LinkCard>
        </View>
      ) : null}
      {achievements ? (
        <View style={half}>
          <LinkCard fill={half !== null} testID="achievements-card">
            <LinkCardPart
              title={a.title}
              a11y={sentence(a.title, points, last)}
              hint={a.openHint}
              onPress={() => router.push('/achievements')}
              testID="achievements-open"
            >
              <AppText variant="subtitle" weight="bold" testID="achievements-card-points">
                {points}
              </AppText>
              <AppText variant="caption" tone="muted" testID="achievements-card-last">
                {last}
              </AppText>
            </LinkCardPart>
          </LinkCard>
        </View>
      ) : null}
    </TileRow>
  );
}

const styles = StyleSheet.create({
  half: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  badge: { alignSelf: 'flex-start' },
});
