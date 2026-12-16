import { formatLinkCode } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useCreateLinkCode } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { SHARE_KIND, shareText } from '@/lib/shareText';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';

/**
 * "Dar acceso a un profesional" (spec 022 AC3): a one-time code of 8 characters, valid 24 hours,
 * shown once (only its hash is kept, D4) with "Compártelo solo con tu profesional". A live code shows
 * only its expiry; creating another voids it. Needs a connection (D19).
 */
export function LinkCodeCard({ codeExpiresAt }: { codeExpiresAt: string | null }) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const c = t.pro.links.code;
  const text = useProText();
  const online = useOnline();
  const now = useNow(60_000);
  const create = useCreateLinkCode();
  const [copied, setCopied] = useState(false);
  const shown =
    create.data && Date.parse(create.data.expiresAt) > now.getTime() ? create.data : null;
  const live = codeExpiresAt !== null && Date.parse(codeExpiresAt) > now.getTime();

  const newCode = () => {
    setCopied(false);
    create.mutate();
  };

  return (
    <Card title={c.title} testID="link-code-card">
      {shown ? (
        <View style={styles.code}>
          <AppText variant="label">{c.label}</AppText>
          <View
            style={[
              styles.codeBox,
              { borderColor: colors.primary, backgroundColor: colors.background },
            ]}
          >
            <AppText
              variant="title"
              selectable
              accessibilityRole="text"
              accessibilityLabel={format(c.a11y, { code: shown.code.split('').join(' ') })}
              style={styles.codeText}
              testID="link-code"
            >
              {formatLinkCode(shown.code)}
            </AppText>
          </View>
          <AppText weight="bold">{c.shareOnly}</AppText>
          <AppText tone="muted" testID="link-code-expires">
            {format(c.expires, { when: text.moment(shown.expiresAt, now) })}
          </AppText>
          <Button
            label={SHARE_KIND === 'share' ? c.share : c.copy}
            onPress={() =>
              void shareText({
                message: format(c.message, {
                  code: formatLinkCode(shown.code),
                  when: text.moment(shown.expiresAt, now),
                }),
                value: formatLinkCode(shown.code),
              })
                .then((done) => setCopied(done && SHARE_KIND === 'copy'))
                .catch(() => undefined)
            }
            testID="link-code-share"
          />
          {copied ? (
            <AppText tone="success" accessibilityLiveRegion="polite" testID="link-code-copied">
              {`✓ ${c.copied}`}
            </AppText>
          ) : null}
        </View>
      ) : (
        <>
          <AppText>{c.steps}</AppText>
          {live ? (
            <AppText tone="muted" testID="link-code-live">
              {format(c.live, { when: text.moment(codeExpiresAt, now) })}
            </AppText>
          ) : null}
        </>
      )}
      {create.isError ? (
        <Notice tone="danger" message={errorMessage(create.error, t)} testID="link-code-error" />
      ) : null}
      <Button
        variant={shown ? 'ghost' : 'primary'}
        label={shown || live ? c.again : c.create}
        onPress={newCode}
        loading={create.isPending}
        disabled={!online}
        testID="link-code-create"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  code: { gap: tokens.space.sm },
  codeBox: {
    borderWidth: 2,
    borderRadius: tokens.radius.md,
    paddingVertical: tokens.space.md,
    alignItems: 'center',
  },
  codeText: { letterSpacing: 2, fontVariant: ['tabular-nums'] },
});
