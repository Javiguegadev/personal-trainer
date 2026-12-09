import type { ClientProLink, ClientProLinksResponse } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { LinkCodeCard } from '@/components/LinkCodeCard';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ProfessionalIdentity } from '@/components/ProfessionalIdentity';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useProLinks } from '@/lib/api';

/**
 * "Mis profesionales" (spec 022 AC3, AC5, AC6, AC9, AC22): who asks to see the data, who sees it (with
 * the scopes and the last view), and the code to give a professional access. A client under 18 is
 * told that linking needs an adult, and gets no code.
 */
export default function MyProfessionalsScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const links = useProLinks();
  const l = t.pro.links;

  return (
    <Screen testID="my-professionals-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title" accessibilityRole="header">
        {l.title}
      </AppText>
      <OfflineBanner />
      {links.data ? (
        <MyProfessionals data={links.data} />
      ) : links.isError ? (
        <View style={styles.gap} testID="pro-links-load-error">
          <Notice tone="danger" message={l.loadError} />
          <Button variant="secondary" label={t.common.retry} onPress={() => void links.refetch()} />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

function MyProfessionals({ data }: { data: ClientProLinksResponse }) {
  const { t } = useI18n();
  const l = t.pro.links;
  const pending = data.links.filter((link) => link.status === 'pending');
  const active = data.links.filter((link) => link.status === 'active');

  return (
    <>
      <AppText>{l.intro}</AppText>
      {pending.length > 0 ? (
        <View style={styles.section} testID="pro-links-pending">
          <AppText variant="subtitle" weight="bold" accessibilityRole="header">
            {l.pendingTitle}
          </AppText>
          {pending.map((link) => (
            <ProLinkRow key={link.id} link={link} />
          ))}
        </View>
      ) : null}
      {active.length > 0 ? (
        <View style={styles.section} testID="pro-links-active">
          <AppText variant="subtitle" weight="bold" accessibilityRole="header">
            {l.activeTitle}
          </AppText>
          {active.map((link) => (
            <ProLinkRow key={link.id} link={link} />
          ))}
        </View>
      ) : null}
      {data.links.length === 0 ? (
        <AppText tone="muted" testID="pro-links-empty">
          {l.empty}
        </AppText>
      ) : null}
      {data.canLink ? (
        <LinkCodeCard codeExpiresAt={data.codeExpiresAt} />
      ) : (
        <Notice tone="info" message={l.adultOnly} testID="pro-links-adult-only" />
      )}
    </>
  );
}

/** A link in the list: who, then what they see and their last view, or when the request expires. */
function ProLinkRow({ link }: { link: ClientProLink }) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const text = useProText();
  const now = useNow(60_000);
  const l = t.pro.links;
  const pending = link.status === 'pending';

  return (
    <View
      style={[styles.row, { borderColor: colors.border, backgroundColor: colors.surface }]}
      testID={`pro-link-${link.id}`}
    >
      <ProfessionalIdentity professional={link.professional} />
      {pending ? (
        link.expiresAt ? (
          <AppText variant="caption" tone="muted">
            {format(l.expires, { when: text.moment(link.expiresAt, now) })}
          </AppText>
        ) : null
      ) : (
        <>
          <AppText testID={`pro-link-${link.id}-scopes`}>
            {format(l.scopes, { scopes: text.scopesInline(link.scopes) })}
          </AppText>
          <AppText variant="caption" tone="muted" testID={`pro-link-${link.id}-viewed`}>
            {link.lastViewedAt
              ? format(l.viewedAt, { when: text.moment(link.lastViewedAt, now) })
              : l.notViewed}
          </AppText>
        </>
      )}
      <Button
        variant={pending ? 'primary' : 'secondary'}
        label={pending ? l.review : l.details}
        onPress={() =>
          router.push({ pathname: '/settings/pro-link/[id]', params: { id: link.id } })
        }
        testID={`pro-link-${link.id}-open`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  section: { gap: tokens.space.sm },
  row: {
    gap: tokens.space.sm,
    padding: tokens.space.md,
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
  },
});
