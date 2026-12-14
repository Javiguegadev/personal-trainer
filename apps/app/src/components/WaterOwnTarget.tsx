import { WATER_LIMITS, type Units, type WaterTarget, type WaterTargetInput } from '@pt/contracts';
import { waterOwnTargetToMl } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import type { useWaterActions } from '@/hooks/useWater';
import { Button } from './Button';
import { WaterAmountForm } from './WaterAmountForm';
import { WaterNoTargetNotice } from './WaterNoTargetNotice';

/**
 * The user's own water target (spec 023 AC3, AC7): "Usar mi propio objetivo" over a computed one,
 * "Cambiar mi objetivo" and "Volver al calculado" over their own, and "Poner mi objetivo" with the
 * doctor's or midwife's line when there is no computed one ("Quitar mi objetivo" then goes back to no
 * number). It applies to every day, offline too (AC8).
 */
export function WaterOwnTarget({
  target,
  input,
  units,
  actions,
}: {
  target: WaterTarget;
  input: WaterTargetInput;
  units: Units;
  actions: ReturnType<typeof useWaterActions>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const o = t.water.ownTarget;

  const form = open ? (
    <WaterAmountForm
      label={o.field}
      hint={o.hint}
      unitOptions={units === 'imperial' ? ['fl_oz', 'ml'] : ['l', 'ml']}
      initialMl={target.ml}
      limits={{ minMl: WATER_LIMITS.ownTargetMinMl, maxMl: WATER_LIMITS.ownTargetMaxMl }}
      errors={o.errors}
      submitLabel={o.save}
      toMl={waterOwnTargetToMl}
      onSubmit={(ml) => {
        actions.setOwnTarget(ml);
        setOpen(false);
        return null;
      }}
      onCancel={() => setOpen(false)}
      testID="water-target-form"
    />
  ) : null;

  if (target.source === 'none') {
    return (
      <>
        <WaterNoTargetNotice reason={target.noTargetReason}>
          {open ? null : (
            <View style={styles.row}>
              <Button
                variant="secondary"
                label={o.set}
                onPress={() => setOpen(true)}
                testID="water-set-target"
              />
            </View>
          )}
        </WaterNoTargetNotice>
        {form}
      </>
    );
  }

  return (
    <>
      {open ? null : (
        <View style={styles.row}>
          {target.source === 'custom' ? (
            <>
              <Button
                variant="secondary"
                label={o.change}
                onPress={() => setOpen(true)}
                testID="water-change-target"
              />
              <Button
                variant="ghost"
                label={input.noTargetReason === null ? o.back : o.remove}
                onPress={() => actions.setOwnTarget(null)}
                testID="water-clear-target"
              />
            </>
          ) : (
            <Button
              variant="secondary"
              label={o.use}
              onPress={() => setOpen(true)}
              testID="water-use-own-target"
            />
          )}
        </View>
      )}
      {form}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
