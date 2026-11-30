import { ASSISTANT_LIMITS } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { TextField } from './TextField';

/**
 * The question field of the assistant (spec 015 AC2, AC3): up to 500 characters, typed or dictated with
 * the keyboard's microphone, a send button and "No es consejo médico" always under it. Spec 016 adds a
 * microphone button here.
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
  input: { minHeight: tokens.layout.minTouchTarget, maxHeight: 120, textAlignVertical: 'top' },
});
