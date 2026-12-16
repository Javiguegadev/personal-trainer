import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useDeviceStanding } from '@/hooks/useDeviceStanding';
import { useI18n } from '@/hooks/useI18n';
import { useStrengthText } from '@/hooks/useStrengthText';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { LeagueBadge } from './LeagueBadge';

/**
 * "Tu liga" on the Training tab (spec 024 AC12): the overall league, or how to get one; it opens
 * "Ligas". Nothing while comparisons are off or a safety rule hides them (AC5, AC13), nor before a
 * standing is cached (the tab never waits for it).
 */
export function LeagueRow() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const text = useStrengthText();
  const { standing, status } = useDeviceStanding();
  const r = t.leagues.row;
  if (!standing || (status !== 'on' && status !== 'choose_group')) return null;
  const league = status === 'on' ? (standing.overall?.league ?? null) : null;
  const hint = status === 'choose_group' ? r.chooseGroup : league ? null : r.empty;

  return (
    <Pressable
      role="button"
      accessibilityLabel={
        league ? format(r.a11y, { league: text.leagueName(league) }) : (hint ?? '')
      }
      onPress={() =>
        router.push(status === 'choose_group' ? '/settings/privacy' : '/training/leagues')
      }
      testID="league-row"
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.text}>
        <AppText weight="bold">{r.title}</AppText>
        {hint ? (
          <AppText variant="caption" tone="muted" testID="league-row-hint">
            {hint}
          </AppText>
        ) : null}
      </View>
      {league ? <LeagueBadge league={league} testID="league-row-badge" /> : null}
      <AppText tone="muted">›</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: tokens.layout.minTouchTarget,
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    padding: tokens.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
  },
  text: { flex: 1, gap: 2 },
});
