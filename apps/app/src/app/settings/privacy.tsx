import { DeleteAccountCard, ExportDataCard } from '@/components/AccountDataCards';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { CompareStrengthCard } from '@/components/CompareStrengthCard';
import { LegalLinks } from '@/components/LegalLinks';
import { MealPhotosCard } from '@/components/MealPhotosCard';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { useRouter } from 'expo-router';

/**
 * GDPR: download every row linked to the account (AC23) and delete the account (AC24); comparisons
 * with other users (spec 024 AC13); the photos of the meals (spec 043 AC11); the way to what the app remembers (spec 032); the privacy policy and the beta terms (spec 018 AC17).
 */
export default function PrivacySettingsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <Screen testID="settings-privacy-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title">{t.privacy.title}</AppText>
      <Button
        variant="secondary"
        label={t.aboutMe.title}
        onPress={() => router.push('/settings/about-me')}
        testID="privacy-about-me"
      />
      <MealPhotosCard />
      <CompareStrengthCard />
      <ExportDataCard />
      <DeleteAccountCard />
      <LegalLinks />
    </Screen>
  );
}
