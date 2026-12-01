import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { LEGAL_BASE_URL, legalUrl } from '@/lib/legal';
import { ExternalLink } from './ExternalLink';

/** The privacy policy and the beta terms in the user's language (spec 018 AC17). */
export function LegalLinks() {
  const { t, locale } = useI18n();
  const privacy = legalUrl(LEGAL_BASE_URL, 'privacy', locale);
  const terms = legalUrl(LEGAL_BASE_URL, 'terms', locale);
  if (!privacy || !terms) return null;
  return (
    <View style={styles.row}>
      <ExternalLink label={t.legal.privacyLink} url={privacy} testID="legal-privacy" />
      <ExternalLink label={t.legal.termsLink} url={terms} testID="legal-terms" />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: tokens.space.lg },
});
