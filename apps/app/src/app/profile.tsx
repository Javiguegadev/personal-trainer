import { foodKeys, strengthKeys, waterKeys, weightKeys } from '@pt/api-client';
import { useIsMutating } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { ChallengesSetting } from '@/components/ChallengesSetting';
import { Checkbox } from '@/components/Checkbox';
import { ChoiceGroup } from '@/components/ChoiceGroup';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { useTabToasts } from '@/components/VoiceUndoToast';
import { useCanListen } from '@/hooks/useCanListen';
import { useI18n } from '@/hooks/useI18n';
import { useEntitlements, useProfessional } from '@/lib/api';
import { THEME_PREFERENCES } from '@/lib/colorScheme';
import { signOut } from '@/lib/session';
import { setThemePreference, useThemePreference } from '@/lib/themePreference';
import { setSpeakSummary, useSpeakSummary } from '@/lib/voicePrefs';

/**
 * Profile, from the round button of every tab (spec 037 AC10; spec 003 AC2, AC22): the profile form, "Lo que sé de ti" (spec 014 AC11), privacy,
 * data sources (spec 005 AC3), "Salud conectada" (spec 027), "Notificaciones" (spec 034), appearance (system, light or dark, per device), "Leer el resumen en voz
 * alta" where the phone can listen (spec 021 AC16, per device), "Retos y logros" (spec 036), "Mis profesionales" and the
 * professional side (spec 022 AC1–AC3), the alias of the community (spec 026), the beta plan (spec 028
 * AC12) and sign out. Signing out deletes the
 * queue of writes, so with writes waiting it asks first and says how many would be lost.
 */
export default function ProfileTabScreen() {
  const { t, format } = useI18n();
  const themePreference = useThemePreference();
  const tabToasts = useTabToasts();
  const canListen = useCanListen();
  const speakSummary = useSpeakSummary();
  const router = useRouter();
  const pending =
    useIsMutating({ mutationKey: weightKeys.mutations }) +
    useIsMutating({ mutationKey: foodKeys.mutations }) +
    useIsMutating({ mutationKey: waterKeys.mutations }) +
    useIsMutating({ mutationKey: strengthKeys.mutations });
  const [confirming, setConfirming] = useState(false);
  const entitlements = useEntitlements();
  const p = t.profileTab;

  return (
    <Screen testID="profile-tab-screen" footer={tabToasts}>
      <BackLink fallback="/" />
      <AppText variant="title">{p.title}</AppText>
      {/* From the cache; nothing while it loads (spec 028 AC12). */}
      {entitlements.data ? (
        <AppText tone="muted" testID="profile-plan">
          {format(p.plan.label, {
            plan: entitlements.data.premium ? p.plan.premium : p.plan.beta,
          })}
        </AppText>
      ) : null}
      <OfflineBanner />
      <Button
        variant="secondary"
        label={p.details}
        onPress={() => router.push('/settings/profile')}
        testID="open-profile"
      />
      <Button
        variant="secondary"
        label={p.week}
        onPress={() => router.push('/settings/week')}
        testID="open-week"
      />
      <Button
        variant="secondary"
        label={p.aboutMe}
        onPress={() => router.push('/settings/about-me')}
        testID="open-about-me"
      />
      <Button
        variant="secondary"
        label={p.alias}
        onPress={() => router.push('/settings/alias')}
        testID="open-alias"
      />
      <Button
        variant="secondary"
        label={p.privacy}
        onPress={() => router.push('/settings/privacy')}
        testID="open-privacy"
      />
      <Button
        variant="secondary"
        label={t.pro.links.entry}
        onPress={() => router.push('/settings/my-professionals')}
        testID="open-my-professionals"
      />
      <ProfessionalEntry />
      <Button
        variant="secondary"
        label={p.sources}
        onPress={() => router.push('/settings/sources')}
        testID="open-sources"
      />
      <Button
        variant="secondary"
        label={p.health}
        onPress={() => router.push('/settings/health')}
        testID="open-health"
      />
      <Button
        variant="secondary"
        label={t.notifications.title}
        onPress={() => router.push('/settings/notifications')}
        testID="open-notifications"
      />
      <ChoiceGroup
        label={p.appearance}
        options={THEME_PREFERENCES.map((value) => ({ value, label: p.theme[value] }))}
        value={themePreference}
        onChange={setThemePreference}
        testID="theme-preference"
      />
      {canListen ? (
        <View style={styles.setting}>
          <Checkbox
            label={t.voice.command.setting.label}
            checked={speakSummary}
            onChange={setSpeakSummary}
            testID="speak-summary"
          />
          <AppText variant="caption" tone="muted">
            {t.voice.command.setting.note}
          </AppText>
        </View>
      ) : null}
      <ChallengesSetting />
      {confirming && pending > 0 ? (
        <Notice
          tone="warning"
          message={
            pending === 1
              ? p.signOutPendingOne
              : format(p.signOutPendingOther, { count: String(pending) })
          }
          testID="sign-out-pending"
        >
          <Button
            variant="danger"
            label={p.signOutAnyway}
            onPress={() => void signOut()}
            testID="sign-out-anyway"
          />
          <Button variant="ghost" label={p.cancel} onPress={() => setConfirming(false)} />
        </Notice>
      ) : (
        <Button
          variant="ghost"
          label={t.common.signOut}
          onPress={() => (pending > 0 ? setConfirming(true) : void signOut())}
          testID="sign-out"
        />
      )}
    </Screen>
  );
}

/**
 * "Soy nutricionista o entrenador", or the status of the request once sent, and "Panel profesional"
 * once approved (spec 022 AC1, AC2).
 */
function ProfessionalEntry() {
  const { t } = useI18n();
  const router = useRouter();
  const professional = useProfessional();
  const status = professional.data?.professional?.status;
  const r = t.pro.request;
  return (
    <>
      {status === 'approved' ? (
        <Button
          variant="secondary"
          label={t.pro.panel.entry}
          onPress={() => router.push('/pro')}
          testID="open-pro-panel"
        />
      ) : null}
      <Button
        variant="secondary"
        label={status ? r.entryStatus[status] : r.entry}
        onPress={() => router.push('/settings/professional')}
        testID="open-professional"
      />
    </>
  );
}

const styles = StyleSheet.create({
  setting: { gap: tokens.space.xs },
});
