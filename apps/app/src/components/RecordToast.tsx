import type { Units } from '@pt/contracts';
import { nameInSentence, type WorkoutRecord } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useSetFormat } from '@/hooks/useSetFormat';
import { useTheme } from '@/hooks/useTheme';
import { clearRecordToast } from '@/lib/recordToast';
import { AppText } from './AppText';

/**
 * "Nuevo récord en press de banca: 82,5 kg" after a workout saved after the fact, from a sentence or
 * from a voice command (spec 024 AC4), "y 2 más" for several; a tap opens the first exercise. It states
 * the fact, with "1RM estimado" when only the estimate rose. Goes in a tab screen's footer.
 */
export function RecordToast({
  records,
  units,
}: {
  records: readonly WorkoutRecord[];
  units: Units;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const fmt = useSetFormat(units);
  const r = t.records.toast;
  const [first] = records;
  if (!first) return null;
  const line = format(r[first.kind], {
    name: nameInSentence(first.label, locale),
    value: fmt.best(first.kind, first.value),
  });
  const message = records.length > 1 ? format(r.more, { line, count: records.length - 1 }) : line;
  return (
    <View role="status" accessibilityLiveRegion="polite" testID="record-toast">
      <Pressable
        role="button"
        accessibilityLabel={message}
        accessibilityHint={r.openHint}
        onPress={() => {
          clearRecordToast();
          router.push({ pathname: '/training/exercises/[id]', params: { id: first.exerciseId } });
        }}
        style={({ pressed }) => [
          styles.toast,
          {
            backgroundColor: colors.warningSurface,
            borderColor: colors.warning,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
        testID="record-toast-open"
      >
        <AppText style={styles.message} weight="bold">
          🏆 {message}
        </AppText>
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
  message: { flex: 1 },
});
