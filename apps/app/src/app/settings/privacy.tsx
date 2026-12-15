import { DeleteAccountCard, ExportDataCard } from '@/components/AccountDataCards';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { CompareStrengthCard } from '@/components/CompareStrengthCard';
import { LegalLinks } from '@/components/LegalLinks';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';

/**
 * GDPR: download every row linked to the account (AC23) and delete the account (AC24); comparisons
 * with other users (spec 024 AC13); the privacy policy and the beta terms (spec 018 AC17).
 */
export default function PrivacySettingsScreen() {
  const { t } = useI18n();
  return (
    <Screen testID="settings-privacy-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title">{t.privacy.title}</AppText>
      <CompareStrengthCard />
      <ExportDataCard />
      <DeleteAccountCard />
      <LegalLinks />
    </Screen>
  );
}
