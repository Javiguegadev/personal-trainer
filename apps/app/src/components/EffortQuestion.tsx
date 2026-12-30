import type { Workout } from '@pt/contracts';
import { EFFORT_CHOICES } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useWorkoutText } from '@/hooks/useWorkoutText';
import { AppText } from './AppText';
import { Button } from './Button';
import { Chip } from './Chip';
import { useDayLabel } from './DaySelector';

/** "¿Cómo de duro fue?" about one workout, answered with one tap (spec 039 AC17). */
export function EffortQuestion({
  workout,
  today,
  onAnswer,
  onLater,
  bare = false,
}: {
  workout: Workout;
  today: string;
  onAnswer: (rpe: number) => void;
  onLater?: () => void;
  /** On the screen of the workout, which already says which one it is. */
  bare?: boolean;
}) {
  const { t, format } = useI18n();
  const text = useWorkoutText();
  const dayLabel = useDayLabel(today);
  const e = t.load.effort;
  const name = text.label(workout);
  return (
    <View style={styles.group} testID={`effort-${workout.id}`}>
      <View>
        <AppText weight="bold">{e.question}</AppText>
        {bare ? null : (
          <AppText variant="caption" tone="muted">
            {[name, dayLabel(workout.localDate), text.minutes(workout.minutes)].join(' · ')}
          </AppText>
        )}
      </View>
      <View style={styles.chips}>
        {EFFORT_CHOICES.map(({ key, rpe }) => (
          <Chip
            key={key}
            label={e.choices[key]}
            accessibilityLabel={format(e.choiceA11y, { name, effort: e.choices[key] })}
            onPress={() => onAnswer(rpe)}
            testID={`effort-choice-${key}`}
          />
        ))}
        {onLater ? (
          <Button variant="ghost" label={e.later} onPress={onLater} testID="effort-later" />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
