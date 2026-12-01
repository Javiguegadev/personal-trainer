import { SoftStopLiftKindSchema, type SoftStopLiftKind, type SoftStopStatus } from '@pt/contracts';
import { isApiError } from '@pt/api-client';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { SupportResources } from '@/components/SafetyNotices';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useSoftStop } from '@/hooks/useSoftStop';
import { useToday } from '@/hooks/useToday';
import { useLiftSoftStop, useMe } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/**
 * The way out of the numbers-hidden mode (spec 017 AC5–AC7): `?kind=undo` ("No me refería a eso") or
 * `?kind=lift` ("Volver a ver las cifras"). The support resources come first, then what comes back,
 * what stays and that the app does not replace a professional; nothing changes until the button, which
 * needs a connection (never queued).
 */
export default function NumbersRoute() {
  const me = useMe();
  const params = useLocalSearchParams<{ kind?: string }>();
  if (!me.data?.profile) return <BlockingState />;
  const kind = SoftStopLiftKindSchema.safeParse(params.kind);
  return <NumbersScreen status={me.data.softStop} kind={kind.success ? kind.data : 'lift'} />;
}

function NumbersScreen({
  status,
  kind,
}: {
  status: SoftStopStatus | null;
  kind: SoftStopLiftKind;
}) {
  const { t } = useI18n();
  const s = t.softStop;
  const router = useRouter();
  const online = useOnline();
  const today = useToday();
  const lift = useLiftSoftStop();
  const paths = useSoftStop(status);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/settings/about-me'));
  const confirm = () => lift.mutate({ kind, today });

  if (lift.isSuccess) {
    return (
      <Screen testID="numbers-screen">
        <AppText variant="title" accessibilityRole="header">
          {s.title}
        </AppText>
        <Notice tone="success" message={s.done} testID="numbers-done" />
        {/* Back to the tabs already open (from the assistant or "Lo que sé de ti"), on Today. */}
        <Button label={s.toToday} onPress={() => router.dismissTo('/')} testID="numbers-to-today" />
      </Screen>
    );
  }

  // The path closed (409, the 24 hours passed, a second signal, or nothing to lift): the status again.
  const lockedByServer = isApiError(lift.error) && lift.error.code === 'soft_stop_locked';
  const open = paths !== null && (kind === 'undo' ? paths.undo : paths.lift);
  const locked = lockedByServer || !open;
  const failed = lift.isError && !lockedByServer;

  return (
    <Screen testID="numbers-screen">
      <BackLink fallback="/settings/about-me" />
      <AppText variant="title" accessibilityRole="header">
        {kind === 'undo' ? s.titleUndo : s.title}
      </AppText>
      <Notice tone="info" testID="numbers-support">
        <SupportResources crisis />
      </Notice>
      <View style={styles.block} testID="numbers-comes-back">
        <AppText variant="label" weight="bold">
          {s.comesBackTitle}
        </AppText>
        <AppText>{s.comesBack}</AppText>
      </View>
      <View style={styles.block} testID="numbers-stays">
        <AppText variant="label" weight="bold">
          {s.staysTitle}
        </AppText>
        <AppText>{s.stays}</AppText>
      </View>
      <AppText tone="muted" testID="numbers-not-professional">
        {s.notAProfessional}
      </AppText>
      {locked ? (
        // The date the lift opens says it all; without one, this path is closed for good.
        <Notice tone="info" message={paths?.availableFrom ?? s.locked} testID="numbers-locked" />
      ) : (
        <View style={styles.actions}>
          {failed ? (
            <Notice tone="danger" message={errorMessage(lift.error, t)} testID="numbers-error">
              <View style={styles.row}>
                <Button
                  variant="secondary"
                  label={t.common.retry}
                  onPress={confirm}
                  disabled={!online || lift.isPending}
                  testID="numbers-retry"
                />
              </View>
            </Notice>
          ) : null}
          <Button
            label={kind === 'undo' ? s.confirmUndo : s.confirmLift}
            onPress={confirm}
            loading={lift.isPending}
            disabled={!online}
            testID="numbers-confirm"
          />
          {!online ? (
            <AppText variant="caption" tone="muted" testID="numbers-offline">
              {s.offline}
            </AppText>
          ) : null}
        </View>
      )}
      <Button variant="ghost" label={s.cancel} onPress={close} testID="numbers-cancel" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: tokens.space.xs },
  actions: { gap: tokens.space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
