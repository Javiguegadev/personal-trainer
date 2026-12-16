import type { ProfessionalProfile, ProStatus } from '@pt/contracts';
import { formatShortDate, toLocalIsoDate } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ProfessionalRequestForm } from '@/components/ProfessionalRequestForm';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useProfessional } from '@/lib/api';

const STATUS_TONE = {
  pending: 'info',
  approved: 'success',
  rejected: 'warning',
  suspended: 'danger',
} as const satisfies Record<ProStatus, string>;

/**
 * "Cuenta de profesional" (spec 022 AC1, AC2): the request form without a professional side; else
 * its status (in review, verified, rejected with the reason and a new request, suspended) and what
 * was sent.
 */
export default function ProfessionalScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const professional = useProfessional();
  const r = t.pro.request;

  return (
    <Screen testID="pro-request-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title" accessibilityRole="header">
        {r.title}
      </AppText>
      <OfflineBanner />
      {professional.data ? (
        professional.data.professional ? (
          <ProfessionalStatus profile={professional.data.professional} />
        ) : (
          <>
            <AppText>{r.intro}</AppText>
            <AppText tone="muted">{r.byHand}</AppText>
            <ProfessionalRequestForm previous={null} />
          </>
        )
      ) : professional.isError ? (
        <View style={styles.gap} testID="pro-request-load-error">
          <Notice tone="danger" message={r.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void professional.refetch()}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

function ProfessionalStatus({ profile }: { profile: ProfessionalProfile }) {
  const { t, format } = useI18n();
  const r = t.pro.request;
  const router = useRouter();
  const [again, setAgain] = useState(false);
  const status = r.status[profile.status];

  if (again && profile.status === 'rejected') {
    return (
      <>
        {profile.statusReason ? (
          <Notice
            tone="warning"
            message={format(r.reason, { reason: profile.statusReason })}
            testID="pro-status-reason"
          />
        ) : null}
        <AppText tone="muted">{r.byHand}</AppText>
        <ProfessionalRequestForm previous={profile} />
      </>
    );
  }

  return (
    <>
      <Notice
        tone={STATUS_TONE[profile.status]}
        title={status.title}
        testID={`pro-status-${profile.status}`}
      >
        {/* The reason first: it says what to correct before sending again. */}
        {profile.statusReason && profile.status !== 'approved' ? (
          <AppText testID="pro-status-reason">
            {format(r.reason, { reason: profile.statusReason })}
          </AppText>
        ) : null}
        <AppText>{status.text}</AppText>
      </Notice>
      {profile.status === 'rejected' ? (
        <Button label={r.newRequest} onPress={() => setAgain(true)} testID="pro-request-again" />
      ) : null}
      {profile.status === 'approved' ? (
        <Button
          label={t.pro.panel.entry}
          onPress={() => router.push('/pro')}
          testID="pro-request-open-panel"
        />
      ) : null}
      <RequestSummary profile={profile} />
    </>
  );
}

/** What was sent, as the human checks it. */
function RequestSummary({ profile }: { profile: ProfessionalProfile }) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const text = useProText();
  const r = t.pro.request;
  const registry = text.registry(profile) ?? r.noRegistry;
  const sentOn = formatShortDate(toLocalIsoDate(new Date(profile.requestedAt)), locale, true);

  return (
    <View
      style={[styles.summary, { borderColor: colors.border, backgroundColor: colors.surface }]}
      testID="pro-request-summary"
    >
      <AppText variant="subtitle" weight="bold" accessibilityRole="header">
        {r.sent}
      </AppText>
      <AppText weight="bold">{profile.fullName}</AppText>
      <AppText>{text.professions(profile.professions)}</AppText>
      <AppText>{registry}</AppText>
      <AppText variant="caption" tone="muted">
        {format(r.sentAt, { date: sentOn })}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  summary: {
    gap: tokens.space.xs,
    padding: tokens.space.md,
    borderWidth: 1,
    borderRadius: tokens.radius.md,
  },
});
