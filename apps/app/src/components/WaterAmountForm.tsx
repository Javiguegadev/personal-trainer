import { parseDecimal, waterFieldFromMl, type WaterAmountUnit } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { Button } from './Button';
import { SegmentedControl } from './SegmentedControl';
import { TextField } from './TextField';

type AmountError = 'required' | 'too_small' | 'too_big';

/**
 * An amount of water typed with its unit (spec 023): "Otra cantidad" (AC5, ml or L, fl oz for imperial
 * users) and the user's own target (AC3). `toMl` checks the limits; `onSubmit` may still refuse the
 * amount with a message (the day's 10 L, AC10).
 */
export function WaterAmountForm({
  label,
  hint,
  unitOptions,
  initialMl = null,
  limits,
  errors,
  submitLabel,
  toMl,
  onSubmit,
  onCancel,
  testID,
}: {
  /** With `{unit}`: "Cantidad ({unit})". */
  label: string;
  hint?: string;
  /** The first one is selected. */
  unitOptions: readonly WaterAmountUnit[];
  initialMl?: number | null;
  /** In ml, for the messages. */
  limits: { minMl: number; maxMl: number };
  errors: Record<AmountError, string>;
  submitLabel: string;
  toMl: (value: number | null, unit: WaterAmountUnit) => { ml: number } | { error: AmountError };
  /** Returns the reason the amount is refused, or null once it is taken. */
  onSubmit: (ml: number) => string | null;
  onCancel: () => void;
  testID: string;
}) {
  const { t, format, locale } = useI18n();
  const [unit, setUnit] = useState<WaterAmountUnit>(unitOptions[0] ?? 'ml');
  const [text, setText] = useState(() =>
    initialMl === null ? '' : waterFieldFromMl(initialMl, unit, locale),
  );
  const [error, setError] = useState<string | null>(null);
  const a = t.water.amount;

  // The number stays as typed: it was typed for the unit the user is choosing now.
  const changeUnit = (next: WaterAmountUnit) => {
    setUnit(next);
    setError(null);
  };

  const submit = () => {
    const result = toMl(parseDecimal(text), unit);
    if ('error' in result) {
      const unitWord = t.water.units[unit];
      setError(
        format(errors[result.error], {
          min: waterFieldFromMl(limits.minMl, unit, locale),
          max: waterFieldFromMl(limits.maxMl, unit, locale),
          unit: unitWord,
        }),
      );
      return;
    }
    setError(onSubmit(result.ml));
  };

  return (
    <View style={styles.form} testID={testID}>
      <TextField
        label={format(label, { unit: t.water.units[unit] })}
        hint={hint}
        value={text}
        onChangeText={(next) => {
          setText(next);
          setError(null);
        }}
        error={error}
        keyboardType="decimal-pad"
        returnKeyType="done"
        onSubmitEditing={submit}
        testID={`${testID}-field`}
      />
      {unitOptions.length > 1 ? (
        <SegmentedControl<WaterAmountUnit>
          label={a.unit}
          options={unitOptions.map((value) => ({ value, label: t.water.units[value] }))}
          value={unit}
          onChange={changeUnit}
          testID={`${testID}-unit`}
        />
      ) : null}
      <View style={styles.actions}>
        <Button label={submitLabel} onPress={submit} testID={`${testID}-submit`} />
        <Button variant="ghost" label={a.cancel} onPress={onCancel} testID={`${testID}-cancel`} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: tokens.space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
