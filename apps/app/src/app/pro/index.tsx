import type { ProClient, ProClientsResponse } from '@pt/contracts';
import { isProAccessRefused } from '@pt/api-client';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useEndProClient, useProClients, useProfessional } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/**
 * "Panel profesional" (spec 022 AC4, AC7, AC8): the clients (label, scopes, last log day), those still
 * to accept with "Retirar la solicitud", and "Añadir cliente". Only for an approved professional; a
 * refusal (pending, suspended) points to the professional account's status (AC2).
 */
export default function ProPanelScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const professional = useProfessional();
  const approved = professional.data?.professional?.status === 'approved';
  const clients = useProClients({ enabled: approved });
  const k = t.pro.panel;
  const refused =
    (professional.data && !approved) || (clients.isError && isProAccessRefused(clients.error));

  return (
    <Screen testID="pro-panel-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title" accessibilityRole="header">
        {k.title}
      </AppText>
      <OfflineBanner />
      {refused ? (
        <NotApproved error={clients.error} />
      ) : clients.data ? (
        <Clients data={clients.data} />
      ) : clients.isError || professional.isError ? (
        <View style={styles.gap} testID="pro-panel-load-error">
          <Notice tone="danger" message={k.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void (professional.isError ? professional.refetch() : clients.refetch())}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

function NotApproved({ error }: { error: unknown }) {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <Notice
      tone="warning"
      message={isProAccessRefused(error) ? errorMessage(error, t) : t.pro.panel.notApproved}
      testID="pro-panel-refused"
    >
      <Button
        variant="secondary"
        label={t.pro.panel.openStatus}
        onPress={() => router.replace('/settings/professional')}
      />
    </Notice>
  );
}

function Clients({ data }: { data: ProClientsResponse }) {
  const { t, format } = useI18n();
  const router = useRouter();
  const online = useOnline();
  const k = t.pro.panel;
  const pending = data.clients.filter((c) => c.status === 'pending');
  const active = data.clients.filter((c) => c.status === 'active');
  const full = data.clients.length >= data.clientsMax;

  return (
    <>
      <AppText tone="muted" testID="pro-panel-count">
        {format(k.count, { count: String(data.clients.length), max: String(data.clientsMax) })}
      </AppText>
      {full ? (
        <Notice
          tone="info"
          message={format(k.limitReached, { max: String(data.clientsMax) })}
          testID="pro-panel-full"
        />
      ) : null}
      <Button
        label={k.add}
        onPress={() => router.push('/pro/add')}
        disabled={!online || full}
        testID="pro-panel-add"
      />
      {!online ? (
        <AppText variant="caption" tone="muted">
          {k.offline}
        </AppText>
      ) : null}
      {data.clients.length === 0 ? (
        <AppText tone="muted" testID="pro-panel-empty">
          {k.empty}
        </AppText>
      ) : null}
      {active.length > 0 ? (
        <View style={styles.section} testID="pro-panel-active">
          <AppText variant="subtitle" weight="bold" accessibilityRole="header">
            {k.activeTitle}
          </AppText>
          {active.map((client) => (
            <ClientRow key={client.linkId} client={client} />
          ))}
        </View>
      ) : null}
      {pending.length > 0 ? (
        <View style={styles.section} testID="pro-panel-pending">
          <AppText variant="subtitle" weight="bold" accessibilityRole="header">
            {k.pendingTitle}
          </AppText>
          {pending.map((client) => (
            <ClientRow key={client.linkId} client={client} />
          ))}
        </View>
      ) : null}
    </>
  );
}

/** A client: the label, then the scopes and the last log day, or that they have not accepted yet. */
function ClientRow({ client }: { client: ProClient }) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const text = useProText();
  const online = useOnline();
  const today = useToday();
  const now = useNow(60_000);
  const end = useEndProClient();
  const [withdrawing, setWithdrawing] = useState(false);
  const k = t.pro.panel;
  const id = `pro-client-${client.linkId}`;

  return (
    <View
      style={[styles.row, { borderColor: colors.border, backgroundColor: colors.surface }]}
      testID={id}
    >
      <AppText variant="subtitle" weight="bold">
        {client.clientLabel}
      </AppText>
      {client.status === 'pending' ? (
        <>
          <AppText testID={`${id}-pending`}>{`⏳ ${k.pending}`}</AppText>
          <AppText variant="caption" tone="muted">
            {format(k.pendingSince, { when: text.moment(client.requestedAt, now) })}
          </AppText>
          {withdrawing ? (
            <Notice
              tone="warning"
              message={format(k.withdrawConfirm, { label: client.clientLabel })}
            >
              {end.isError ? <AppText tone="danger">{errorMessage(end.error, t)}</AppText> : null}
              <Button
                variant="danger"
                label={k.withdrawYes}
                onPress={() => end.mutate(client.linkId)}
                loading={end.isPending}
                disabled={!online}
                testID={`${id}-withdraw-yes`}
              />
              <Button variant="ghost" label={k.cancel} onPress={() => setWithdrawing(false)} />
            </Notice>
          ) : (
            <Button
              variant="ghost"
              label={k.withdraw}
              onPress={() => setWithdrawing(true)}
              disabled={!online}
              testID={`${id}-withdraw`}
            />
          )}
        </>
      ) : (
        <>
          <AppText testID={`${id}-scopes`}>
            {format(k.scopes, { scopes: text.scopesInline(client.scopes) })}
          </AppText>
          <AppText variant="caption" tone="muted" testID={`${id}-last-log`}>
            {client.lastLogDate
              ? format(k.lastLog, { day: text.day(client.lastLogDate, today) })
              : k.noLogs}
          </AppText>
          {client.clientId ? (
            <View style={styles.open}>
              <OpenClient
                clientId={client.clientId}
                label={client.clientLabel}
                testID={`${id}-open`}
              />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

/** "Ver sus datos ›": the client's screen (AC8). */
function OpenClient({
  clientId,
  label,
  testID,
}: {
  clientId: string;
  label: string;
  testID: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      label={`${t.pro.client.open} ›`}
      accessibilityLabel={`${t.pro.client.open}: ${label}`}
      onPress={() => router.push({ pathname: '/pro/client/[clientId]', params: { clientId } })}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  open: { alignSelf: 'flex-start', marginTop: tokens.space.xs },
  section: { gap: tokens.space.sm },
  row: {
    gap: tokens.space.xs,
    padding: tokens.space.md,
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
  },
});
