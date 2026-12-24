import type { AdaptationChange } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { Checkbox } from './Checkbox';

/**
 * One change of the proposal (spec 031 AC7, AC8, AC14): ticked or not, with its reason under it. A change
 * that no longer fits says so and cannot be ticked; a stall without a pick links to "Mi rutina".
 */
export function AdaptationChangeRow({
  change,
  title,
  reason,
  checked,
  onChange,
  stale,
  onOpenRoutine,
}: {
  change: AdaptationChange;
  title: string;
  reason: string;
  checked: boolean;
  /** Null for a decided proposal: the row only tells. */
  onChange: ((checked: boolean) => void) | null;
  /** Why it cannot be applied any more; null while it can. */
  stale: string | null;
  onOpenRoutine: () => void;
}) {
  const { t } = useI18n();
  const id = `adaptation-change-${change.id}`;
  const noPick = change.kind === 'swap' && change.to === null;
  const canTick = onChange !== null && stale === null && !noPick;
  return (
    <View style={styles.row} testID={id}>
      {canTick ? (
        <Checkbox label={title} checked={checked} onChange={onChange} testID={`${id}-tick`} />
      ) : (
        <AppText weight="bold">{title}</AppText>
      )}
      <View style={canTick ? styles.indent : undefined}>
        {stale ? (
          <AppText variant="caption" tone="warning" testID={`${id}-stale`}>
            {stale}
          </AppText>
        ) : (
          <AppText variant="label" weight="regular" tone="muted" testID={`${id}-reason`}>
            {reason}
          </AppText>
        )}
        {noPick && onChange !== null && !stale ? (
          <Button
            variant="ghost"
            label={`${t.routine.mine} ›`}
            onPress={onOpenRoutine}
            testID={`${id}-routine`}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: tokens.space.xs },
  // Under the label of the checkbox: its box and the gap.
  indent: { paddingLeft: 26 + tokens.space.md },
});
