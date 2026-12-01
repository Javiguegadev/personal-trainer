import { WORKOUT_DRAFT_LIMITS } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useDictation } from '@/hooks/useDictation';
import { useI18n } from '@/hooks/useI18n';
import { DictateButton, DictationNotice, useDictationHint } from './DictateButton';
import { TextField } from './TextField';

/**
 * The sentence of "Describir entreno" (spec 012 AC2): 3–500 characters, typed or dictated, with an
 * example as its placeholder. "Dictar" sits under it where the phone recognizes on the device (spec
 * 016); the draft is prepared only with "Preparar borrador".
 */
export function WorkoutTextInput({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (text: string) => void;
  error: string | null;
}) {
  const { t } = useI18n();
  const d = t.training.describe;
  const dictation = useDictation({
    value,
    onChange,
    maxLength: WORKOUT_DRAFT_LIMITS.textMax,
    disabled: false,
  });
  const hint = useDictationHint(dictation, d.hint);
  return (
    <View style={styles.group}>
      <TextField
        label={d.field}
        placeholder={d.placeholder}
        hint={hint}
        error={error}
        value={value}
        onChangeText={onChange}
        maxLength={WORKOUT_DRAFT_LIMITS.textMax}
        multiline
        numberOfLines={4}
        autoFocus
        inputStyle={{ minHeight: 96, textAlignVertical: 'top' }}
        testID="workout-describe-text"
      />
      <View style={styles.start}>
        <DictateButton dictation={dictation} />
      </View>
      <DictationNotice dictation={dictation} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  start: { alignSelf: 'flex-start' },
});
