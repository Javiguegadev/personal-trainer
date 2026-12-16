import type { LinkedProfessional } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useProText } from '@/hooks/useProText';
import { AppText } from './AppText';

/**
 * Who a professional is, as the client sees them before and after accepting (spec 022 AC5): the name,
 * the professions, the registering body and number, and "Verificado por Personal Trainer" (or that
 * they no longer are, D15). The mark carries a symbol and words, never colour alone.
 */
export function ProfessionalIdentity({
  professional,
  testID,
}: {
  professional: LinkedProfessional;
  testID?: string;
}) {
  const { t } = useI18n();
  const text = useProText();
  const registry = text.registry(professional);
  return (
    <View style={styles.identity} testID={testID}>
      <AppText variant="subtitle" weight="bold">
        {professional.fullName}
      </AppText>
      <AppText>{text.professions(professional.professions)}</AppText>
      {registry ? <AppText tone="muted">{registry}</AppText> : null}
      <AppText
        variant="caption"
        weight="bold"
        tone={professional.verified ? 'success' : 'warning'}
        testID={testID ? `${testID}-verified` : undefined}
      >
        {professional.verified ? `✓ ${t.pro.identity.verified}` : `⚠ ${t.pro.identity.notVerified}`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  identity: { gap: tokens.space.xs },
});
