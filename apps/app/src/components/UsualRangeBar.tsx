import type { UsualRange } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { rangeBarPosition } from '@/lib/heartChart';

/**
 * A value on a bar whose lit middle is the user's usual range (spec 041 AC13). Inside or outside, the mark
 * looks the same. Hidden from screen readers: the words beside it say the same.
 */
export function UsualRangeBar({ value, range }: { value: number; range: UsualRange }) {
  const { colors, scheme } = useTheme();
  const color = tokens.area[scheme].heart;
  return (
    <View style={styles.room} aria-hidden testID="usual-range-bar">
      <View style={[styles.track, { backgroundColor: colors.border }]}>
        <View style={[styles.usual, { backgroundColor: color }]} />
      </View>
      <View
        style={[
          styles.mark,
          {
            left: `${rangeBarPosition(value, range) * 100}%`,
            backgroundColor: color,
            borderColor: colors.surface,
          },
        ]}
      />
    </View>
  );
}

const MARK = 16;

const styles = StyleSheet.create({
  // Room at both ends for half a mark.
  room: { height: MARK, justifyContent: 'center', marginHorizontal: MARK / 2 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  usual: { position: 'absolute', left: '25%', width: '50%', height: 6, opacity: 0.4 },
  mark: {
    position: 'absolute',
    width: MARK,
    height: MARK,
    borderRadius: MARK / 2,
    borderWidth: 2,
    marginLeft: -MARK / 2,
  },
});
