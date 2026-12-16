import { PRO_LIMITS, ProLinkLabelRequestSchema } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useEndProClient, useSetProClientLabel } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';
import { TextField } from './TextField';

/**
 * "Tu cliente" on a client's screen (spec 022 AC6, AC8): the name only the professional sees, and
 * "Terminar el acceso" with a confirmation. Both need a connection; ending goes back to the panel.
 */
export function ProClientManage({ linkId, label }: { linkId: string; label: string }) {
  const { t, format } = useI18n();
  const router = useRouter();
  const online = useOnline();
  const setLabel = useSetProClientLabel();
  const end = useEndProClient();
  const [draft, setDraft] = useState(label);
  const [ending, setEnding] = useState(false);
  const k = t.pro.client;
  const valid = ProLinkLabelRequestSchema.safeParse({ clientLabel: draft }).success;
  const changed = draft.trim() !== label;

  const save = () => {
    if (!valid || !changed) return;
    setLabel.mutate({ linkId, clientLabel: draft.trim() });
  };
  const finish = () =>
    end.mutate(linkId, {
      onSuccess: () => (router.canGoBack() ? router.back() : router.replace('/pro')),
    });

  return (
    <Card title={k.manage} testID="pro-client-manage">
      <View style={styles.gap}>
        <TextField
          label={k.label}
          value={draft}
          onChangeText={(value) => {
            setDraft(value);
            setLabel.reset();
          }}
          maxLength={PRO_LIMITS.clientLabelMax}
          autoCapitalize="words"
          returnKeyType="done"
          onSubmitEditing={save}
          testID="pro-client-label"
        />
        {setLabel.isSuccess && !changed ? (
          <Notice tone="success" message={k.labelSaved} testID="pro-client-label-saved" />
        ) : null}
        {setLabel.isError ? (
          <Notice tone="danger" message={errorMessage(setLabel.error, t)} />
        ) : null}
        <Button
          variant="secondary"
          label={k.saveLabel}
          onPress={save}
          loading={setLabel.isPending}
          disabled={!online || !valid || !changed}
          testID="pro-client-label-save"
        />
      </View>
      {ending ? (
        <Notice
          tone="warning"
          message={format(k.endConfirm, { label })}
          testID="pro-client-end-confirm"
        >
          {end.isError ? <AppText tone="danger">{errorMessage(end.error, t)}</AppText> : null}
          <Button
            variant="danger"
            label={format(k.endYes, { label })}
            onPress={finish}
            loading={end.isPending}
            disabled={!online}
            testID="pro-client-end-yes"
          />
          <Button variant="ghost" label={k.cancel} onPress={() => setEnding(false)} />
        </Notice>
      ) : (
        <Button
          variant="ghost"
          label={k.end}
          onPress={() => setEnding(true)}
          disabled={!online}
          testID="pro-client-end"
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
});
