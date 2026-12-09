import type { TargetOverride } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useRemoveTargetOverride } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';

/**
 * Whose targets are in use (spec 022 AC17): "Objetivos de Ana, tu nutricionista", that she no longer
 * has access when the link ended (the override stays until the client removes it), and "Volver a mis
 * objetivos calculados" with a confirmation. A suspended override (D29) says the computed targets
 * apply again. `compact` is the caption alone, for the Food tab. Nothing without an override.
 */
export function TargetOverrideNotice({
  override,
  compact = false,
}: {
  override: TargetOverride | null;
  compact?: boolean;
}) {
  const { t, format } = useI18n();
  const online = useOnline();
  const remove = useRemoveTargetOverride();
  const [confirming, setConfirming] = useState(false);
  const k = t.pro.override;
  if (!override) return null;
  const name = override.professionalName;
  const suspended = override.suspendedAt !== null;

  if (compact) {
    return suspended ? null : (
      <AppText variant="caption" tone="muted" testID="target-override-caption">
        {name ? format(k.title, { name }) : k.titleNoName}
      </AppText>
    );
  }

  const removeButton = (label: string, testID: string) => (
    <Button
      variant={confirming ? 'primary' : 'secondary'}
      label={label}
      onPress={() => (confirming || suspended ? remove.mutate() : setConfirming(true))}
      loading={remove.isPending}
      disabled={!online}
      testID={testID}
    />
  );

  return (
    <Notice
      tone={suspended ? 'warning' : 'info'}
      title={suspended ? undefined : name ? format(k.title, { name }) : k.titleNoName}
      testID={suspended ? 'target-override-suspended' : 'target-override'}
    >
      {suspended ? (
        <AppText>
          {name
            ? format(override.linkActive ? k.suspended : k.suspendedEnded, { name })
            : k.suspendedNoName}
        </AppText>
      ) : !override.linkActive ? (
        <AppText testID="target-override-no-access">
          {name ? format(k.noAccess, { name }) : k.noAccessNoName}
        </AppText>
      ) : null}
      {confirming ? (
        <View style={styles.gap} testID="target-override-confirm">
          <AppText>{k.confirm}</AppText>
          {removeButton(k.confirmYes, 'target-override-remove-yes')}
          <Button variant="ghost" label={k.cancel} onPress={() => setConfirming(false)} />
        </View>
      ) : suspended ? (
        removeButton(k.suspendedRemove, 'target-override-remove')
      ) : (
        removeButton(k.remove, 'target-override-remove')
      )}
      {remove.isError ? <Notice tone="danger" message={errorMessage(remove.error, t)} /> : null}
      {!online ? (
        <AppText variant="caption" tone="muted">
          {k.offline}
        </AppText>
      ) : null}
    </Notice>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
});
