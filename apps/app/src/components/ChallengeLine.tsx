import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { useChallengeState } from '@/hooks/useChallengeState';
import { useChallengeText } from '@/hooks/useChallengeText';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

/** "Tu reto: 2 de 4 días…" on Today, only with a challenge chosen (spec 036); it opens Progress. */
export function ChallengeLine() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const text = useChallengeText();
  const { week } = useChallengeState();
  if (!week?.chosen) return null;
  const line = week.completedOn
    ? text.done(week.chosen.kind, week.chosen.target)
    : format(t.challenges.today, { progress: text.progress(week.chosen) });
  return (
    <Pressable
      role="button"
      accessibilityLabel={line}
      accessibilityHint={t.challenges.todayHint}
      onPress={() => router.push('/progress')}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
      testID="challenge-line"
    >
      <AppText style={styles.text}>{line}</AppText>
      <AppText tone="muted">›</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: tokens.layout.minTouchTarget,
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    paddingHorizontal: tokens.space.md,
    paddingVertical: tokens.space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
  },
  text: { flex: 1 },
});
