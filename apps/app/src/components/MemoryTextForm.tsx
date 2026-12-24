import { isApiError } from '@pt/api-client';
import { MEMORY_LIMITS, MemoryRefusalSchema, type MemoryRefusal } from '@pt/contracts';
import { memoryScreen } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { errorMessage } from '@/lib/errors';
import { refusalHasField } from '@/lib/memory';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';
import { TextField } from './TextField';

/** Why the API refused a text, or null for any other error. */
function refusalOf(error: unknown): MemoryRefusal | null {
  if (!isApiError(error, 'memory_not_allowed')) return null;
  const reason = MemoryRefusalSchema.safeParse(error.fields.text);
  return reason.success ? reason.data : null;
}

/**
 * The wording of a memory (spec 032 AC8–AC10): up to 120 characters on one line. What the memory does
 * not keep is refused on the device as the API does, with the reason and, when "Tus datos" has a field
 * for it, a button to go there.
 */
export function MemoryTextForm({
  initial,
  saving,
  error,
  onSave,
  onCancel,
  onChange,
}: {
  initial: string;
  saving: boolean;
  error: unknown;
  onSave: (text: string) => void;
  onCancel: () => void;
  /** The text changed: a past error no longer applies. */
  onChange: () => void;
}) {
  const { t, format } = useI18n();
  const router = useRouter();
  const online = useOnline();
  const m = t.memory;
  const [text, setText] = useState(initial);
  const [refusal, setRefusal] = useState<MemoryRefusal | null>(null);
  const reason = refusal ?? refusalOf(error);
  const trimmed = text.trim();
  return (
    <View style={styles.form}>
      <TextField
        label={m.editLabel}
        value={text}
        onChangeText={(value) => {
          setText(value.replace(/[\r\n]+/g, ' '));
          setRefusal(null);
          onChange();
        }}
        maxLength={MEMORY_LIMITS.textMax}
        error={reason ? m.refusals[reason] : null}
        hint={format(m.editCount, { count: text.length, max: MEMORY_LIMITS.textMax })}
        autoFocus
        testID="memory-text"
      />
      {reason && refusalHasField(reason) ? (
        <View style={styles.actions}>
          <Button
            variant="secondary"
            label={m.pointers.profile.open}
            onPress={() => router.push('/settings/profile')}
            testID="memory-open-profile"
          />
        </View>
      ) : null}
      {error && !reason ? (
        <Notice tone="danger" message={errorMessage(error, t)} testID="memory-error" />
      ) : null}
      <View style={styles.actions}>
        <Button
          label={m.save}
          onPress={() => {
            const refused = memoryScreen(trimmed);
            if (refused) setRefusal(refused);
            else onSave(trimmed);
          }}
          loading={saving}
          disabled={!online || trimmed === ''}
          testID="memory-save"
        />
        <Button variant="ghost" label={m.cancel} onPress={onCancel} testID="memory-cancel" />
      </View>
      {online ? null : (
        <AppText variant="caption" tone="muted">
          {t.aboutMe.needsConnection}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: tokens.space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
