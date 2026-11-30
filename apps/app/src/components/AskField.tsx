import { ASSISTANT_LIMITS } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useDictation } from '@/hooks/useDictation';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { DictateButton, DictationNotice, showsDictation, useDictationHint } from './DictateButton';
import { TextField } from './TextField';

/**
 * The question field of the assistant (spec 015 AC2, AC3): up to 500 characters, typed or dictated, a
 * send button and "No es consejo médico" always under it. Where the phone recognizes on the device,
 * "Dictar" sits under the field (spec 016); a dictated question is sent only with "Enviar".
 */
export function AskField({
  value,
  onChange,
  onSend,
  disabled,
  sending,
  error,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  disabled: boolean;
  sending: boolean;
  error: string | null;
}) {
  const { t } = useI18n();
  const a = t.assistant;
  const dictation = useDictation({
    value,
    onChange,
    maxLength: ASSISTANT_LIMITS.questionMax,
    disabled,
  });
  const hint = useDictationHint(dictation, '');
  return (
    <View style={styles.group}>
      <View style={styles.row}>
        <View style={styles.field}>
          <TextField
            label={a.field}
            placeholder={a.placeholder}
            value={value}
            onChangeText={onChange}
            maxLength={ASSISTANT_LIMITS.questionMax}
            multiline
            editable={!disabled}
            error={error}
            inputStyle={styles.input}
            testID="ask-field"
          />
        </View>
        <Button
          label={a.send}
          accessibilityLabel={a.sendA11y}
          onPress={onSend}
          disabled={disabled}
          loading={sending}
          testID="ask-send"
        />
      </View>
      {showsDictation(dictation) ? (
        <View style={styles.voice}>
          <DictateButton dictation={dictation} />
          <AppText variant="caption" tone="muted" style={styles.field} testID="dictate-hint">
            {hint}
          </AppText>
        </View>
      ) : null}
      <DictationNotice dictation={dictation} />
      <AppText variant="caption" tone="muted" testID="ask-disclaimer">
        {a.disclaimer}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.xs },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: tokens.space.sm },
  field: { flex: 1 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  input: { minHeight: tokens.layout.minTouchTarget, maxHeight: 120, textAlignVertical: 'top' },
});
