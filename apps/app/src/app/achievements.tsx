import {
  ACHIEVEMENTS,
  AchievementAreaSchema,
  type AchievementCode,
  type ChallengesResponse,
  type SafetyFlag,
} from '@pt/contracts';
import { achievementsLeft, formatShortDate } from '@pt/core';
import { tokens } from '@pt/ui';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { useChallengeState } from '@/hooks/useChallengeState';
import { useChallengeText } from '@/hooks/useChallengeText';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useChallengeActions } from '@/lib/api';

/**
 * "Logros" (spec 036 AC11): the points, what was reached with its date, and what is left, by area. No bar, no
 * percentage and no date to reach anything.
 */
export default function AchievementsRoute() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { query, data, allowed, flags } = useChallengeState();
  const { mutate } = useChallengeActions().seen;
  const a = t.achievements;

  // The line about what was already done has been read: this screen lists it (AC10)
  const recognised = data?.unseen.recognised;
  useEffect(() => {
    if (recognised?.length) mutate({ challenges: [], achievements: recognised });
  }, [recognised, mutate]);

  let body;
  if (!allowed || query.data?.status === 'hidden') {
    body = <AppText tone="muted">{a.unavailable}</AppText>;
  } else if (!data) {
    body = query.isError ? (
      <View style={styles.gap}>
        <Notice tone="danger" message={a.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void query.refetch()} />
      </View>
    ) : (
      <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
    );
  } else if (data.status === 'off') {
    body = <AppText tone="muted">{a.off}</AppText>;
  } else {
    body = <Achievements data={data} flags={flags} />;
  }
  return (
    <Screen testID="achievements-screen">
      <BackLink fallback="/progress" />
      <AppText variant="title">{a.title}</AppText>
      <OfflineBanner />
      {body}
    </Screen>
  );
}

function Achievements({ data, flags }: { data: ChallengesResponse; flags: SafetyFlag[] }) {
  const { t, format } = useI18n();
  const a = t.achievements;
  const left = achievementsLeft(data.achievements, flags);
  return (
    <>
      <View style={styles.gap}>
        <AppText variant="subtitle" weight="bold" testID="achievements-points">
          {format(a.points, { points: data.points })}
        </AppText>
        <AppText tone="muted">{a.note}</AppText>
      </View>
      {AchievementAreaSchema.options.map((area) => {
        const earned = data.achievements.filter((x) => ACHIEVEMENTS[x.code].area === area);
        const others = left.filter((code) => ACHIEVEMENTS[code].area === area);
        if (earned.length + others.length === 0) return null;
        return (
          <Card key={area} title={a.areas[area]} testID={`achievements-${area}`}>
            {earned.map(({ code, earnedOn, points }) => (
              <Row key={code} code={code} earnedOn={earnedOn} points={points} />
            ))}
            {others.map((code) => (
              <Row key={code} code={code} earnedOn={null} points={ACHIEVEMENTS[code].points} />
            ))}
          </Card>
        );
      })}
    </>
  );
}

function Row({
  code,
  earnedOn,
  points,
}: {
  code: AchievementCode;
  earnedOn: string | null;
  points: number;
}) {
  const { t, format, locale } = useI18n();
  const text = useChallengeText();
  const a = t.achievements;
  return (
    <View testID={`achievement-${code}`}>
      <AppText weight={earnedOn ? 'bold' : 'regular'}>
        {earnedOn ? '✓ ' : ''}
        {text.achievement(code)}
      </AppText>
      <AppText variant="caption" tone="muted">
        {earnedOn
          ? format(a.earned, { date: formatShortDate(earnedOn, locale, true), points })
          : format(a.left, { points })}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: tokens.space.sm } });
