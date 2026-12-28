import { MEAL_DRAFT_LIMITS } from '@pt/contracts';
import { formatDecimal } from '@pt/core';
import { useState } from 'react';
import { View } from 'react-native';
import { useDictation } from '@/hooks/useDictation';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { DictateButton, DictationNotice, useDictationHint } from './DictateButton';
import { Notice } from './Notice';
import { Screen } from './Screen';
import { TextField } from './TextField';

interface DraftCorrectionProps {
  /** The foods of the draft with their amounts, so the user sees what they are correcting. */
  foods: readonly string[];
  /** With "Raciones" changed, the screen says that amounts are the total eaten. */
  rations: number;
  online: boolean;
  busy: boolean;
  /** Why the last try changed nothing; the sentence stays. */
  error: string | null;
  /** The last try failed and may work again (AC15). */
  canRetry: boolean;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}

/** "Corregir": a sentence, typed or dictated, that says what is wrong with the draft (spec 038 AC13). */
export function DraftCorrection({
  foods,
  rations,
  online,
  busy,
  error,
  canRetry,
  onSubmit,
  onCancel,
}: DraftCorrectionProps) {
  const { t, format, locale } = useI18n();
  const c = t.food.draft.correction;
  const [text, setText] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const change = (value: string) => {
    setText(value);
    setTooShort(false);
  };
  const dictation = useDictation({
    value: text,
    onChange: change,
    maxLength: MEAL_DRAFT_LIMITS.textMax,
    disabled: busy,
  });
  const hint = useDictationHint(dictation, c.hint);
  const submit = () => {
    const trimmed = text.trim();
    if (trimmed.length < MEAL_DRAFT_LIMITS.textMin) return setTooShort(true);
    onSubmit(trimmed);
  };

  return (
    <Screen
      testID="draft-correction"
      footer={
        <>
          <Button
            label={canRetry ? c.retry : c.submit}
            onPress={submit}
            loading={busy}
            disabled={!online}
            testID="draft-correction-submit"
          />
          <Button
            variant="ghost"
            label={t.food.portion.cancel}
            onPress={onCancel}
            testID="draft-correction-cancel"
          />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {c.title}
      </AppText>
      <View>
        {foods.map((food, i) => (
          <AppText key={`${i}-${food}`} tone="muted">
            {food}
          </AppText>
        ))}
      </View>
      {rations === 1 ? null : (
        <AppText variant="caption" testID="draft-correction-rations">
          {format(c.rations, { count: formatDecimal(rations, locale, 1) })}
        </AppText>
      )}
      <TextField
        label={c.field}
        placeholder={c.placeholder}
        hint={hint}
        error={tooShort ? t.food.describe.tooShort : null}
        value={text}
        onChangeText={change}
        maxLength={MEAL_DRAFT_LIMITS.textMax}
        multiline
        numberOfLines={3}
        autoFocus
        inputStyle={{ minHeight: 72, textAlignVertical: 'top' }}
        testID="draft-correction-text"
      />
      <View style={{ alignSelf: 'flex-start' }}>
        <DictateButton dictation={dictation} />
      </View>
      <DictationNotice dictation={dictation} />
      {busy ? (
        <AppText tone="muted" accessibilityLiveRegion="polite">
          {c.working}
        </AppText>
      ) : null}
      {online ? null : <Notice tone="info" message={c.offline} />}
      {error && !busy ? (
        <Notice tone="warning" message={error} testID="draft-correction-error" />
      ) : null}
    </Screen>
  );
}
