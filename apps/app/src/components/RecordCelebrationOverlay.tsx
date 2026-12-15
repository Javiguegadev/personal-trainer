import { tokens } from '@pt/ui';
import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion, useScreenReader } from '@/hooks/useAccessibilityPrefs';
import { useI18n } from '@/hooks/useI18n';
import type { ShownCelebration } from '@/hooks/useRecordCelebration';
import type { SetFormat } from '@/hooks/useSetFormat';
import { useStrengthText } from '@/hooks/useStrengthText';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { LeagueBadge } from './LeagueBadge';

/** How long the celebration stays (AC1). */
const SHOWN_MS = 3000;

/**
 * "¡Nuevo récord!" over the live session (spec 024 AC1–AC3): the exercise, the new value and the old
 * one, the new percentile and a league rise, for 3 s or until tapped. The rest timer runs under it. It
 * scales in with a spring; with "reducir movimiento" it shows at once. With a screen reader it is
 * announced and stays until tapped (3 s is too short to hear it). It states the fact and never pushes
 * the next record (Safety).
 */
export function RecordCelebrationOverlay({
  shown,
  fmt,
  onDismiss,
}: {
  shown: ShownCelebration;
  fmt: SetFormat;
  onDismiss: () => void;
}) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const text = useStrengthText();
  const reduceMotion = useReducedMotion();
  const screenReader = useScreenReader();
  const c = t.records.celebration;
  const { celebration, exercise } = shown;

  const heaviest = celebration.records.find((r) => r.kind === 'heaviestKg');
  const oneRm = celebration.records.find((r) => r.kind === 'oneRepMaxKg');
  const values = (record: {
    kind: 'heaviestKg' | 'oneRepMaxKg';
    value: number;
    previous: number;
  }) => ({
    name: exercise,
    value: fmt.best(record.kind, record.value),
    previous: fmt.best(record.kind, record.previous),
  });
  const recordLines = [
    ...(heaviest ? [format(c.heaviestKg, values(heaviest))] : []),
    // A one-rep set gives the same 1RM as its weight: said once.
    ...(oneRm &&
    !(heaviest && heaviest.value === oneRm.value && heaviest.previous === oneRm.previous)
      ? [format(heaviest ? c.oneRepMaxAlso : c.oneRepMaxKg, values(oneRm))]
      : []),
  ];
  const percentileLine =
    celebration.percentile && celebration.group
      ? text.celebrationPercentile({
          percentile: celebration.percentile,
          group: celebration.group,
          exercise,
          approximate: celebration.approximate,
        })
      : null;
  // Each rise with its badge; "Tu liga" rising to the lift's new league shows the badge once.
  const { lift, overall } = celebration.rise;
  const rises = [
    ...(lift ? [{ id: 'lift', league: lift, line: c.riseLift, badge: overall !== lift }] : []),
    ...(overall ? [{ id: 'overall', league: overall, line: c.riseOverall, badge: true }] : []),
  ];
  const spoken = [
    c.title,
    ...recordLines,
    ...(percentileLine ? [percentileLine] : []),
    ...rises.map((r) => format(r.line, { league: text.leagueName(r.league) })),
  ].join('. ');

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(spoken);
    if (screenReader) return;
    const timer = setTimeout(onDismiss, SHOWN_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new celebration (another set) restarts the timer
  }, [shown.key, screenReader]);

  const card = useSharedValue(reduceMotion ? 1 : 0);
  const trophy = useSharedValue(1);
  useEffect(() => {
    if (reduceMotion) {
      card.value = 1;
      trophy.value = 1;
      return;
    }
    card.value = 0;
    card.value = withSpring(1, { damping: 14, stiffness: 220 });
    trophy.value = withSequence(
      withTiming(0.6, { duration: 0 }),
      withTiming(1.25, { duration: 220 }),
      withSpring(1, { damping: 8, stiffness: 200 }),
    );
  }, [shown.key, reduceMotion, card, trophy]);
  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, card.value * 1.5),
    transform: [{ scale: 0.85 + 0.15 * card.value }],
  }));
  const trophyStyle = useAnimatedStyle(() => ({ transform: [{ scale: trophy.value }] }));

  return (
    <View style={StyleSheet.absoluteFill} testID="record-celebration">
      <Pressable
        style={[StyleSheet.absoluteFill, styles.scrim, { backgroundColor: colors.background }]}
        onPress={onDismiss}
        accessibilityLabel={c.dismiss}
        role="button"
        testID="record-celebration-scrim"
      />
      <View style={styles.center} pointerEvents="box-none">
        <Pressable
          onPress={onDismiss}
          role="alert"
          accessibilityLabel={`${spoken}. ${c.dismiss}`}
          style={styles.cardPress}
          testID="record-celebration-card"
        >
          <Animated.View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.warning },
              cardStyle,
            ]}
          >
            <Animated.Text style={[styles.trophy, trophyStyle]}>🏆</Animated.Text>
            <AppText variant="title" style={styles.centered}>
              {c.title}
            </AppText>
            {recordLines.map((line, i) => (
              <AppText
                key={line}
                variant={i === 0 ? 'subtitle' : 'body'}
                weight={i === 0 ? 'semibold' : 'regular'}
                style={styles.centered}
                testID={`record-celebration-record-${i}`}
              >
                {line}
              </AppText>
            ))}
            {percentileLine ? (
              <AppText style={styles.centered} testID="record-celebration-percentile">
                {percentileLine}
              </AppText>
            ) : null}
            {rises.map((rise) => (
              <View key={rise.id} style={styles.rise} testID={`record-celebration-rise-${rise.id}`}>
                <AppText weight="bold" style={styles.centered}>
                  {format(rise.line, { league: text.leagueName(rise.league) })}
                </AppText>
                {rise.badge ? <LeagueBadge league={rise.league} size="lg" /> : null}
              </View>
            ))}
            <AppText variant="caption" tone="muted" style={styles.centered}>
              {c.dismiss}
            </AppText>
          </Animated.View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { opacity: 0.75 },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: tokens.space.md,
  },
  cardPress: { width: '100%', maxWidth: 420 },
  card: {
    alignItems: 'center',
    gap: tokens.space.sm,
    borderWidth: 2,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.lg,
  },
  trophy: { fontSize: 48, lineHeight: 60 },
  centered: { textAlign: 'center' },
  rise: { alignItems: 'center', gap: tokens.space.xs },
});
