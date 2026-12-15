import { isApiError } from '@pt/api-client';
import { COMMUNITY_LIMITS, type AliasResponse } from '@pt/contracts';
import { aliasFieldProblem, formatShortDate, toLocalIsoDate } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useAlias, useSetAlias } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/**
 * "Tu alias en la comunidad" (spec 026 UI, AC1, AC2): the name others see on the recipes the user
 * publishes, and its rule (once every 30 days, unique). Screened on the device as the API screens it.
 * Needs a connection to change.
 */
export default function AliasSettingsScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const alias = useAlias();
  const a = t.community.alias;

  let body;
  if (alias.data) {
    body = <AliasForm current={alias.data} />;
  } else if (alias.isError) {
    body = (
      <View style={styles.gap}>
        <Notice tone="danger" message={a.loadError} testID="alias-load-error" />
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={() => void alias.refetch()}
          testID="alias-retry"
        />
      </View>
    );
  } else if (alias.fetchStatus === 'paused') {
    body = <Notice tone="info" message={a.offlineLoad} testID="alias-offline" />;
  } else {
    body = <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />;
  }

  return (
    <Screen testID="settings-alias-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title">{a.title}</AppText>
      <OfflineBanner />
      <AppText tone="muted">{a.intro}</AppText>
      {body}
    </Screen>
  );
}

function AliasForm({ current }: { current: AliasResponse }) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const online = useOnline();
  const setAlias = useSetAlias();
  const a = t.community.alias;
  const textProblems: Record<string, string> = t.community.textProblems;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const canChange = current.nextChangeAt === null;

  const submit = () => {
    const problem = aliasFieldProblem(text);
    if (problem === 'alias_format') return setError(t.community.sheet.aliasFormat);
    if (problem) return setError(textProblems[problem] ?? t.errors.text_rejected);
    setAlias.mutate(text.trim(), {
      onSuccess: () => {
        setText('');
        setSaved(true);
      },
      onError: (failure) => {
        if (isApiError(failure, 'text_rejected')) {
          const code = failure.fields.alias;
          return setError((code ? textProblems[code] : undefined) ?? t.errors.text_rejected);
        }
        if (isApiError(failure, 'alias_taken') || isApiError(failure, 'alias_change_too_soon')) {
          return setError(t.errors[failure.code]);
        }
        setError(errorMessage(failure, t));
      },
    });
  };

  return (
    <>
      <View
        style={[styles.current, { backgroundColor: colors.surface, borderColor: colors.border }]}
        testID="alias-current"
      >
        <AppText variant="label">{a.current}</AppText>
        <AppText variant="subtitle" weight="bold" testID="alias-value">
          {current.alias === null
            ? a.none
            : format(t.community.card.alias, { alias: current.alias })}
        </AppText>
      </View>
      {saved ? <Notice tone="success" message={a.saved} testID="alias-saved" /> : null}
      {canChange ? (
        <>
          <TextField
            label={current.alias === null ? a.choose : a.change}
            hint={t.community.sheet.aliasHint}
            value={text}
            onChangeText={(value) => {
              setText(value);
              setError(null);
              setSaved(false);
            }}
            error={error}
            maxLength={COMMUNITY_LIMITS.aliasMax}
            autoCapitalize="none"
            autoCorrect={false}
            testID="alias-input"
          />
          {!online ? (
            <AppText tone="muted" testID="alias-offline-write">
              {a.offline}
            </AppText>
          ) : null}
          <Button
            label={a.submit}
            onPress={submit}
            loading={setAlias.isPending}
            disabled={!online || setAlias.isPending || text.trim() === ''}
            testID="alias-submit"
          />
        </>
      ) : (
        <AppText tone="muted" testID="alias-next-change">
          {format(a.nextChange, {
            date: formatShortDate(
              toLocalIsoDate(new Date(current.nextChangeAt ?? '')),
              locale,
              true,
            ),
          })}
        </AppText>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  current: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.xs,
  },
});
