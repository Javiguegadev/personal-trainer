import type { ChallengesResponse } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useChallengeText } from '@/hooks/useChallengeText';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { clearChallengeToast } from '@/lib/challengeToast';
import { AppText } from './AppText';

/** What was just reached, with its points (spec 036 AC7, AC10); a tap opens "Logros". */
export function ChallengeToast({ unseen }: { unseen: ChallengesResponse['unseen'] }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const lines = useChallengeText().toast(unseen);
  return (
    <View role="status" accessibilityLiveRegion="polite" testID="challenge-toast">
      <Pressable
        role="button"
        accessibilityLabel={lines.join(' ')}
        accessibilityHint={t.achievements.openHint}
        onPress={() => {
          clearChallengeToast();
          router.push('/achievements');
        }}
        style={({ pressed }) => [
          styles.toast,
          {
            backgroundColor: colors.successSurface,
            borderColor: colors.success,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
        testID="challenge-toast-open"
      >
        <View style={styles.lines}>
          {lines.map((line) => (
            <AppText key={line} weight="bold">
              {line}
            </AppText>
          ))}
        </View>
        <AppText tone="muted">›</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    minHeight: tokens.layout.minTouchTarget,
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    paddingHorizontal: tokens.space.md,
    paddingVertical: tokens.space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
  },
  lines: { flex: 1, gap: tokens.space.xs },
});
