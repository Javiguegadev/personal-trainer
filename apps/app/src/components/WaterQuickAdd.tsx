import { WATER_LIMITS, type Units, type WaterEntry } from '@pt/contracts';
import { waterAmountToMl, waterAmountUnits } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import type { useWaterActions } from '@/hooks/useWater';
import { useWaterFormat } from '@/hooks/useWaterFormat';
import { Button } from './Button';
import { Notice } from './Notice';
import { WaterAmountForm } from './WaterAmountForm';

/**
 * "+ Vaso", "+ Botella" and "Otra cantidad" (spec 023 AC5): one tap adds an entry. An entry that would
 * take the day above 10 L is refused here with the reason (AC10).
 */
export function WaterQuickAdd({
  actions,
  countedMl,
  units,
  onAdded,
}: {
  actions: ReturnType<typeof useWaterActions>;
  /** What the day counts now. */
  countedMl: number;
  units: Units;
  onAdded: (entry: WaterEntry) => void;
}) {
  const { t, format } = useI18n();
  const fmt = useWaterFormat(units);
  const [open, setOpen] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const c = t.water.card;
  const glass = fmt.entryParts(WATER_LIMITS.glassMl);
  const bottle = fmt.entryParts(WATER_LIMITS.bottleMl);

  /** Adds an entry, or answers why not. */
  const add = (ml: number): string | null => {
    const result = actions.add(ml, countedMl);
    if ('error' in result) {
      const max = fmt.parts(WATER_LIMITS.dayMaxMl);
      return format(t.water.amount.errors.day_limit, { max: max.value, unit: max.unit });
    }
    onAdded(result.entry);
    return null;
  };
  const quickAdd = (ml: number) => {
    setRefused(add(ml));
    setOpen(false);
  };

  return (
    <>
      <View style={styles.row}>
        <Button
          label={c.glass}
          accessibilityLabel={format(c.glassA11y, glass)}
          onPress={() => quickAdd(WATER_LIMITS.glassMl)}
          testID="water-glass"
        />
        <Button
          label={c.bottle}
          accessibilityLabel={format(c.bottleA11y, bottle)}
          onPress={() => quickAdd(WATER_LIMITS.bottleMl)}
          testID="water-bottle"
        />
        {open ? null : (
          <Button
            variant="secondary"
            label={c.other}
            onPress={() => {
              setOpen(true);
              setRefused(null);
            }}
            testID="water-other"
          />
        )}
      </View>
      {open ? (
        <WaterAmountForm
          label={t.water.amount.field}
          unitOptions={waterAmountUnits(units)}
          limits={{ minMl: WATER_LIMITS.entryMinMl, maxMl: WATER_LIMITS.entryMaxMl }}
          errors={t.water.amount.errors}
          submitLabel={t.water.amount.add}
          toMl={waterAmountToMl}
          onSubmit={(ml) => {
            const reason = add(ml);
            if (reason === null) setOpen(false);
            return reason;
          }}
          onCancel={() => setOpen(false)}
          testID="water-amount-form"
        />
      ) : null}
      {refused ? <Notice tone="danger" message={refused} testID="water-refused" /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
