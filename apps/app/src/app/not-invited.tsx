import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { DeleteAccountCard, ExportDataCard } from '@/components/AccountDataCards';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { LegalLinks } from '@/components/LegalLinks';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/hooks/useI18n';
import { useBetaRefusal } from '@/lib/betaAccess';
import { signOut } from '@/lib/session';

/**
 * The closed beta refused the account (spec 018 AC8): never invited, or the invite was removed. It
 * follows the refused call, so it has no loading of its own, never asks the API again by itself and
 * shows no app data. After a removed invite the person can still take their data or delete it.
 */
export default function NotInvitedScreen() {
  const { t, format } = useI18n();
  const authState = useAuth();
  const refusal = useBetaRefusal(authState.session?.userId ?? null);
  const email = authState.session?.email ?? null;
  const n = t.notInvited;
  const removed = refusal === 'invite_removed';

  return (
    <Screen
      testID="not-invited-screen"
      footer={
        <Button
          variant="secondary"
          label={n.signOut}
          onPress={() => void signOut()}
          testID="not-invited-sign-out"
        />
      }
    >
      <View style={styles.header}>
        <AppText variant="caption" tone="primary" weight="bold">
          {t.app.name.toUpperCase()}
        </AppText>
        <AppText variant="title" testID="not-invited-title">
          {removed ? n.removedTitle : n.title}
        </AppText>
      </View>
      {removed ? (
        <>
          <AppText>{n.removedText}</AppText>
          <ExportDataCard />
          <DeleteAccountCard />
        </>
      ) : (
        <>
          {email ? (
            <AppText testID="not-invited-email">{format(n.emailUsed, { email })}</AppText>
          ) : null}
          <AppText>{n.askInvite}</AppText>
          <AppText tone="muted">{n.appleHidden}</AppText>
        </>
      )}
      <LegalLinks />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: tokens.space.sm, marginTop: tokens.space.xl },
});
