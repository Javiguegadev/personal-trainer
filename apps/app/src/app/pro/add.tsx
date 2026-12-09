import { PRO_LIMITS } from '@pt/contracts';
import { isApiError } from '@pt/api-client';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useRedeemLinkCode } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/**
 * "Añadir cliente" (spec 022 AC4, AC7): the client's code (spaces, dashes and case forgiven) and a
 * private label. An unknown, used or expired code reads alike; 10 wrong codes in an hour wait an
 * hour. Back on the panel, the client shows as "Esperando a que acepte". Needs a connection (D19).
 */
export default function AddClientScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const online = useOnline();
  const redeem = useRedeemLinkCode();
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const a = t.pro.add;
  const codeMissing = code.trim().length === 0;
  const labelMissing = label.trim().length === 0;

  const submit = () => {
    if (codeMissing || labelMissing) {
      setShowErrors(true);
      return;
    }
    redeem.mutate(
      { code: code.trim(), clientLabel: label.trim() },
      {
        onSuccess: () => (router.canGoBack() ? router.back() : router.replace('/pro')),
      },
    );
  };

  const failure = !redeem.isError
    ? null
    : isApiError(redeem.error, 'not_found')
      ? a.errors.notFound
      : isApiError(redeem.error, 'rate_limited')
        ? a.errors.tooMany
        : errorMessage(redeem.error, t);

  return (
    <Screen testID="pro-add-screen">
      <BackLink fallback="/pro" />
      <AppText variant="title" accessibilityRole="header">
        {a.title}
      </AppText>
      <OfflineBanner />
      <AppText>{a.intro}</AppText>
      <View style={styles.form}>
        <TextField
          label={a.code}
          hint={a.codeHint}
          value={code}
          onChangeText={setCode}
          maxLength={20}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          error={showErrors && codeMissing ? a.errors.code : null}
          testID="pro-add-code"
        />
        <TextField
          label={a.label}
          hint={a.labelHint}
          value={label}
          onChangeText={setLabel}
          maxLength={PRO_LIMITS.clientLabelMax}
          autoCapitalize="words"
          autoComplete="off"
          error={showErrors && labelMissing ? a.errors.label : null}
          testID="pro-add-label"
        />
        {failure ? <Notice tone="danger" message={failure} testID="pro-add-error" /> : null}
        <Button
          label={a.send}
          onPress={submit}
          loading={redeem.isPending}
          disabled={!online}
          testID="pro-add-send"
        />
        {!online ? (
          <AppText variant="caption" tone="muted">
            {t.pro.panel.offline}
          </AppText>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: tokens.space.md },
});
