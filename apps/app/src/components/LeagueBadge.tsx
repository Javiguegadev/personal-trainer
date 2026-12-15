import type { League } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useStrengthText } from '@/hooks/useStrengthText';
import { AppText } from './AppText';

/**
 * A league (spec 024): its colour from `@pt/ui` with its name on it, so colour is never the only
 * signal; the same colours in light and dark mode (the contrast is inside the badge).
 */
export function LeagueBadge({
  league,
  size = 'sm',
  testID,
}: {
  league: League;
  size?: 'sm' | 'lg';
  testID?: string;
}) {
  const { leagueName, leagueA11y } = useStrengthText();
  const colors = tokens.league[league];
  return (
    <View
      style={[
        styles.badge,
        size === 'lg' && styles.large,
        { backgroundColor: colors.fill, borderColor: colors.border },
      ]}
      accessibilityLabel={leagueA11y(league)}
      testID={testID}
    >
      <AppText
        variant={size === 'lg' ? 'subtitle' : 'caption'}
        weight="bold"
        style={{ color: colors.text }}
      >
        ★ {leagueName(league)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: tokens.radius.full,
    paddingHorizontal: tokens.space.sm,
    paddingVertical: 2,
  },
  large: {
    alignSelf: 'center',
    paddingHorizontal: tokens.space.md,
    paddingVertical: tokens.space.xs,
  },
});
